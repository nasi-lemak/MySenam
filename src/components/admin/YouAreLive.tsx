"use client";

import { useEffect, useState } from "react";
import { BookingLinkCard } from "./BookingLinkCard";
import { useStaffT } from "./StaffLanguage";
import { useTabName } from "./TabNames";
import { STAFF_TAP } from "@/components/ui/Button";

/** How long after going live the card is offered: the first weeks, when the link is new. */
export const LIVE_CARD_DAYS = 30;
const seenKey = (venueId: number) => `mysenam.liveCard.${venueId}`;

/** When a venue went live, as stored (`YYYY-MM-DD HH:MM:SS`, UTC, or ISO), in milliseconds; NaN where unreadable. */
const wentLive = (at: string) => Date.parse(at.includes("T") ? at : `${at.replace(" ", "T").slice(0, 19)}Z`);

/** Whether the card was put away on this browser; read and written in a try, as storage can be refused (a private window). */
function seen(venueId: number): boolean {
  try {
    return window.localStorage.getItem(seenKey(venueId)) !== null;
  } catch {
    return false;
  }
}

/**
 * *You're live* on Today, once a venue has gone live (B319; docs/features/venue-operations.md#today): it says customers can
 * find and book it now, with the booking link to copy, share on WhatsApp or print as a QR poster, the same card
 * the venue's tab keeps. Shown in the first {@link LIVE_CARD_DAYS} days after going live until *Got it* puts it away on
 * this browser (a convenience: nothing is saved anywhere else); the link stays on the venue's tab for good.
 */
export function YouAreLive({ venues, now = Date.now() }: { venues: { id: number; name: string; publishedAt: string | null; suspendedAt: string | null }[]; now?: number }) {
  const t = useStaffT();
  const tabName = useTabName();
  // Read after the page is drawn, so the server's page and the browser's first agree.
  const [put, setPut] = useState<Set<number> | null>(null);
  useEffect(() => setPut(new Set(venues.filter((v) => seen(v.id)).map((v) => v.id))), [venues]);
  if (!put) return null;
  const recent = venues.filter((v) => {
    if (v.publishedAt === null || v.suspendedAt !== null || put.has(v.id)) return false;
    const at = wentLive(v.publishedAt);
    return Number.isFinite(at) && now - at < LIVE_CARD_DAYS * 86_400_000;
  });
  if (recent.length === 0) return null;
  const named = venues.length > 1;
  const gotIt = (venueId: number) => {
    try {
      window.localStorage.setItem(seenKey(venueId), "1");
    } catch {
      // Not kept: it goes for now, and may be offered again on another visit.
    }
    setPut(new Set([...put, venueId]));
  };
  return (
    <>
      {recent.map((v) => (
        <section key={v.id} className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4" data-testid={`you-are-live-${v.id}`} aria-labelledby={`you-are-live-title-${v.id}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id={`you-are-live-title-${v.id}`} className="text-lg font-semibold text-emerald-900">
              {named ? t("liveCard.titleNamed", { venue: v.name }) : t("liveCard.title")}
            </h2>
            <button onClick={() => gotIt(v.id)} className={`inline-flex min-h-8 ${STAFF_TAP} items-center text-sm font-medium text-emerald-800 underline`}>
              {t("liveCard.gotIt")}
            </button>
          </div>
          <p className="mt-1 text-sm text-emerald-900">{t("liveCard.body", { place: tabName("venues") })}</p>
          <div className="mt-3">
            <BookingLinkCard venueId={v.id} venueName={named ? v.name : null} />
          </div>
        </section>
      ))}
    </>
  );
}
