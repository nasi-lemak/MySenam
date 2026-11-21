// Client-safe: one match from "Your matches" (lib/my-matches.ts) as a calendar file, in the style of a booking's
// (lib/booking-links.ts icsCalendar): the venue's wall-clock time as UTC, escaped and folded text, a reminder an hour before.
import { DEFAULT_SITE_NAME } from "./site";
import { fold, icsText, toUtcStamp } from "./booking-links";

export interface MatchCalendarInfo {
  /** Unique per match ("tournament-12"): the event's UID, so a second download updates the same entry. */
  key: string;
  date: string;
  startMin: number;
  minutes: number;
  /** The venue's time zone, which the times are in. */
  timeZone?: string;
  /** What the entry is called: "Club Open: v Aina L." in the account's language. */
  summary: string;
  /** Where: the venue and the court, where known. */
  location: string;
  /** The page it is answered on. */
  url?: string;
  siteName?: string;
}

/** A match as a calendar file, or null when it has no day and time yet. */
export function matchIcs(m: MatchCalendarInfo): string | null {
  if (!m.date || !Number.isInteger(m.startMin) || !(m.minutes > 0)) return null;
  const site = m.siteName ?? DEFAULT_SITE_NAME;
  const start = toUtcStamp(m.date, m.startMin / 60, m.timeZone);
  const end = toUtcStamp(m.date, (m.startMin + m.minutes) / 60, m.timeZone);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${icsText(site)}//Match//EN`,
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${m.key}@mysenam`,
    `DTSTAMP:${start}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${icsText(m.summary)}`,
    `LOCATION:${icsText(m.location)}`,
    ...(m.url ? [`URL:${m.url}`, `DESCRIPTION:${icsText(m.url)}`] : []),
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsText(m.summary)}`,
    "TRIGGER:-PT1H",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n");
}

/** Save it, in the browser. */
export function downloadMatchIcs(m: MatchCalendarInfo): void {
  const text = matchIcs(m);
  if (!text) return;
  const url = URL.createObjectURL(new Blob([text], { type: "text/calendar" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `mysenam-${m.key}.ics`;
  a.click();
  URL.revokeObjectURL(url);
}
