import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { coachChoice } from "@/lib/lesson-coaches";
import { coachById } from "@/lib/coaching";
import { aheadFor } from "@/lib/house-rules";
import { mayShowVenue, pageViewer } from "@/lib/listing";
import { serverT } from "@/lib/locale";
import { takesPaymentOnline } from "@/lib/payments";
import { money } from "@/lib/region";
import { getVenue, venueHours } from "@/lib/store";
import { currentStorefront, shows } from "@/lib/storefront";
import { addDays, todayISO } from "@/lib/time";
import { sportLabel } from "@/lib/i18n";
import CoachBooking from "@/components/CoachBooking";
import { CoachTeachingFacts } from "@/components/CoachTeachingFacts";
import { readTag, readVia, sourceQuery } from "@/lib/booking-source";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Book a lesson", robots: { index: false } };

/** Booking a one-to-one lesson with one of a venue's coaches. */
export default async function CoachPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; coachId: string }>;
  searchParams: Promise<{ via?: string; c?: string }>;
}) {
  const { id: rawId, coachId } = await params;
  const { via, c } = await searchParams;
  // Where the visitor came from, carried from the venue page's link (lib/booking-source.ts).
  const source = { via: readVia(via), tag: readTag(c) };
  const id = Number(rawId);
  const viewer = await pageViewer();
  if (!Number.isInteger(id) || !shows(await currentStorefront(), id) || !(await mayShowVenue(id, viewer)).show) notFound();
  const [venue, coach] = await Promise.all([getVenue(id), coachById(Number(coachId))]);
  if (!venue || !coach || !coach.active || coach.venueId !== id) notFound();
  // A venue that assigns the coach takes lessons for a sport, not a coach by name.
  if ((await coachChoice(id)) === "venue") redirect(`/venue/${id}/lesson?sport=${coach.sports[0]}${source.via ? `&${sourceQuery(source.via, source.tag)}` : ""}`);
  const t = await serverT();
  const { zone } = await venueHours(id);
  // What the coach's first sport is sold by; the form follows the sport picked.
  const today = todayISO(zone);
  const ahead = await aheadFor(id, viewer.userId);
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <Link href={`/venue/${id}`} className="text-sm font-medium text-brand-700 hover:underline">
        ← {venue.name}
      </Link>
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold">🎓 {coach.name}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {coach.sports.map((s) => sportLabel(t, s)).join(", ")} · {t("coach.rate", { amount: money(coach.rate) })}
        </p>
        {coach.bio && <p className="mt-2 whitespace-pre-line text-sm text-slate-700">{coach.bio}</p>}
        {/* What is said of their teaching, qualifications as declared, where anything is (B142): shown, never a condition. */}
        <CoachTeachingFacts t={t} teaching={coach.teaching} className="mt-2" />
        <CoachBooking
          venueId={id}
          venueName={venue.name}
          coach={{ id: coach.id, name: coach.name, sports: coach.sports, rate: coach.rate }}
          dates={Array.from({ length: ahead + 1 }, (_, i) => addDays(today, i))}
          payOnline={await takesPaymentOnline(id)}
          timeZone={zone}
          source={source}
        />
      </div>
    </div>
  );
}
