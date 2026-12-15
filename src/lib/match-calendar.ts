// Client-safe: a match from "Your matches" (lib/my-matches.ts) as a calendar event, in the style of a booking's
// (lib/booking-links.ts icsCalendar): the venue's wall-clock time as UTC, escaped and folded text, a reminder an hour before.
// The same event is in the file of one match (`matchIcs`) and in the account's calendar feed (lib/match-feed.ts).
import { DEFAULT_SITE_NAME } from "./site";
import { addDays } from "./time";
import { fold, icsText, toUtcStamp } from "./booking-links";
import type { T } from "./i18n";
import type { MyMatch } from "./my-matches";
import "./phrases/account";

export interface MatchCalendarInfo {
  /** Unique per match ("tournament-12"): the event's UID, so a second download updates the same entry. */
  key: string;
  date: string;
  /** Null while only the day is known: then, in a feed, an event for the whole day. */
  startMin: number | null;
  minutes: number | null;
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

const timed = (m: MatchCalendarInfo) => Number.isInteger(m.startMin) && (m.minutes ?? 0) > 0;

/**
 * What a calendar shows of one of the account's matches, in its language: the competition and the other side as the
 * public sees them, and whom it is for where the account plays it for somebody it acts for (their name, which only
 * this account is shown: lib/my-matches.ts `forName`); the court and venue; the match's page on `origin`.
 *
 * A match between two sides the account answers for (B149) is one event, as it is one row in *Your matches*: the other
 * side by the name the account may see (`opponent`), and marked as both sides the account's, naming each person it acts
 * for on either side (`forName`, `alsoFor`), as Play does; a side of its own, or one it partners, adds no name.
 */
export function matchCalendarInfo(t: T, m: MyMatch, origin: string): MatchCalendarInfo | null {
  if (!m.date) return null;
  const what = m.opponent ? t("ym.icsSummary", { event: m.event, name: m.opponent }) : m.event;
  const names = m.alsoFor ? [...new Set([m.forName, m.alsoFor.forName].filter((n): n is string => Boolean(n)))].join(", ") : "";
  return {
    key: m.key,
    date: m.date,
    startMin: m.startMin,
    minutes: m.minutes,
    timeZone: m.timeZone,
    summary: m.alsoFor
      ? names
        ? t("ym.icsBoth", { summary: what, names })
        : t("ym.icsBothSides", { summary: what })
      : m.forName
        ? t("ym.icsFor", { summary: what, name: m.forName })
        : what,
    location: [m.court, m.venueName].filter(Boolean).join(", "),
    url: `${origin}${m.link}`,
    siteName: t.site,
  };
}

/**
 * The VEVENT lines of a match: at its time with a reminder an hour before, or, with a day and no time yet, for the
 * whole day without one; none without a day.
 */
export function matchEvent(m: MatchCalendarInfo): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(m.date)) return [];
  const about = [
    `SUMMARY:${icsText(m.summary)}`,
    `LOCATION:${icsText(m.location)}`,
    ...(m.url ? [`URL:${m.url}`, `DESCRIPTION:${icsText(m.url)}`] : []),
  ];
  if (!timed(m)) {
    const day = m.date.replace(/-/g, "");
    return ["BEGIN:VEVENT", `UID:${m.key}@mysenam`, `DTSTAMP:${day}T000000Z`, `DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${addDays(m.date, 1).replace(/-/g, "")}`, ...about, "END:VEVENT"];
  }
  const start = toUtcStamp(m.date, m.startMin! / 60, m.timeZone);
  const end = toUtcStamp(m.date, (m.startMin! + m.minutes!) / 60, m.timeZone);
  return [
    "BEGIN:VEVENT",
    `UID:${m.key}@mysenam`,
    `DTSTAMP:${start}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    ...about,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsText(m.summary)}`,
    "TRIGGER:-PT1H",
    "END:VALARM",
    "END:VEVENT",
  ];
}

/** A match as a calendar file, or null when it has no day and time yet. */
export function matchIcs(m: MatchCalendarInfo): string | null {
  if (!m.date || !timed(m)) return null;
  const site = m.siteName ?? DEFAULT_SITE_NAME;
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", `PRODID:-//${icsText(site)}//Match//EN`, "METHOD:PUBLISH", ...matchEvent(m), "END:VCALENDAR"];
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
