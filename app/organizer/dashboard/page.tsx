import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import * as Sentry from "@sentry/nextjs";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { amountSamaHolds, isPayoutEligible, payoutTimingGate, todayManilaDate } from "@/lib/booking-finance";
import { ATTENDED_STATUSES } from "@/lib/booking-status";
import { organizerOwns } from "@/lib/authz";
import { DashboardFilters } from "./dashboard-filters";
import { TripRow, TripRunRow, type OrganizerTrip, type TripCounts } from "./trip-row";
import { RespondToReviewForm } from "@/app/organizers/[id]/respond-to-review-form";
import { ExportEarningsCsvButton } from "./export-earnings-csv-button";
import { formatPeso } from "@/lib/format";
import { commissionRateToPercent } from "@/lib/commission";

export const maxDuration = 60;

const PAGE_SIZE = 20;

// date_start is a timestamptz, so it arrives as "2099-12-31T00:00:00+00:00";
// compare the date-only prefix or the sentinel never matches.
const isTemplateLike = (t: OrganizerTrip) =>
  t.is_template === true || t.date_start?.slice(0, 10) === "2099-12-31";

type PageProps = {
  searchParams: Promise<{
    tab?: string;
    search?: string;
    status?: string;
    date_from?: string;
    date_to?: string;
    page?: string;
  }>;
};

