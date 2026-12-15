import { createHash } from "node:crypto";
import { fold, icsText, toUtcStamp } from "./booking-links";
import type { groupPlanCalendarDetails } from "./group-plan-court";

type CalendarDetails = NonNullable<Awaited<ReturnType<typeof groupPlanCalendarDetails>>>;
const title = (details: CalendarDetails) => `${details.courtName} @ ${details.venueName}`;
const safeText = (value: string) => icsText(value.replace(/\r(?!\n)/g, "\n"));
const start = (details: CalendarDetails) => toUtcStamp(details.date, details.startMin / 60, details.timeZone);
const end = (details: CalendarDetails) => toUtcStamp(details.date, details.endMin / 60, details.timeZone);

/**
 * A standalone calendar snapshot. No booking reference, amount, participant or private plan URL. Its identity is the
 * plan's, not the booking's (ADR 0112): one UID per plan, SEQUENCE its recovery revision, so a replacement booking's
 * entry replaces the original's in a calendar that imports it again, instead of standing beside a cancelled one.
 */
export function groupPlanIcs(planId: string, details: CalendarDetails, now = new Date(), revision = 0): string {
  const uid = createHash("sha256").update("group-plan-calendar:" + planId).digest("hex");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MySenam//Group plan//EN", "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT", `UID:${uid}@mysenam`, `SEQUENCE:${revision}`, "STATUS:CONFIRMED",
    `DTSTAMP:${now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`,
    `DTSTART:${start(details)}`, `DTEND:${end(details)}`,
    `SUMMARY:${safeText(title(details))}`,
    ...(details.venueAddress ? [`LOCATION:${safeText(details.venueAddress)}`] : []),
    "END:VEVENT", "END:VCALENDAR", "",
  ].map(fold).join("\r\n");
}

export function groupPlanGoogleCalendar(details: CalendarDetails): string {
  const params = new URLSearchParams({
    action: "TEMPLATE", text: title(details), dates: `${start(details)}/${end(details)}`,
    ...(details.venueAddress ? { location: details.venueAddress } : {}),
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}
