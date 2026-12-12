import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { mayShowVenue, pageViewer } from "@/lib/listing";
import { siteName } from "@/lib/site";
import { getVenue } from "@/lib/store";
import { venueActivity, venueBookingUrl, venueQrSvg } from "@/lib/venue-link";
import { readTag, TAG_PARAM } from "@/lib/booking-source";
import { sportsOf } from "@/lib/court-activities";
import { sportLabel, translator } from "@/lib/i18n";
import PrintButton from "./PrintButton";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Booking poster", robots: { index: false } };

/**
 * A page to print and stick up at the counter: the venue's QR code and link,
 * with the activities booked there, in English and Malay, so a customer can book the next game from their phone
 * instead of asking at the desk or on WhatsApp. The QR code is the venue's own
 * link, with its campaign tag where the poster's address has one (`?c=`); the
 * address printed under it is the plain one, short enough to type. With `?sport=` (one the venue offers), the poster is
 * for that activity: its name alone, and the link opening the venue's page on it.
 */
export default async function PosterPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || !(await mayShowVenue(id, await pageViewer())).show) notFound();
  const venue = await getVenue(id);
  if (!venue) notFound();
  const query = await searchParams;
  const asked = await venueActivity(id, typeof query?.sport === "string" ? query.sport : null);
  const url = await venueBookingUrl(id, undefined, asked);
  const svg = await venueQrSvg(id, readTag(query?.[TAG_PARAM]), asked);
  // What is booked here, named in both languages: a poster at a pool or a gym says so, not "court".
  const sports = asked ? [asked] : sportsOf(venue.courts);
  const names = (locale: "en" | "ms") => sports.map((s) => sportLabel(translator(locale), s)).join(" · ");
  const en = names("en");
  const ms = names("ms");

  return (
    <div className="mx-auto max-w-xl py-4 text-center">
      <div className="mb-6 flex justify-center print:hidden">
        <PrintButton />
      </div>
      <article className="rounded-2xl border-2 border-slate-900 bg-white p-8 print:border-0 print:p-0">
        <p className="text-sm font-semibold uppercase tracking-widest text-slate-500">{venue.name}</p>
        <h1 className="mt-3 text-4xl font-black leading-tight text-slate-900">Book online</h1>
        <p className="mt-1 text-2xl font-bold text-brand-700">Tempah dalam talian</p>
        {sports.length > 0 && (
          <p className="mt-3 text-xl font-semibold text-slate-800" data-testid="poster-activities">
            {en}
            {ms !== en && <span className="block text-lg font-medium text-slate-600">{ms}</span>}
          </p>
        )}
        <div className="mx-auto mt-6 w-72 max-w-full [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="mt-4 text-lg font-semibold text-slate-800">Scan with your phone camera · Imbas dengan kamera telefon</p>
        <p className="mt-2 break-all font-mono text-sm text-slate-600">{url}</p>
        <ol className="mx-auto mt-6 max-w-sm space-y-1 text-left text-base text-slate-700">
          <li>1. Pick a day and a free time · Pilih hari dan masa kosong</li>
          <li>2. Enter your name and phone · Masukkan nama dan telefon</li>
          <li>3. Show your booking code here · Tunjukkan kod tempahan di sini</li>
        </ol>
        <p className="mt-6 text-xs text-slate-500">{siteName()}</p>
      </article>
    </div>
  );
}
