"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import type { T } from "@/lib/i18n";
import type { VenueContact as Contact } from "@/lib/venue-contact";
import VenueContact from "@/components/VenueContact";

/** The venue's cancellation terms, as My Booking and the booking terms carry them (lib/booking-terms.ts). */
export interface CancelTerms {
  cutoffHours: number;
  /** Percent kept on a late online cancellation; null: none after the cutoff. */
  lateKeep: number | null;
  /** No late cancelling for a share back, but the court may be given back late, nothing refunded. */
  giveBack?: boolean;
}

/** The terms as lines a customer reads, in the words the booking terms use. */
export function termLines(t: T, terms: CancelTerms): string[] {
  if (terms.cutoffHours <= 0) return [t("terms.untilStart")];
  return [
    t.plural("mine.freeCancel", terms.cutoffHours),
    terms.lateKeep !== null && terms.lateKeep > 0
      ? t("terms.lateKeep", { pct: terms.lateKeep })
      : terms.giveBack
        ? t("q8a.terms.giveBack")
        : t("terms.lateCall"),
  ];
}

/**
 * *Need help with this booking?* (the team's decisions of 23 November 2026; lib/support.ts): the venue first, since most
 * questions about a booking are its own (its number and WhatsApp chat, components/VenueContact.tsx, and its cancellation
 * terms), then *Report a problem* to the platform's operator for what the venue cannot answer, the booking code carried
 * into the form. On My Booking and on the booking confirmation. Given no terms, it reads them for `venueId`.
 */
export default function BookingHelp({
  t,
  venue,
  contact,
  code,
  terms,
  venueId,
  sport,
}: {
  t: T;
  venue: string;
  contact: Contact | null | undefined;
  code?: string;
  terms?: CancelTerms | null;
  venueId?: number;
  sport?: string;
}) {
  const [read, setRead] = useState<CancelTerms | null>(null);
  useEffect(() => {
    if (terms !== undefined || venueId === undefined) return;
    let live = true;
    void fetch(`/api/venues/${venueId}/terms${sport ? `?sport=${encodeURIComponent(sport)}` : ""}`, { cache: "no-store" })
      .then((r) => (r.ok ? readJson(r) : null))
      .then((d: { terms?: { cutoffHours: number; lateKeep: number | null; giveBack?: boolean } } | null) => {
        if (live && d?.terms) setRead({ cutoffHours: d.terms.cutoffHours, lateKeep: d.terms.lateKeep, giveBack: !!d.terms.giveBack });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [terms, venueId, sport]);
  const shown = terms ?? read;
  const report = `/support?topic=booking${code ? `&booking=${encodeURIComponent(code)}` : ""}`;
  return (
    <section aria-labelledby="booking-help-title" className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700" data-testid="booking-help">
      <h3 id="booking-help-title" className="font-semibold text-slate-900">
        {t("sup.help.title")}
      </h3>
      <p className="mt-1 text-xs text-slate-600">{t("sup.help.venueFirst", { venue })}</p>
      <VenueContact t={t} venue={venue} contact={contact} code={code} className="mt-1 text-sm text-slate-700" />
      {shown && (
        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-slate-600" data-testid="booking-help-terms">
          {termLines(t, shown).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <Link href={report} className="mt-2 inline-block text-xs font-medium text-brand-700 underline">
        {t("sup.help.report")}
      </Link>
    </section>
  );
}
