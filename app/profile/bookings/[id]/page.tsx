import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import * as Sentry from "@sentry/nextjs";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { InstallBanner } from "@/app/components/install/install-banner";
import { CANCELLATION_POLICIES, resolveCancellationPolicy } from "@/lib/cancellation-policies";
import { safeExternalUrl } from "@/lib/safe-url";
import { CancelBookingButton } from "@/app/profile/cancel-booking-button";
import { PayBalanceButton } from "./pay-balance-button";
import { PartialCancelButton } from "./partial-cancel-button";
import { CopyLinkButton } from "./copy-link-button";
import { calculateRefundAmount } from "@/lib/cancellation-policies";
import { keptDownpaymentAmount } from "@/lib/non-refundable-downpayment";
import { amountJoinerPaid } from "@/lib/booking-finance";
import { formatPeso, formatBookingRef } from "@/lib/format";
import { Footer } from "@/app/components/footer";

type PageProps = {
  params: Promise<{ id: string }>;
};

type BookingDetail = {
  id: number;
  user_id: string;
  full_name: string;
  email: string;
  phone: string;
  slots: number;
  total_amount: number;
  amount_due: number | null;
  payment_option: string;
  payment_method: string | null;
  balance_collected: boolean;
  balance_payment_gateway_status: string | null;
  status: string;
  transferred_at: string | null;
  created_at: string;
  waiver_agreed: boolean;
  waiver_agreed_at: string | null;
  waiver_text_snapshot: string | null;
  platform_waiver_snapshot: string | null;
  custom_question_answers: string[] | null;
  custom_question_answer: string | null;
  custom_questions_snapshot: string[] | null;
  notes: string | null;
  medical_notes: string | null;
  meeting_point: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  // Snapshot taken at booking time; wins over the trip's current policy.
  cancellation_policy: string | null;
  trip: {
    title: string;
    slug: string;
    date_start: string;
    date_end: string | null;
    destination: string;
    region: string | null;
    difficulty: string;
    activity_type: string | null;
    duration: string | null;
    cancellation_policy: string | null;
    min_downpayment: number | null;
    cancellation_policy_custom: string | null;
    messenger_gc_link: string | null;
    organizer_id: string | null;
    what_to_bring: string | null;
    custom_questions: string[] | null;
    custom_question: string | null;
  };
};

function formatDate(date: string) {
  return new Intl.DateTimeFormat("en-PH", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "Asia/Manila",
  }).format(new Date(date));
}

