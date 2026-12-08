import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Navbar } from "@/app/components/navbar";
import { SignedInInstallBanner } from "@/app/components/install/signed-in-install-banner";
import { Footer } from "@/app/components/footer";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { formatPeso } from "@/lib/format";
import { ACTIVITY_TYPES } from "@/lib/activities";

export const revalidate = 300;

export const metadata: Metadata = {
  title: { absolute: "Sama — Philippine outdoor adventures" },
  description:
    "Discover hikes, camps, dives, and island hops across the Philippines. Book trusted trips from local organizers.",
  openGraph: {
    title: "Sama — Philippine outdoor adventures",
    description:
      "Discover hikes, camps, dives, and island hops across the Philippines. Book trusted trips from local organizers.",
    url: `${process.env.NEXT_PUBLIC_SITE_URL || "https://sama.com.ph"}`,
    type: "website",
    images: [{ url: "https://sama.com.ph/opengraph-image.png" }],
  },
};

// Add entries to ACTIVITY_TYPES in lib/activities.ts to expose more activity
// chips on the homepage
const filterChips = ACTIVITY_TYPES;

type Trip = {
  id?: string | number;
  slug: string;
  title: string;
  price: string | number;
  destination: string;
  difficulty: string;
  activity_type: string | null;
  duration: string | null;
  date_start: string;
  remaining_slots: number;
  photos: string[] | null;
  is_template: boolean | null;
  template_id: string | null;
};

function formatPrice(price: string | number) {
  if (typeof price === "string") return price;
  return formatPeso(price);
}

function formatDate(date: string) {
  return new Intl.DateTimeFormat("en-PH", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "Asia/Manila",
  }).format(new Date(date));
}

