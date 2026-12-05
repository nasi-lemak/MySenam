import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { checkInPosterQrSvg, checkInPosterUrl, posterSecondLanguage, posterSize } from "@/lib/checkin-poster";
import { entryResource } from "@/lib/entries";
import { LOCALE_NAMES, LOCALES, translator, type Phrase } from "@/lib/i18n";
import { mayShowVenue, pageViewer } from "@/lib/listing";
import { siteName } from "@/lib/site";
import { getVenue } from "@/lib/store";
import PrintButton from "@/app/venue/[id]/poster/PrintButton";

export const dynamic = "force-dynamic";

/** An A5 sheet is an A4 one scaled by this: its sides are 1/√2 of A4's. */
const A5_SCALE = Math.SQRT1_2;

export const metadata: Metadata = { title: "Self check-in poster", robots: { index: false } };

/**
 * The self check-in poster (ADR 0097): a page to print and put up by a resource that takes entries, with the QR code of
 * its own check-in page (`/checkin/entry/<court>`) on the venue's storefront domain, the address to type where a camera
 * will not read it, and what to do, in English with one more of the site's languages under it (`?lang=`, Malay unless
 * another is asked; `en` for English alone). `?size=a5` prints it on A5, A4 otherwise.
 *
 * The code is the same for everybody and carries nothing of anybody's, so it is no proof of being there: a check-in
 * made from it is the customer's own (`channel` `self`), as the desk sees it. Where the venue does not let customers
 * check themselves in here, the page says so in place of a code.
 */
export default async function CheckInPosterPage({
  params,
  searchParams,
}: {
  params: Promise<{ courtId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const courtId = Number((await params).courtId);
  if (!Number.isInteger(courtId) || courtId <= 0) notFound();
  const resource = await entryResource(courtId);
  if (!resource || !(await mayShowVenue(resource.venueId, await pageViewer())).show) notFound();
  const venue = await getVenue(resource.venueId);
  if (!venue) notFound();
  const query = (await searchParams) ?? {};
  const size = posterSize(query.size);
  const second = posterSecondLanguage(query.lang);
  const en = translator("en");
  const other = second ? translator(second) : null;
  /** A line in English, and in the second language under it. */
  const both = (phrase: Phrase) => ({ en: en(phrase), other: other ? other(phrase) : null });
  const url = await checkInPosterUrl(resource.venueId, resource.courtId);
  const svg = resource.selfCheckIn ? await checkInPosterQrSvg(url) : null;
  const a5 = size === "a5";
  const here = (over: { size?: string; lang?: string }) => {
    const q = new URLSearchParams({ size, lang: second ?? "en", ...over });
    return `/checkin/entry/${courtId}/poster?${q}`;
  };
  const steps = (["pst.step1", "pst.step2", "pst.step3"] as const).map(both);

  return (
    <div className="mx-auto max-w-2xl py-4 text-center print:py-0">
      {/* One sheet: the layout's padding and background left off on paper, and the blue band printed even where the browser
          leaves backgrounds out by default. */}
      <style>{`@page { size: ${a5 ? "A5" : "A4"} portrait; margin: ${a5 ? 8.5 : 12}mm; }
@media print { body { background: #fff !important; } main { padding: 0 !important; max-width: none !important; }
  [data-testid="checkin-poster"] { -webkit-print-color-adjust: exact; print-color-adjust: exact; break-inside: avoid; } }`}</style>
      <div className="mb-6 flex flex-wrap items-center justify-center gap-3 text-sm print:hidden" data-testid="poster-controls">
        <PrintButton />
        <span className="inline-flex overflow-hidden rounded-lg border border-brand-300">
          {(["a4", "a5"] as const).map((s) => (
            <Link key={s} href={here({ size: s })} aria-current={size === s ? "page" : undefined} className={`px-3 py-2 font-semibold ${size === s ? "bg-brand-700 text-white" : "bg-white text-brand-800 hover:bg-brand-50"}`}>
              {s.toUpperCase()}
            </Link>
          ))}
        </span>
        <span className="inline-flex overflow-hidden rounded-lg border border-brand-300">
          {LOCALES.map((l) => (
            <Link key={l} href={here({ lang: l })} aria-current={(second ?? "en") === l ? "page" : undefined} className={`px-3 py-2 ${(second ?? "en") === l ? "bg-brand-700 font-semibold text-white" : "bg-white text-brand-800 hover:bg-brand-50"}`}>
              {l === "en" ? "English only" : `+ ${LOCALE_NAMES[l]}`}
            </Link>
          ))}
        </span>
      </div>
      {/* A5 is A4 scaled by 1/√2, as the sheets are: one layout, so what fits one fits the other. */}
      <article
        data-testid="checkin-poster"
        data-size={size}
        style={a5 ? { zoom: A5_SCALE } : undefined}
        className="mx-auto overflow-hidden rounded-2xl border-2 border-brand-800 bg-white print:rounded-none print:border-0"
      >
        <header className="bg-brand-800 text-white px-8 py-6 print:py-5">
          <p className="font-semibold uppercase tracking-widest text-accent text-sm">{venue.name}</p>
          <h1 className="mt-1 font-black leading-tight text-5xl">{both("pst.title").en}</h1>
          {other && <p className="mt-1 font-bold text-brand-100 text-3xl">{both("pst.title").other}</p>}
          <p className="mt-2 flex flex-wrap items-center justify-center gap-2 font-medium text-xl">
            {resource.name}
            <span className="rounded-full bg-accent px-2.5 py-0.5 font-semibold text-on-accent text-sm">
              {en("pst.noBookingNeeded")}
              {other ? ` · ${other("pst.noBookingNeeded")}` : ""}
            </span>
          </p>
        </header>
        <div className="px-8 py-6">
          {svg ? (
            <>
              <div className="mx-auto rounded-2xl border-[6px] border-accent p-2 [&>svg]:h-auto [&>svg]:w-full w-80 print:w-64" data-testid="poster-qr" dangerouslySetInnerHTML={{ __html: svg }} />
              <p className="mt-4 font-semibold text-slate-900 text-xl">
                {en("pst.scan")}
                {other && <span className="block font-medium text-brand-700">{other("pst.scan")}</span>}
              </p>
              <p className="mt-3 text-slate-600 text-sm">
                {en("pst.orType")}
                {other ? ` · ${other("pst.orType")}` : ""}
              </p>
              <p className="mx-auto mt-1 inline-block break-all rounded-lg bg-brand-50 px-3 py-1.5 font-mono font-semibold text-brand-900 text-lg" data-testid="poster-url">
                {url}
              </p>
              <ol className="mx-auto mt-5 max-w-md space-y-2 text-left text-slate-800 text-base">
                {steps.map((s, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent font-bold text-on-accent">{i + 1}</span>
                    <span>
                      {s.en}
                      {s.other && <span className="block text-brand-700">{s.other}</span>}
                    </span>
                  </li>
                ))}
              </ol>
              <p className="mx-auto mt-5 max-w-md rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-left text-slate-700 text-sm" data-testid="poster-self-note">
                {en("pst.selfNote")}
                {other && <span className="block text-brand-700">{other("pst.selfNote")}</span>}
              </p>
            </>
          ) : (
            <p className="mx-auto max-w-md rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900" data-testid="poster-self-off">
              {en("err.NBK_SELF_OFF", { name: resource.name })}
              {other && <span className="block">{other("err.NBK_SELF_OFF", { name: resource.name })}</span>}
            </p>
          )}
          <p className="mt-4 text-xs font-semibold tracking-wide text-brand-700">{siteName()}</p>
        </div>
      </article>
    </div>
  );
}