function formatDateTime(date: string) {
  return new Intl.DateTimeFormat("en-PH", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Manila",
  }).format(new Date(date));
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    confirmed: "bg-emerald-100 text-emerald-800",
    pending: "bg-amber-100 text-amber-900",
    payment_pending: "bg-sky-100 text-sky-700",
    cancelled: "bg-red-100 text-red-700",
    rejected: "bg-red-100 text-red-700",
    transferred: "bg-stone-100 text-stone-600",
  };
  const labels: Record<string, string> = {
    payment_pending: "Awaiting payment",
    pending: "Awaiting organizer approval",
    transferred: "Transferred",
  };
  const label = labels[status] ?? (status.charAt(0).toUpperCase() + status.slice(1));
  return (
    <span className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold ${styles[status] ?? "bg-stone-100 text-stone-600"}`}>
      {label}
    </span>
  );
}

function parseList(text: string | null): string[] {
  if (!text?.trim()) return [];
  return text.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-3 sm:flex-row sm:items-start sm:gap-4">
      <dt className="w-full shrink-0 text-sm font-medium text-stone-500 sm:w-44">{label}</dt>
      <dd className="text-sm text-stone-900">{children}</dd>
    </div>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Booking Details",
  };
}

export default async function BookingDetailPage({ params }: PageProps) {
  const { id } = await params;
  const bookingId = parseInt(id, 10);
  if (isNaN(bookingId)) redirect("/profile");

  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?redirectTo=/profile/bookings/${id}`);

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("bookings")
    .select(`
      id, user_id, full_name, email, phone, slots, total_amount, amount_due,
      payment_option, payment_method, balance_collected, balance_payment_gateway_status, status, transferred_at, created_at, waiver_agreed,
      waiver_agreed_at, waiver_text_snapshot, platform_waiver_snapshot,
      custom_question_answers, custom_question_answer, custom_questions_snapshot, notes, medical_notes, meeting_point,
      emergency_contact_name, emergency_contact_phone, cancellation_policy,
      trip:trips!bookings_trip_id_fkey(
        title, slug, date_start, date_end, destination, region, difficulty,
        activity_type, duration, cancellation_policy, cancellation_policy_custom, min_downpayment,
        messenger_gc_link, organizer_id, what_to_bring, custom_questions, custom_question
      )
    `)
    .eq("id", bookingId)
    .maybeSingle();

  if (error) {
    console.error("[booking-detail] booking fetch failed:", error);
    Sentry.captureException(error, {
      extra: { context: "booking-detail-booking-fetch-failed", bookingId, userId: user.id },
    });
  }
  if (!data || data.user_id !== user.id) redirect("/profile");

  const booking = data as unknown as BookingDetail;
  const { trip } = booking;

  const bookingRef = formatBookingRef(booking.id);
  const isActive = booking.status === "confirmed" || booking.status === "pending";
  const isFuture = trip.date_start >= new Date().toISOString().split("T")[0];

  const safeGcLink = safeExternalUrl(trip.messenger_gc_link);

  let organizerFacebook: string | null = null;
  let organizerDisplayName: string | null = null;
  if (booking.status === "confirmed" && !safeGcLink && trip.organizer_id) {
    const { data: orgData } = await admin
      .from("organizers")
      .select("display_name, full_name, facebook_url, social_links")
      .eq("id", trip.organizer_id)
      .maybeSingle();
    if (orgData) {
      organizerDisplayName = (orgData.display_name ?? orgData.full_name) || null;
      const rawSl = orgData.social_links;
      const sl = typeof rawSl === "string"
        ? (() => { try { return JSON.parse(rawSl) as { organizer_facebook?: string; facebook?: string }; } catch { return null; } })()
        : (rawSl as { organizer_facebook?: string; facebook?: string } | null);
      organizerFacebook = safeExternalUrl(
        sl?.organizer_facebook ||
        sl?.facebook ||
        orgData.facebook_url ||
        null,
      );
    }
  }

  // For a transferred booking, load the repurposed slot-0 participant row so we
  // can surface the replacement's completion link and status. Pre-Phase-2
  // transfers have no such row; we fall back gracefully in the render.
  let replacement: { token: string | null; completed: boolean; full_name: string | null } | null = null;
  if (booking.status === "transferred") {
    const { data: slotZero } = await admin
      .from("booking_participants")
      .select("token, completed, full_name")
      .eq("booking_id", booking.id)
      .eq("slot_number", 0)
      .maybeSingle();
    if (slotZero) {
      replacement = slotZero as { token: string | null; completed: boolean; full_name: string | null };
    }
  }
  const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://sama.com.ph";
  const replacementLink = replacement?.token ? `${SITE_URL}/join/${replacement.token}` : null;

  // The booking's snapshot governs, not the trip's current setting — otherwise the
  // tier we name here and the refund we quote below can differ from what
  // cancelBooking actually pays after the organizer edits the trip.
  const resolvedPolicy = resolveCancellationPolicy(booking.cancellation_policy, trip.cancellation_policy);
  const policyKey = resolvedPolicy as keyof typeof CANCELLATION_POLICIES;
  const policy = CANCELLATION_POLICIES[policyKey] ?? CANCELLATION_POLICIES.flexible;
  const policyText = policy.text;

  const balance = booking.total_amount != null && booking.amount_due != null
    ? Math.max(0, booking.total_amount - booking.amount_due)
    : null;

  // What the joiner actually paid online through Sama — drives the refund
  // estimate and must match what cancelBooking processes. For downpayment
  // bookings whose balance was paid online, that's the full total_amount.
  const amountPaid = amountJoinerPaid(booking);
  const todayManilaStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
  const todayManila = new Date(todayManilaStr);
  const tripDay = new Date(trip.date_start);
  const daysUntilTrip = Math.round((tripDay.getTime() - todayManila.getTime()) / 86_400_000);
  // Only the non-refundable downpayment policy reads the kept amount, worked out
  // exactly as the cancel paths work it out, so the estimate matches the refund.
  const keptAmount = keptDownpaymentAmount({
    paymentOption: booking.payment_option,
    amountDue: booking.amount_due,
    totalAmount: booking.total_amount,
    slots: booking.slots,
    tripMinDownpayment: trip.min_downpayment,
  });
  const fullRefundable = amountPaid != null
    ? calculateRefundAmount(resolvedPolicy, amountPaid, daysUntilTrip, keptAmount)
    : null;
  const refundRatio = (fullRefundable !== null && amountPaid != null && amountPaid > 0)
    ? fullRefundable / amountPaid
    : null;
  // Per-slot figure for the partial-cancel preview must be based on what the
  // joiner actually paid online (amountPaid), not total_amount. The server
  // scales its refund off amountJoinerPaid, so a total_amount-based per-slot
  // figure overstates the preview for downpayment bookings (the joiner paid
  // only the deposit, not the full trip price).
  const paidPerSlot = amountPaid != null && booking.slots > 0 ? amountPaid / booking.slots : 0;

  return (
    <div className="min-h-full bg-stone-50 font-sans text-stone-900">
      <header className="sticky top-0 z-50 border-b border-stone-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3.5">
          <Link href="/" className="flex items-center gap-2 text-lg font-bold tracking-tight text-trailhead">
            <img src="/sama-mark.svg" alt="Sama" className="h-7 w-auto" /> Sama
          </Link>
          <Link
            href="/profile"
            className="text-sm font-medium text-stone-600 transition hover:text-trailhead"
          >
            ← My bookings
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
        {/* Title row */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-stone-500">Booking details</p>
            <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl">
              {trip.title}
            </h1>
          </div>
          <StatusBadge status={booking.status} />
        </div>

        <p className="mt-1 font-mono text-sm text-stone-600">#{bookingRef}</p>

        <InstallBanner className="mt-6" />

        {booking.status === "transferred" && (
          <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4">
            <p className="text-sm text-amber-900">
              This booking was marked as transferred
              {booking.transferred_at && <> on {formatDate(booking.transferred_at)}</>}. No refund was
              processed through Sama. If you did not arrange this transfer, contact{" "}
              <a href="mailto:hello@sama.com.ph" className="font-semibold underline underline-offset-2 hover:text-amber-950">
                hello@sama.com.ph
              </a>{" "}
              with booking #{bookingRef}.
            </p>
          </div>
        )}

        {booking.status === "transferred" && (
          <div className="mt-3 rounded-2xl border border-amber-200 bg-white px-5 py-4">
            {replacement && replacement.completed ? (
              <p className="text-sm text-stone-700">
                Replacement completed by{" "}
                <strong>{replacement.full_name || "the new participant"}</strong>.
              </p>
            ) : replacementLink ? (
              <div className="flex flex-col gap-3">
                <p className="text-sm text-stone-700">
                  The person taking your slot still needs to complete their details and sign the
                  waiver. Forward this link to them:
                </p>
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 break-all rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 font-mono text-xs text-stone-700">
                    {replacementLink}
                  </span>
                  <CopyLinkButton link={replacementLink} />
                </div>
              </div>
            ) : (
              <p className="text-sm text-stone-700">
                Contact support to arrange the replacement&apos;s details at{" "}
                <a href="mailto:hello@sama.com.ph" className="font-semibold underline underline-offset-2 hover:text-stone-900">
                  hello@sama.com.ph
                </a>
                .
              </p>
            )}
          </div>
        )}

        {/* Trip details */}
        <section className="mt-8 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
          <div className="border-b border-stone-100 bg-stone-50 px-5 py-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Trip</h2>
          </div>
          <dl className="divide-y divide-stone-100 px-5">
            <DetailRow label="Destination">{trip.destination}{trip.region && <span className="ml-2 text-stone-500">{trip.region}</span>}</DetailRow>
            <DetailRow label="Date">
              {formatDate(trip.date_start)}
              {trip.date_end && trip.date_end !== trip.date_start && <> – {formatDate(trip.date_end)}</>}
              {trip.duration && <span className="ml-2 text-stone-500">({trip.duration})</span>}
            </DetailRow>
            <DetailRow label="Difficulty">
              <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${
                trip.difficulty === "Beginner" ? "bg-emerald-100 text-emerald-800"
                : trip.difficulty === "Intermediate" ? "bg-amber-100 text-amber-900"
                : trip.difficulty === "Advanced" ? "bg-orange-100 text-orange-900"
                : "bg-red-100 text-red-800"
              }`}>{trip.difficulty}</span>
            </DetailRow>
            {trip.activity_type && (
              <DetailRow label="Activity">{trip.activity_type}</DetailRow>
            )}
            {booking.status === "confirmed" && (
              <DetailRow label="Contact organizer">
                {safeGcLink ? (
                  <a
                    href={safeGcLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-trailhead/30 bg-trailhead-muted px-3 py-1.5 text-sm font-semibold text-trailhead transition hover:bg-trailhead hover:text-white"
                  >
                    Join Messenger GC →
                  </a>
                ) : organizerFacebook ? (
                  <a
                    href={organizerFacebook}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-trailhead/30 bg-trailhead-muted px-3 py-1.5 text-sm font-semibold text-trailhead transition hover:bg-trailhead hover:text-white"
                  >
                    Contact organizer on Facebook →
                  </a>
                ) : (
                  <span className="text-stone-600">
                    Need help reaching your organizer? Email us at{" "}
                    <a href="mailto:hello@sama.com.ph" className="font-medium text-trailhead underline-offset-4 hover:underline">
                      hello@sama.com.ph
                    </a>{" "}
                    and we&apos;ll connect you.
                  </span>
                )}
              </DetailRow>
            )}
          </dl>
        </section>

        {/* Booking info */}
        <section className="mt-6 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
          <div className="border-b border-stone-100 bg-stone-50 px-5 py-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Booking</h2>
          </div>
          <dl className="divide-y divide-stone-100 px-5">
            <DetailRow label="Slots booked">{booking.slots} slot{booking.slots !== 1 ? "s" : ""}</DetailRow>
            <DetailRow label="Total amount">{formatPeso(booking.total_amount)}</DetailRow>
            {booking.payment_option === "downpayment" && booking.amount_due != null && (
              <>
                <DetailRow label="Amount paid">{formatPeso(booking.amount_due)}</DetailRow>
                <DetailRow label="Balance">
                  {booking.balance_collected ? (
                    <span className="font-semibold text-emerald-600">
                      Fully paid ✓{booking.balance_payment_gateway_status === "paid" ? " (paid online)" : " (collected)"}
                    </span>
                  ) : (
                    <span>
                      <span className="font-semibold text-amber-700">{formatPeso(balance ?? 0)} outstanding</span>
                      <span className="mt-1 block text-xs text-stone-500">
                        You can pay this online before the trip, or directly to your organizer on the day.
                      </span>
                    </span>
                  )}
                </DetailRow>
              </>
            )}
            <DetailRow label="Payment method">
              {booking.payment_option === "downpayment" ? "Downpayment" : "Full payment"}
            </DetailRow>
            {booking.meeting_point && (
              <DetailRow label="Pickup point">{booking.meeting_point}</DetailRow>
            )}
            <DetailRow label="Booked on">{formatDateTime(booking.created_at)}</DetailRow>
            {booking.waiver_agreed && booking.waiver_agreed_at && (
              <DetailRow label="Waiver signed">
                <span className="text-stone-500">{formatDateTime(booking.waiver_agreed_at)}</span>
              </DetailRow>
            )}
            {(booking.waiver_text_snapshot || booking.platform_waiver_snapshot) && (
              <DetailRow label="Waiver">
                <details className="text-sm text-stone-700">
                  <summary className="cursor-pointer font-medium text-trailhead hover:underline">
                    View the waiver you agreed to
                  </summary>
                  <div className="mt-3 space-y-4">
                    {booking.waiver_text_snapshot && (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Trip waiver</p>
                        <p className="mt-1 whitespace-pre-wrap text-stone-600">{booking.waiver_text_snapshot}</p>
                      </div>
                    )}
                    {booking.platform_waiver_snapshot && (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Sama platform waiver</p>
                        <p className="mt-1 whitespace-pre-wrap text-stone-600">{booking.platform_waiver_snapshot}</p>
                      </div>
                    )}
                  </div>
                </details>
              </DetailRow>
            )}
          </dl>
        </section>

        {/* Participant info */}
        <section className="mt-6 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
          <div className="border-b border-stone-100 bg-stone-50 px-5 py-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Participant</h2>
          </div>
          <dl className="divide-y divide-stone-100 px-5">
            <DetailRow label="Name">{booking.full_name}</DetailRow>
            <DetailRow label="Email">{booking.email}</DetailRow>
            {booking.phone && <DetailRow label="Phone">{booking.phone}</DetailRow>}
            {booking.emergency_contact_name && (
              <DetailRow label="Emergency contact">
                {booking.emergency_contact_name}
                {booking.emergency_contact_phone && (
                  <span className="ml-2 text-stone-500">{booking.emergency_contact_phone}</span>
                )}
              </DetailRow>
            )}
            {booking.medical_notes && (
              <DetailRow label="Medical / dietary notes">
                <span className="text-stone-700">{booking.medical_notes}</span>
              </DetailRow>
            )}
            {booking.notes && (
              <DetailRow label="Additional notes">
                <span className="text-stone-700">{booking.notes}</span>
              </DetailRow>
            )}
            {(() => {
              const questions = booking.custom_questions_snapshot ?? trip.custom_questions ?? (trip.custom_question ? [trip.custom_question] : []);
              const answers = booking.custom_question_answers ?? (booking.custom_question_answer ? [booking.custom_question_answer] : []);
              return questions.map((q, i) => answers[i] ? (
                <DetailRow key={i} label={q}>
                  <span className="text-stone-700">{answers[i]}</span>
                </DetailRow>
              ) : null);
            })()}
          </dl>
        </section>

        {/* What to bring */}
        {parseList(trip.what_to_bring).length > 0 && (
          <section className="mt-6 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
            <div className="border-b border-stone-100 bg-stone-50 px-5 py-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-500">What to bring</h2>
            </div>
            <ul className="divide-y divide-stone-100 px-5 py-1">
              {parseList(trip.what_to_bring).map((item) => (
                <li key={item} className="flex items-start gap-2 py-2.5 text-sm text-stone-700">
                  <span className="mt-0.5 shrink-0 text-stone-400" aria-hidden="true">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Cancellation policy */}
        <section className="mt-6 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
          <div className="border-b border-stone-100 bg-stone-50 px-5 py-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Cancellation policy</h2>
          </div>
          <div className="px-5 py-4">
            <p className="text-sm font-semibold text-stone-800">{policy.label}</p>
            <p className="mt-1 text-sm text-stone-600">{policyText}</p>
            <p className="mt-2 text-sm text-stone-500">Refunds to GCash and Maya are processed automatically. QR Ph payments are processed manually — our team will reach out within 3 to 5 business days.</p>
          </div>
        </section>

        {/* Actions */}
        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href={`/trips/${trip.slug}`}
            className="rounded-xl border border-stone-200 px-5 py-2.5 text-sm font-semibold text-stone-700 transition hover:border-stone-300 hover:text-stone-900"
          >
            View trip page
          </Link>
          {booking.status === "confirmed" &&
            booking.payment_option === "downpayment" &&
            !booking.balance_collected &&
            isFuture &&
            balance != null &&
            balance > 0 && (
              <PayBalanceButton bookingId={booking.id} balanceAmount={formatPeso(balance)} />
            )}
          {isActive && isFuture && booking.slots > 1 && (
            <PartialCancelButton
              bookingId={booking.id}
              totalSlots={booking.slots}
              paidPerSlot={paidPerSlot}
              refundRatio={refundRatio}
            />
          )}
          {isActive && isFuture && (
            <CancelBookingButton
              bookingId={booking.id}
              tripTitle={trip.title}
              tripDate={formatDate(trip.date_start)}
              refundAmount={fullRefundable}
              paymentMethod={booking.payment_method}
            />
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
}
