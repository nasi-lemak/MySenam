import { fold, icsText } from "./booking-links";
import { getDb } from "./db";
import { translator, type Locale } from "./i18n";
import { ownShifts, type OwnShift, type PersonKind } from "./rosters";
import { siteName } from "./site";
import { venueBaseUrl } from "./storefront";
import { addDays, todayISO } from "./time";
import { venueZoneOf } from "./zones";

/**
 * A person's own rostered shifts as calendar events (lib/rosters.ts `ownShifts`): on a coach's own calendar link
 * (lib/coach-schedule.ts), and on a member of staff's own link (`/api/roster-calendar/<token>.ics`). Only the person's own
 * shifts, only on their own link: nobody else's shifts, no customer's name or number. What people read is in `locale`;
 * what calendar apps read is as iCalendar has it.
 */

/** From a week back to as far ahead as anybody can book. */
const DAYS_BACK = 7;
const DAYS_AHEAD = 90;

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** The built-in roles in the reader's language; a role of the venue's own as it named it. */
function roleWords(t: ReturnType<typeof translator>, s: Pick<OwnShift, "roleKey" | "roleName">): string {
  const phrase = ({ range_officer: "sv1.role.range_officer", lifeguard: "sv1.role.lifeguard", instructor: "sv1.role.instructor" } as const)[s.roleKey as "range_officer"];
  return phrase ? t(phrase) : s.roleName;
}

/** The VEVENT lines of a person's shifts at a venue, newest to come last. */
export async function shiftEvents(venueId: number, person: { kind: PersonKind; id: number }, locale: Locale, zone: string, where?: string): Promise<string[]> {
  const t = translator(locale);
  const today = todayISO(zone);
  const host = new URL(await venueBaseUrl(venueId)).host;
  const shifts = await ownShifts(venueId, person, addDays(today, -DAYS_BACK), DAYS_BACK + DAYS_AHEAD);
  const now = stamp(Date.now());
  return shifts.flatMap((s) => [
    "BEGIN:VEVENT",
    `UID:shift-${venueId}-${person.kind}${person.id}-${s.from}@${host}`,
    `DTSTAMP:${now}`,
    `DTSTART:${stamp(s.from)}`,
    `DTEND:${stamp(s.to)}`,
    `SUMMARY:${icsText(t("sv1.cal.shift", { role: roleWords(t, s) }))}`,
    // Somebody working at several branches (ADR 0092): which branch each shift is at.
    ...(where ? [`LOCATION:${icsText(where)}`] : []),
    "END:VEVENT",
  ]);
}

/** A member of staff's own shifts as a calendar file. */
export async function staffShiftCalendar(admin: { id: number; name: string; venueId: number | null }, locale: Locale): Promise<string> {
  const t = translator(locale);
  // Every branch they work at (their home first), each branch's shifts in its own place: one login, one calendar (ADR 0092).
  const branches = admin.venueId === null
    ? []
    : ((await getDb()
        .prepare(
          `SELECT v.id, v.name, v.time_zone, v.lat, v.lng FROM staff_venue_roles r JOIN venues v ON v.id = r.venue_id
            WHERE r.admin_id = ? ORDER BY v.id <> ?, v.id`
        )
        .all(admin.id, admin.venueId)) as { id: number; name: string; time_zone: string | null; lat: number | null; lng: number | null }[]);
  const row = branches[0];
  const zone = row ? venueZoneOf(row) : "UTC";
  const events: string[] = [];
  for (const b of branches)
    events.push(...(await shiftEvents(b.id, { kind: "staff", id: admin.id }, locale, venueZoneOf(b), branches.length > 1 ? b.name : undefined)));
  const named = branches.map((b) => b.name).join(", ");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${icsText(siteName())}//Staff shifts//EN`,
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsText(t("sv1.cal.name", { venue: named }))}`,
    `X-WR-TIMEZONE:${zone}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT30M",
    "X-PUBLISHED-TTL:PT30M",
    ...events,
    "END:VCALENDAR",
  ]
    .map(fold)
    .join("\r\n");
}
