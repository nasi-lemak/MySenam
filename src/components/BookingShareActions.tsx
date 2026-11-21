"use client";

import { downloadIcs, googleCalendarUrl, whatsappShareUrl, type BookingShareInfo } from "@/lib/booking-links";
import { useT } from "@/components/Language";

const button = "rounded-lg border border-slate-300 py-2 text-center text-slate-700 hover:border-brand-500 hover:text-brand-700";

/**
 * A booking's own ways out of the page it was confirmed on: share it, put it
 * in a calendar (Google's, or an .ics file for any other), and directions to
 * the venue where it has a pin or an address. The same helpers the booking
 * form's confirmation uses (lib/booking-links.ts), for the pages a booking is
 * also confirmed on: back from paying, and a waiting-list offer claimed.
 */
export default function BookingShareActions({ info, directions }: { info: BookingShareInfo; directions?: string | null }) {
  const t = useT();
  const shared = { siteName: t.site, ...info };
  return (
    <div className={`mt-5 grid gap-2 text-xs font-medium ${directions ? "grid-cols-2" : "grid-cols-3"}`} data-testid="booking-share-actions">
      <a href={whatsappShareUrl(shared, t)} target="_blank" rel="noopener noreferrer" className={button}>
        📤 {t("done.share")}
      </a>
      <a href={googleCalendarUrl(shared)} target="_blank" rel="noopener noreferrer" className={button}>
        📅 {t("q8b.googleCal")}
      </a>
      <button type="button" onClick={() => downloadIcs(shared)} className={button}>
        ⬇️ {t("done.icsFile")}
      </button>
      {directions && (
        <a href={directions} target="_blank" rel="noopener noreferrer" className={button}>
          🧭 {t("venue.directions")}
        </a>
      )}
    </div>
  );
}
