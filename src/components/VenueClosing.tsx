"use client";

import Link from "next/link";
import { useT } from "./Language";
import "@/lib/phrases/venue";

/**
 * What a customer sees of a venue closing for good (ADR 0093; lib/venue-closedown.ts): while it is closing, a notice above
 * everything it offers saying the date and that nothing new is sold; once it is marked closed, a plain page saying so instead of
 * the venue, with nothing to book.
 */
export function VenueClosingNotice({ venue, date }: { venue: string; date: string }) {
  const t = useT();
  return (
    <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      {t("vc.banner", { venue, date })}
    </div>
  );
}

export function VenueClosedPage({ venue }: { venue: string }) {
  const t = useT();
  return (
    <div className="mx-auto max-w-md space-y-3 rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
      <h1 className="text-xl font-bold">{t("vc.closedTitle")}</h1>
      <p className="text-sm text-slate-600">{t("vc.closedBody", { venue })}</p>
      <Link href="/" className="inline-block rounded-lg bg-brand-600 px-5 py-2.5 font-semibold text-white hover:bg-brand-700">
        {t("vc.closedFind")}
      </Link>
    </div>
  );
}