export default async function OrganizerDashboardPage({ searchParams }: PageProps) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?redirectTo=/organizer/dashboard");

  const { data: organizer, error } = await supabase
    .from("organizers")
    .select("id, full_name, status, payout_method, gcash_number, bank_account_number")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("[organizer-dashboard] organizer fetch failed:", error);
    Sentry.captureException(error, {
      extra: { context: "organizer-dashboard-organizer-fetch-failed", userId: user.id },
    });
  }
  if (!organizer) redirect("/apply");

  if (organizer.status !== "approved") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 font-sans">
        <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-sm">
          <p className="text-4xl">{organizer.status === "rejected" ? "❌" : "⏳"}</p>
          <h1 className="mt-4 text-xl font-bold text-stone-900">
            {organizer.status === "rejected" ? "Application not approved" : "Application under review"}
          </h1>
          <p className="mt-2 text-sm text-stone-600">
            {organizer.status === "rejected"
              ? "Your application wasn't approved. Reach out to us if you have questions."
              : "Your application is being reviewed. We'll notify you once it's approved."}
          </p>
          <Link href="/" className="mt-6 inline-block text-sm font-semibold text-trailhead underline-offset-4 hover:underline">
            ← Back to site
          </Link>
        </div>
      </div>
    );
  }

  const [{ data: allTripsData }, resolvedParams] = await Promise.all([
    supabase
      .from("trips")
      .select("id, slug, title, activity_type, difficulty, date_start, price, total_slots, remaining_slots, status, is_template, template_id")
      .eq("organizer_id", organizer.id)
      .order("date_start", { ascending: true })
      .limit(500),
    searchParams,
  ]);

  const allTrips = (allTripsData ?? []) as OrganizerTrip[];
  const regularTrips = allTrips.filter((t) => !isTemplateLike(t));
  const templateTrips = allTrips.filter(isTemplateLike);

  const regularTripIds = regularTrips.map((t) => t.id);
  const { data: bookingSummaries } =
    regularTripIds.length > 0
      ? await supabase.from("bookings").select("trip_id, status").in("trip_id", regularTripIds)
      : { data: [] };

  const countsByTrip = new Map<string | number, TripCounts>();
  for (const b of bookingSummaries ?? []) {
    const c = countsByTrip.get(b.trip_id) ?? { pending: 0, confirmed: 0 };
    if (b.status === "pending") c.pending++;
    if (b.status === "confirmed") c.confirmed++;
    countsByTrip.set(b.trip_id, c);
  }

  const {
    tab,
    search = "",
    status = "all",
    date_from = "",
    date_to = "",
    page: pageParam,
  } = resolvedParams;

  const activeView = tab === "templates" ? "templates" : tab === "earnings" ? "earnings" : tab === "reviews" ? "reviews" : "trips";
  const page = Math.max(1, parseInt(pageParam ?? "1", 10));
  const now = new Date().toISOString();

  // --- Earnings tab data (fetched only when needed) ---
  type UnpaidBookingRow = { id: number; tripTitle: string; slots: number; grossAmount: number; commissionAmount: number; commissionRate: number | null; netAmount: number };
  type PayoutHistoryRow = { id: string; remittedAt: string; grossAmount: number; commissionAmount: number; netAmount: number; bookingCount: number; remittanceReference: string | null };
  type PendingDeductionRow = { id: string; bookingId: number; amount: number; createdAt: string };
  let pendingEarningsTotal = 0;
  let unpaidBookingRows: UnpaidBookingRow[] = [];
  let payoutHistoryRows: PayoutHistoryRow[] = [];
  let lifetimeEarnings = 0;
  let pendingDeductionRows: PendingDeductionRow[] = [];
  let totalPendingDeductions = 0;

  if (activeView === "earnings") {
    const admin = createSupabaseAdminClient();
    const todayStr = todayManilaDate();

    const [{ data: unpaidRaw }, { data: payoutsRaw }, { data: deductionsRaw }] = await Promise.all([
      admin
        .from("bookings")
        .select("id, slots, status, total_amount, amount_due, platform_commission, commission_rate_used, payment_option, balance_collected, payment_gateway_status, balance_payment_gateway_status, created_at, trip:trips!bookings_trip_id_fkey!inner(title, date_start, organizer_id)")
        .in("status", [...ATTENDED_STATUSES])
        .eq("payout_status", "unpaid")
        .eq("trip.organizer_id", organizer.id) as unknown as Promise<{
          data: Array<{
            id: number;
            slots: number;
            status: string;
            total_amount: number;
            amount_due: number | null;
            platform_commission: number | null;
            commission_rate_used: number | null;
            payment_option: string;
            balance_collected: boolean;
            payment_gateway_status: string | null;
            balance_payment_gateway_status: string | null;
            created_at: string;
            trip: { title: string; date_start: string; organizer_id: string } | null;
          }> | null;
        }>,
      admin
        .from("payouts")
        .select("id, total_amount, platform_commission, net_amount, booking_ids, remitted_at, remittance_reference")
        .eq("organizer_id", organizer.id)
        .eq("status", "remitted")
        .order("remitted_at", { ascending: false }) as unknown as Promise<{
          data: Array<{
            id: string;
            total_amount: number;
            platform_commission: number;
            net_amount: number;
            booking_ids: number[];
            remitted_at: string;
            remittance_reference: string | null;
          }> | null;
        }>,
      admin
        .from("organizer_deductions")
        .select("id, booking_id, amount, created_at")
        .eq("organizer_id", organizer.id)
        .eq("status", "pending")
        .order("created_at", { ascending: true }) as unknown as Promise<{
          data: Array<{ id: string; booking_id: number; amount: number; created_at: string }> | null;
        }>,
    ]);

    // Filter unpaid bookings to this organizer only, whose payout timing has come
    // due, and that are actually eligible for payout. payoutTimingGate and
    // isPayoutEligible are the same predicates the admin payout pipeline uses, so
    // pending earnings can never drift from what is actually paid out: pre-trip
    // cleared bookings are surfaced, no_show bookings that were paid are included,
    // and confirmed bookings whose payment was never received online are not.
    const myUnpaid = (unpaidRaw ?? []).filter(
      (b) =>
        // Tenancy is already scoped at the DB via .eq("trip.organizer_id").
        // This repeats the check by design: defense-in-depth on a money surface.
        b.trip != null &&
        organizerOwns(b.trip.organizer_id, organizer.id) &&
        payoutTimingGate(b, todayStr).payable &&
        isPayoutEligible(b),
    );

    for (const b of myUnpaid) {
      // Gross is what Sama actually received online — for downpayment bookings
      // whose balance was collected in cash, that's only the downpayment.
      const gross = amountSamaHolds(b);
      // platform_commission is the full commission, calculated on the total trip price at
      // booking time and already deducted from the downpayment. No pro-rating.
      const commission = Number(b.platform_commission ?? 0);
      const net = Math.round((gross - commission) * 100) / 100;
      pendingEarningsTotal = Math.round((pendingEarningsTotal + net) * 100) / 100;
      unpaidBookingRows.push({
        id: b.id,
        tripTitle: b.trip!.title,
        slots: b.slots,
        grossAmount: gross,
        commissionAmount: commission,
        commissionRate: b.commission_rate_used != null ? Number(b.commission_rate_used) : null,
        netAmount: net,
      });
    }

    pendingDeductionRows = (deductionsRaw ?? []).map((d) => ({
      id: d.id,
      bookingId: d.booking_id,
      amount: Number(d.amount),
      createdAt: d.created_at,
    }));
    totalPendingDeductions = Math.round(pendingDeductionRows.reduce((s, d) => s + d.amount, 0) * 100) / 100;

    payoutHistoryRows = (payoutsRaw ?? []).map((p) => ({
      id: p.id,
      remittedAt: p.remitted_at,
      grossAmount: Number(p.total_amount),
      commissionAmount: Number(p.platform_commission),
      netAmount: Number(p.net_amount),
      bookingCount: p.booking_ids?.length ?? 0,
      remittanceReference: p.remittance_reference,
    }));

    lifetimeEarnings = payoutHistoryRows.reduce((s, p) => Math.round((s + p.netAmount) * 100) / 100, 0);
  }

  // --- Reviews tab data ---
  type OrganizerReview = {
    id: number;
    full_name: string | null;
    rating: number;
    body: string;
    created_at: string;
    organizer_response: string | null;
    organizer_responded_at: string | null;
    trips: { title: string; slug: string; date_start: string } | null;
  };
  let organizerReviews: OrganizerReview[] = [];

  if (activeView === "reviews") {
    const admin = createSupabaseAdminClient();
    const { data: reviewsData } = await admin
      .from("reviews")
      .select("id, full_name, rating, body, created_at, organizer_response, organizer_responded_at, trips!reviews_trip_id_fkey(title, slug, date_start)")
      .eq("organizer_id", organizer.id)
      .eq("approved", true)
      .order("created_at", { ascending: false });
    organizerReviews = (reviewsData ?? []) as unknown as OrganizerReview[];
  }

  // --- Trips tab filtering ---
  let filtered = [...regularTrips];

  if (status === "active") {
    filtered = filtered.filter((t) => t.status === "active" && t.remaining_slots > 0 && t.date_start > now);
  } else if (status === "full") {
    filtered = filtered.filter((t) => t.remaining_slots === 0);
  } else if (status === "past") {
    filtered = filtered.filter((t) => t.date_start <= now);
  }

  if (search) {
    const term = search.toLowerCase();
    filtered = filtered.filter((t) => t.title.toLowerCase().includes(term));
  }
  if (date_from) filtered = filtered.filter((t) => t.date_start >= `${date_from}T00:00:00`);
  if (date_to)   filtered = filtered.filter((t) => t.date_start <= `${date_to}T23:59:59`);

  const totalFiltered = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageTrips = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const isFiltered = !!(search || (status && status !== "all") || date_from || date_to);

  function pageUrl(p: number) {
    const sp = new URLSearchParams();
    if (search) sp.set("search", search);
    if (status && status !== "all") sp.set("status", status);
    if (date_from) sp.set("date_from", date_from);
    if (date_to) sp.set("date_to", date_to);
    if (p > 1) sp.set("page", String(p));
    const qs = sp.toString();
    return `/organizer/dashboard${qs ? `?${qs}` : ""}`;
  }

  // --- Templates tab grouping ---
  type TemplateGroup = { template: OrganizerTrip; runs: OrganizerTrip[] };
  const templateGroups: TemplateGroup[] = [];
  for (const tmpl of templateTrips) {
    const runs = regularTrips.filter((t) => String(t.template_id) === String(tmpl.id));
    templateGroups.push({ template: tmpl, runs });
  }

  const pendingCount = (bookingSummaries ?? []).filter((b) => b.status === "pending").length;

  return (
    <div className="min-h-screen bg-stone-50 font-sans text-stone-900">
      <header className="border-b border-trailhead-dark/20 bg-trailhead text-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <Link href="/" className="flex items-center gap-2 text-lg font-bold tracking-tight hover:opacity-90">
            <img src="/sama-mark.svg" alt="Sama" className="h-7 w-auto brightness-0 invert" />
            Sama
            <span className="mx-1 font-normal text-trailhead-muted">·</span>
            <span className="text-base font-normal text-trailhead-muted">Organizer Dashboard</span>
          </Link>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Link
              href={`/organizers/${organizer.id}`}
              target="_blank"
              className="text-sm font-medium text-trailhead-muted transition hover:text-white"
            >
              View public profile
            </Link>
            <Link
              href="/organizer/profile"
              className="text-sm font-medium text-trailhead-muted transition hover:text-white"
            >
              Edit profile
            </Link>
            <Link href="/" className="text-sm font-medium text-trailhead-muted transition hover:text-white">
              ← Back to site
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        {/* Payout setup banner */}
        {!organizer.payout_method || (organizer.payout_method === "gcash" && !organizer.gcash_number) || (organizer.payout_method === "bank_transfer" && !organizer.bank_account_number) ? (
          <div className="mb-6 flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-4">
            <span className="shrink-0 text-xl">⚠️</span>
            <p className="text-sm text-amber-900">
              <span className="font-semibold">Add your payout details to receive earnings from bookings.</span>{" "}
              Without this, we can't remit your earnings.{" "}
              <Link href="/organizer/profile" className="font-semibold underline underline-offset-4 hover:text-amber-700">
                Set up payout details →
              </Link>
            </p>
          </div>
        ) : null}

        {/* Welcome */}
        <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl">
                Welcome back, {organizer.full_name}! 👋
              </h1>
              <p className="mt-1 text-stone-600">
                {regularTrips.length} trip{regularTrips.length !== 1 ? "s" : ""} · {templateTrips.length} template{templateTrips.length !== 1 ? "s" : ""} · {pendingCount} pending booking{pendingCount !== 1 ? "s" : ""}
              </p>
            </div>
            <Link
              href="/organizer/trips/new"
              className="shrink-0 rounded-xl bg-trailhead px-5 py-2.5 text-sm font-semibold text-white shadow-md transition hover:bg-trailhead-dark"
            >
              + New trip
            </Link>
          </div>
        </div>

        {/* Tabs: Trips | Templates */}
        <div className="mt-8">
          <div className="flex flex-wrap gap-1 rounded-xl border border-stone-200 bg-white p-1 shadow-sm">
            {([
              { key: "trips", label: "Trips", count: regularTrips.length, href: "/organizer/dashboard" },
              { key: "templates", label: "Templates", count: templateTrips.length, href: "/organizer/dashboard?tab=templates" },
            ] as const).map(({ key, label, count, href }) => {
              const isActive = activeView === key;
              return (
                <Link
                  key={key}
                  href={href}
                  className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
                    isActive ? "bg-trailhead text-white shadow-sm" : "text-stone-600 hover:text-stone-900"
                  }`}
                >
                  {label}
                  <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-xs ${
                    isActive ? "bg-white/20 text-white" : "bg-stone-100 text-stone-500"
                  }`}>
                    {count}
                  </span>
                </Link>
              );
            })}
            <Link
              href="/organizer/dashboard?tab=earnings"
              className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
                activeView === "earnings" ? "bg-trailhead text-white shadow-sm" : "text-stone-600 hover:text-stone-900"
              }`}
            >
              Earnings
            </Link>
            <Link
              href="/organizer/dashboard?tab=reviews"
              className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
                activeView === "reviews" ? "bg-trailhead text-white shadow-sm" : "text-stone-600 hover:text-stone-900"
              }`}
            >
              Reviews
            </Link>
          </div>

          {/* ── Trips tab ── */}
          {activeView === "trips" && (
            <>
              <div className="mt-5 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
                <Suspense fallback={null}>
                  <DashboardFilters
                    search={search}
                    status={status}
                    dateFrom={date_from}
                    dateTo={date_to}
                  />
                </Suspense>
              </div>

              {isFiltered && (
                <p className="mt-3 text-sm text-stone-500">
                  {totalFiltered} trip{totalFiltered !== 1 ? "s" : ""} found
                  {" · "}
                  <Link
                    href="/organizer/dashboard"
                    className="text-stone-500 underline-offset-4 hover:text-stone-600 hover:underline"
                  >
                    Clear filters
                  </Link>
                </p>
              )}

              <div className="mt-4 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
                {pageTrips.length === 0 ? (
                  <div className="flex flex-col items-center gap-4 py-16 text-center">
                    <p className="text-stone-500">
                      {isFiltered
                        ? "No trips match your filters."
                        : "No trips yet. Create one to get started."}
                    </p>
                    {!isFiltered && (
                      <Link
                        href="/organizer/trips/new"
                        className="rounded-xl bg-trailhead px-5 py-3 text-sm font-semibold text-white shadow-md transition hover:bg-trailhead-dark"
                      >
                        Create your first trip
                      </Link>
                    )}
                  </div>
                ) : (
                  pageTrips.map((trip) => (
                    <TripRow
                      key={trip.id}
                      trip={trip}
                      counts={countsByTrip.get(trip.id) ?? { pending: 0, confirmed: 0 }}
                    />
                  ))
                )}
              </div>

              {totalPages > 1 && (
                <div className="mt-6 flex items-center justify-between">
                  <p className="text-sm text-stone-500">
                    Page {safePage} of {totalPages} · {totalFiltered} trip{totalFiltered !== 1 ? "s" : ""}
                  </p>
                  <div className="flex gap-2">
                    {safePage > 1 ? (
                      <Link href={pageUrl(safePage - 1)} className="rounded-xl border border-stone-200 bg-white px-4 py-2 text-sm font-medium text-stone-700 shadow-sm transition hover:border-trailhead hover:text-trailhead">
                        ← Previous
                      </Link>
                    ) : (
                      <span className="rounded-xl border border-stone-100 bg-white px-4 py-2 text-sm font-medium text-stone-300">← Previous</span>
                    )}
                    {safePage < totalPages ? (
                      <Link href={pageUrl(safePage + 1)} className="rounded-xl border border-stone-200 bg-white px-4 py-2 text-sm font-medium text-stone-700 shadow-sm transition hover:border-trailhead hover:text-trailhead">
                        Next →
                      </Link>
                    ) : (
                      <span className="rounded-xl border border-stone-100 bg-white px-4 py-2 text-sm font-medium text-stone-300">Next →</span>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {/* ── Templates tab ── */}
          {activeView === "templates" && (
            <div className="mt-4 space-y-3">
              {templateGroups.length === 0 ? (
                <div className="rounded-2xl border border-stone-200 bg-white px-6 py-14 text-center">
                  <p className="text-base font-semibold text-stone-800">No templates yet</p>
                  <p className="mx-auto mt-2 max-w-sm text-sm text-stone-500">
                    Templates are reusable trip blueprints. If you run the same trip regularly — like a monthly Pulag climb or a weekly freediving session — save it as a template once, then create a new run each time you want to list a specific date.
                  </p>
                  <Link
                    href="/organizer/trips/new?template=true"
                    className="mt-6 inline-block rounded-xl bg-trailhead px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-trailhead-dark"
                  >
                    Create a template
                  </Link>
                </div>
              ) : (
                templateGroups.map(({ template, runs }) => (
                  <div key={template.id} className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
                    {/* Template row */}
                    <div className="flex items-center justify-between gap-4 px-5 py-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-700">
                            Template
                          </span>
                          <span className="truncate font-semibold text-stone-900">{template.title}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-stone-500">
                          {runs.length} scheduled run{runs.length !== 1 ? "s" : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Link
                          href={`/organizer/trips/new?template_id=${template.id}`}
                          className="rounded-lg border border-trailhead/30 px-3 py-1.5 text-xs font-semibold text-trailhead transition hover:bg-trailhead-muted"
                        >
                          + Add run
                        </Link>
                        <Link
                          href={`/organizer/trips/${template.slug}/edit`}
                          className="rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-600 transition hover:border-stone-300 hover:text-stone-900"
                        >
                          Edit
                        </Link>
                      </div>
                    </div>

                    {/* Nested runs */}
                    {runs.length > 0 && (
                      <div className="border-t border-stone-100">
                        {runs.map((run, idx) => (
                          <TripRunRow key={run.id} run={run} idx={idx} />
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* ── Reviews tab ── */}
          {activeView === "reviews" && (
            <div className="mt-6 space-y-4">
              <div>
                <h2 className="text-lg font-bold text-stone-900">Reviews</h2>
                <p className="mt-0.5 text-sm text-stone-500">Approved reviews from participants on your trips. Click Reply to add or edit your public response.</p>
              </div>
              {organizerReviews.length === 0 ? (
                <div className="rounded-2xl border border-stone-200 bg-white px-6 py-12 text-center shadow-sm">
                  <p className="text-stone-500">No approved reviews yet.</p>
                </div>
              ) : (
                <ul className="space-y-4">
                  {organizerReviews.map((review) => (
                    <li key={review.id} className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="font-semibold text-stone-900">{review.full_name ?? "Verified joiner"}</p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-amber-400">{"★".repeat(Math.round(review.rating))}</span>
                            <span className="text-stone-200">{"★".repeat(5 - Math.round(review.rating))}</span>
                            <span className="text-xs text-stone-500">
                              {new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" }).format(new Date(review.created_at))}
                            </span>
                          </div>
                        </div>
                        {review.trips && (
                          <Link
                            href={`/trips/${review.trips.slug}`}
                            target="_blank"
                            className="shrink-0 rounded-lg border border-stone-200 px-2.5 py-1 text-xs font-medium text-stone-600 transition hover:border-trailhead hover:text-trailhead"
                          >
                            {review.trips.title}
                          </Link>
                        )}
                      </div>
                      <p className="mt-3 leading-relaxed text-stone-600">{review.body}</p>
                      {review.organizer_response && (
                        <div className="mt-3 ml-4 rounded-xl border border-stone-100 bg-stone-50 px-4 py-3">
                          <p className="text-xs font-semibold text-stone-500">Your response</p>
                          <p className="mt-1 text-sm leading-relaxed text-stone-600">{review.organizer_response}</p>
                        </div>
                      )}
                      <RespondToReviewForm
                        reviewId={review.id}
                        currentResponse={review.organizer_response ?? ""}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* ── Earnings tab ── */}
          {activeView === "earnings" && (
            <div className="mt-6 space-y-8">
              {/* Pending earnings */}
              <div>
                <h2 className="text-lg font-bold text-stone-900">Pending Earnings</h2>
                <p className="mt-0.5 text-sm text-stone-500">Confirmed bookings ready for your next payout. Most are ready about two days after booking.</p>
                <div className="mt-4 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-100 bg-stone-50 px-5 py-4">
                    <div>
                      <p className="text-2xl font-bold text-trailhead">
                        {formatPeso(pendingEarningsTotal)}
                      </p>
                      <p className="text-sm text-stone-500">pending payout</p>
                    </div>
                    <div className="text-right text-sm text-stone-500">
                      <p className="font-medium text-stone-700">Estimated next payout</p>
                      <p>
                        {(() => {
                          // Sama runs payouts on Wednesday. The Manila date string is parsed as UTC
                          // midnight so the weekday and the day arithmetic are both read in UTC and
                          // stay on the Manila calendar day, whatever timezone the server runs in.
                          const d = new Date(`${todayManilaDate()}T00:00:00Z`);
                          const daysUntilWednesday = (3 - d.getUTCDay() + 7) % 7;
                          d.setUTCDate(d.getUTCDate() + daysUntilWednesday);
                          return new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" }).format(d);
                        })()}
                      </p>
                    </div>
                  </div>
                  {unpaidBookingRows.length === 0 ? (
                    <p className="px-5 py-8 text-center text-sm text-stone-500">No pending earnings yet.</p>
                  ) : (
                    <>
                    {/* Mobile cards */}
                    <div className="divide-y divide-stone-100 lg:hidden">
                      {unpaidBookingRows.map((b) => (
                        <div key={b.id} className="px-5 py-4">
                          <p className="font-semibold text-stone-900">{b.tripTitle}</p>
                          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                            <div>
                              <dt className="text-xs font-medium uppercase tracking-wide text-stone-500">Slots</dt>
                              <dd className="mt-0.5 text-stone-700">{b.slots}</dd>
                            </div>
                            <div>
                              <dt className="text-xs font-medium uppercase tracking-wide text-stone-500">Gross</dt>
                              <dd className="mt-0.5 text-stone-700">{formatPeso(b.grossAmount)}</dd>
                            </div>
                            <div>
                              <dt className="text-xs font-medium uppercase tracking-wide text-stone-500">Commission</dt>
                              <dd className="mt-0.5 text-stone-700">
                                {formatPeso(b.commissionAmount)}
                                {b.commissionRate != null && (
                                  <span className="ml-1 text-xs text-stone-500">({commissionRateToPercent(b.commissionRate)}%)</span>
                                )}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-xs font-medium uppercase tracking-wide text-stone-500">Your earnings</dt>
                              <dd className="mt-0.5 font-semibold text-trailhead">{formatPeso(b.netAmount)}</dd>
                            </div>
                          </dl>
                        </div>
                      ))}
                    </div>
                    {/* Desktop table */}
                    <table className="hidden w-full text-sm lg:table">
                      <thead>
                        <tr className="border-b border-stone-100 text-xs font-semibold uppercase tracking-wide text-stone-500">
                          <th className="px-5 py-2.5 text-left">Trip</th>
                          <th className="px-5 py-2.5 text-right">Slots</th>
                          <th className="px-5 py-2.5 text-right">Gross</th>
                          <th className="px-5 py-2.5 text-right">Commission</th>
                          <th className="px-5 py-2.5 text-right">Your earnings</th>
                        </tr>
                      </thead>
                      <tbody>
                        {unpaidBookingRows.map((b) => (
                          <tr key={b.id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                            <td className="px-5 py-3 text-stone-900">{b.tripTitle}</td>
                            <td className="px-5 py-3 text-right text-stone-600">{b.slots}</td>
                            <td className="px-5 py-3 text-right text-stone-600">
                              {formatPeso(b.grossAmount)}
                            </td>
                            <td className="px-5 py-3 text-right text-stone-600">
                              <span>{formatPeso(b.commissionAmount)}</span>
                              {b.commissionRate != null && (
                                <span className="block text-xs text-stone-500">{commissionRateToPercent(b.commissionRate)}%</span>
                              )}
                            </td>
                            <td className="px-5 py-3 text-right font-semibold text-trailhead">
                              {formatPeso(b.netAmount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </>
                  )}
                </div>
              </div>

              {/* Pending deduction notice */}
              {pendingDeductionRows.length > 0 && (
                <div className="overflow-hidden rounded-2xl border border-amber-200 bg-amber-50 shadow-sm">
                  <div className="border-b border-amber-100 px-5 py-4">
                    <h2 className="text-base font-bold text-amber-900">Upcoming Deduction</h2>
                    <p className="mt-1 text-sm text-amber-800">
                      A deduction of{" "}
                      <span className="font-semibold">
                        {formatPeso(totalPendingDeductions)}
                      </span>{" "}
                      will be applied to your next payout for a refund issued after a previous payout was sent. This keeps your account balanced without requiring a manual transfer back.
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                  <table className="w-full min-w-[420px] text-sm">
                    <thead>
                      <tr className="border-b border-amber-100 text-xs font-semibold uppercase tracking-wide text-amber-700">
                        <th className="px-3 py-2.5 text-left sm:px-5">Date</th>
                        <th className="px-3 py-2.5 text-left sm:px-5">Booking ref</th>
                        <th className="px-3 py-2.5 text-right sm:px-5">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pendingDeductionRows.map((d) => (
                        <tr key={d.id} className="border-b border-amber-100 last:border-0">
                          <td className="whitespace-nowrap px-3 py-3 text-stone-600 sm:px-5">
                            {new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" }).format(new Date(d.createdAt))}
                          </td>
                          <td className="px-3 py-3 text-stone-700 sm:px-5">#{d.bookingId}</td>
                          <td className="px-3 py-3 text-right font-semibold text-red-700 sm:px-5">
                            −{formatPeso(d.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </div>
              )}

              {/* Payout history */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <h2 className="text-lg font-bold text-stone-900">Payout History</h2>
                    <p className="text-sm text-stone-500">
                      Lifetime earnings:{" "}
                      <span className="font-semibold text-stone-900">
                        {formatPeso(lifetimeEarnings)}
                      </span>
                    </p>
                  </div>
                  {payoutHistoryRows.length > 0 && <ExportEarningsCsvButton rows={payoutHistoryRows} />}
                </div>
                <div className="mt-4 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
                  {payoutHistoryRows.length === 0 ? (
                    <p className="px-5 py-8 text-center text-sm text-stone-500">No payouts received yet.</p>
                  ) : (
                    <>
                    {/* Mobile cards */}
                    <div className="divide-y divide-stone-100 lg:hidden">
                      {payoutHistoryRows.map((p) => (
                        <div key={p.id} className="px-5 py-4">
                          <p className="font-semibold text-stone-900">
                            {new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" }).format(new Date(p.remittedAt))}
                          </p>
                          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                            <div>
                              <dt className="text-xs font-medium uppercase tracking-wide text-stone-500">Amount received</dt>
                              <dd className="mt-0.5 font-semibold text-trailhead">{formatPeso(p.netAmount)}</dd>
                            </div>
                            <div>
                              <dt className="text-xs font-medium uppercase tracking-wide text-stone-500">Bookings</dt>
                              <dd className="mt-0.5 text-stone-700">{p.bookingCount}</dd>
                            </div>
                            <div className="col-span-2 min-w-0">
                              <dt className="text-xs font-medium uppercase tracking-wide text-stone-500">Reference</dt>
                              <dd className="mt-0.5 break-words font-mono text-xs text-stone-700">{p.remittanceReference ?? "—"}</dd>
                            </div>
                          </dl>
                        </div>
                      ))}
                    </div>
                    {/* Desktop table */}
                    <table className="hidden w-full text-sm lg:table">
                      <thead>
                        <tr className="border-b border-stone-100 text-xs font-semibold uppercase tracking-wide text-stone-500">
                          <th className="px-5 py-2.5 text-left">Date remitted</th>
                          <th className="px-5 py-2.5 text-right">Amount received</th>
                          <th className="px-5 py-2.5 text-right">Bookings</th>
                          <th className="px-5 py-2.5 text-left">Reference</th>
                        </tr>
                      </thead>
                      <tbody>
                        {payoutHistoryRows.map((p) => (
                          <tr key={p.id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                            <td className="whitespace-nowrap px-5 py-3 text-stone-600">
                              {new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" }).format(new Date(p.remittedAt))}
                            </td>
                            <td className="px-5 py-3 text-right font-semibold text-trailhead">
                              {formatPeso(p.netAmount)}
                            </td>
                            <td className="px-5 py-3 text-right text-stone-600">{p.bookingCount}</td>
                            <td className="px-5 py-3 font-mono text-xs text-stone-700">{p.remittanceReference ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      <footer className="border-t border-stone-200 bg-white px-4 py-6 text-center text-sm text-stone-500">
        © {new Date().getFullYear()} Sama.
        {" · "}
        <Link href="/terms" className="underline-offset-4 hover:text-trailhead hover:underline">
          Terms of Service
        </Link>
        {" · "}
        <Link href="/privacy" className="underline-offset-4 hover:text-trailhead hover:underline">
          Privacy Policy
        </Link>
        {" · "}
        <a href="mailto:hello@sama.com.ph" className="underline-offset-4 hover:text-trailhead hover:underline">
          Contact
        </a>
      </footer>
    </div>
  );
}