function DifficultyBadge({ level, className = "" }: { level: string; className?: string }) {
  const colorClass =
    level === "Beginner"
      ? "bg-emerald-100 text-emerald-800"
      : level === "Intermediate"
        ? "bg-amber-100 text-amber-900"
        : "bg-red-100 text-red-800";
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${colorClass} ${className}`}
    >
      {level}
    </span>
  );
}

export default async function Home() {
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("trips")
    .select("id, slug, title, price, destination, difficulty, activity_type, duration, date_start, remaining_slots, photos, is_template, template_id")
    .eq("status", "active")
    .gt("date_start", (() => {
      // Cutoff: tomorrow (PHT date) at 12:00 noon PHT = 04:00 UTC. PHT = UTC+8, no DST.
      const phtOffsetMs = 8 * 60 * 60 * 1000;
      const tomorrowPHT = new Date(Date.now() + phtOffsetMs + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      return `${tomorrowPHT}T04:00:00.000Z`;
    })())
    .gt("remaining_slots", 0)
    .or("is_template.is.null,is_template.eq.false")
    .order("date_start", { ascending: true })
    .limit(8);

  const raw = (data ?? []) as Trip[];
  // Deduplicate: one card per template group (earliest run already first from ORDER BY)
  const seen = new Set<string>();
  const trips = raw.filter((t) => {
    if (!t.template_id) return true;
    if (seen.has(t.template_id)) return false;
    seen.add(t.template_id);
    return true;
  });

  return (
    <div className="min-h-full bg-stone-50 text-stone-900 font-sans">
      <Navbar />

      <main>
        <section className="relative isolate overflow-hidden border-b border-stone-200 bg-trailhead-dark px-4 pt-24 pb-16 md:py-32">
          <Image
            src="/hero.jpg"
            alt=""
            fill
            priority
            quality={80}
            sizes="100vw"
            className="object-cover object-[50%_0%]"
            aria-hidden
          />
          {/* Mobile-only: solid white top fading into a lightened image band so the
              headline/subline sit on airy white and the photo reads as a deliberate
              band behind the search and chips. Hidden on desktop (looks good as-is). */}
          <div
            className="absolute inset-0 bg-gradient-to-b from-white from-30% via-white/70 to-white/35 md:hidden"
            aria-hidden
          />
          <div className="relative mx-auto max-w-3xl lg:max-w-4xl xl:max-w-5xl text-center">
            <h1 className="text-balance text-[2rem] font-medium tracking-tight text-trailhead! sm:text-4xl md:text-5xl xl:text-[5rem]">
              Pinoy-made,<br /> for the Pinoy joiner.
            </h1>
            <p className="mt-3 text-pretty text-stone-700 sm:text-lg">
              Find guided hikes, freediving weekends, and beach trips across the Philippines, led by trusted local organizers.
            </p>
            <form
              action="/trips"
              method="GET"
              className="mt-8 flex flex-col gap-3 sm:mx-auto sm:max-w-xl lg:max-w-2xl sm:flex-row sm:items-stretch"
            >
              <label className="sr-only" htmlFor="search">
                Search trips
              </label>
              <div className="relative flex-1">
                <span
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"
                  aria-hidden
                >
                  🔍
                </span>
                <input
                  id="search"
                  name="search"
                  type="search"
                  placeholder="Search destination, activity, or organizer…"
                  className="w-full rounded-xl border border-stone-300 bg-white py-3 pl-10 pr-4 text-sm text-stone-900 shadow-sm outline-none ring-trailhead/30 placeholder:text-stone-400 focus:border-trailhead focus:ring-2"
                />
              </div>
              <button
                type="submit"
                className="shrink-0 rounded-xl bg-trailhead px-5 py-3 text-sm font-semibold text-white shadow-md transition hover:bg-trailhead-dark sm:w-auto"
              >
                Search
              </button>
            </form>
            <div className="-mx-4 mt-6 flex justify-center gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0 sm:pb-0">
              {filterChips.map((chip) => (
                <Link
                  key={chip}
                  href={`/trips?activity=${encodeURIComponent(chip)}`}
                  className="shrink-0 rounded-full bg-trailhead px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-trailhead-dark sm:text-sm"
                >
                  {chip}
                </Link>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
          <SignedInInstallBanner className="mb-8 sm:max-w-md" />

          <div className="mb-8 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl">
                Upcoming trips
              </h2>
              <p className="mt-1 text-stone-600">
                Trips happening soon with available slots.
              </p>
            </div>
            <Link
              href="/trips"
              className="text-sm font-semibold text-trailhead underline-offset-4 hover:underline"
            >
              View all trips
            </Link>
          </div>
          <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:overflow-visible sm:px-0 sm:pb-0">
          <ul className="flex gap-4 snap-x snap-mandatory sm:grid sm:grid-cols-2 sm:gap-6 lg:grid-cols-4">
            {trips.map((trip, index) => (
              <li key={trip.id ?? trip.title} className="w-[75vw] shrink-0 snap-start sm:w-auto">
                <Link
                  href={`/trips/${trip.slug}`}
                  className="block h-full rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-trailhead focus-visible:ring-offset-2"
                >
                  <article className="flex h-full flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm transition hover:shadow-md">
                  <div className="relative aspect-[2/1] overflow-hidden bg-gradient-to-br from-trailhead/20 via-trailhead-muted to-emerald-100/80 sm:aspect-[4/3]">
                    {trip.photos?.[0] && (
                      <Image
                        src={trip.photos[0]}
                        alt={trip.title}
                        fill
                        className="object-cover"
                        sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 75vw"
                        quality={80}
                        priority={index < 4}
                      />
                    )}
                    {/* Mobile only: chips overlaid top-left on the photo with a subtle backdrop for legibility. Desktop keeps the chips below the image. */}
                    <div className="absolute left-2 top-2 flex flex-wrap items-center gap-1.5 md:hidden">
                      {trip.activity_type && (
                        <span className="inline-flex items-center rounded-full bg-trailhead-muted/95 px-2 py-0.5 text-xs font-semibold text-trailhead shadow-sm ring-1 ring-black/5 backdrop-blur-sm">
                          {trip.activity_type}
                        </span>
                      )}
                      <DifficultyBadge level={trip.difficulty} className="shadow-sm ring-1 ring-black/5 backdrop-blur-sm" />
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col gap-1.5 p-3 md:gap-2 md:p-4">
                    <div className="hidden flex-wrap items-center gap-1.5 md:flex">
                      {trip.activity_type && (
                        <span className="inline-flex items-center rounded-full bg-trailhead-muted px-2 py-0.5 text-xs font-semibold text-trailhead">
                          {trip.activity_type}
                        </span>
                      )}
                      <DifficultyBadge level={trip.difficulty} />
                    </div>
                    <h3 className="font-bold text-stone-900">{trip.title}</h3>
                    <p className="text-sm text-stone-500">{trip.destination}</p>
                    <p className="text-xs text-stone-500">
                      {formatDate(trip.date_start)}{trip.duration && ` · ${trip.duration}`}
                    </p>
                    <div className="mt-auto flex items-center justify-between border-t border-stone-100 pt-2.5 md:pt-3">
                      <p className="text-base font-bold text-trailhead md:text-lg">
                        {formatPrice(trip.price)}
                      </p>
                      <span className={`text-xs font-medium ${trip.remaining_slots < 5 ? "text-red-600" : "text-stone-500"}`}>
                        {trip.remaining_slots} slot{trip.remaining_slots !== 1 ? "s" : ""} left
                      </span>
                    </div>
                  </div>
                </article>
                </Link>
              </li>
            ))}
          </ul>
          </div>
        </section>

        <section className="py-16 bg-white border-t border-stone-100">
          <div className="max-w-4xl mx-auto px-4 text-center">
            <h2 className="text-2xl font-bold text-stone-900 mb-2">How to join a trip</h2>
            <p className="text-stone-500 mb-12">Booking your next adventure takes less than 5 minutes.</p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-10">
              <div className="flex flex-col items-center">
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-xl font-bold mb-4">
                  1
                </div>
                <h3 className="font-semibold text-stone-900 mb-2">Find a trip</h3>
                <p className="text-sm text-stone-500 leading-relaxed">Browse trips by activity, difficulty, or region and find one that fits your schedule.</p>
              </div>
              <div className="flex flex-col items-center">
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-xl font-bold mb-4">
                  2
                </div>
                <h3 className="font-semibold text-stone-900 mb-2">Book and pay securely online.</h3>
                <p className="text-sm text-stone-500 leading-relaxed">Fill in your details and pay securely online via GCash, Maya, or QR Ph.</p>
              </div>
              <div className="flex flex-col items-center">
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-xl font-bold mb-4">
                  3
                </div>
                <h3 className="font-semibold text-stone-900 mb-2">Get your confirmation</h3>
                <p className="text-sm text-stone-500 leading-relaxed">You'll receive a confirmation email right away. Show up ready, everything else is handled.</p>
              </div>
            </div>
          </div>
        </section>

        <aside className="border-t border-trailhead-dark/20 bg-trailhead px-4 py-10 text-white sm:py-12">
          <div className="mx-auto flex max-w-6xl flex-col items-center gap-4 text-center sm:flex-row sm:items-center sm:justify-between sm:text-left">
            <p className="text-lg font-semibold sm:text-xl">
              Are you a trip organizer? List your trips free.
            </p>
            <Link
              href="/organizers"
              className="inline-flex shrink-0 items-center justify-center rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-trailhead shadow transition hover:bg-trailhead-muted"
            >
              Get started
            </Link>
          </div>
        </aside>
      </main>

      <Footer />
    </div>
  );
}
