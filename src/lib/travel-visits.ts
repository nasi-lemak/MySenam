import { getDb } from "./db";
import { courtOffers } from "./court-activities";
import { suspendedOn } from "./membership-suspensions";
import { memberNumberTrusted } from "./store";
import type { Court } from "./types";

/**
 * Travel visits (ADR 0087; docs/features/venue-operations.md#travel-visits):
 * independent venues agreeing, each by its own switch, to let one another's
 * members in while they are away from home, a few times a month, with no
 * money between them.
 *
 * A venue in the arrangement does two things at once: it lets in members of
 * the other venues in it, up to its own number of visits a month for each
 * visitor, and its own members may visit them. Nothing is sold and nothing is
 * owed: the visitor pays their home venue as ever, the host is paid nothing,
 * and leaving the arrangement owes nobody anything.
 *
 * **Who.** Somebody themself (never a participant: a child comes in only as a
 * venue's own) on their own membership, active, not suspended, on a plan that
 * lets them in with no booking, for the host's activity; held by a venue in the
 * arrangement and of another business (a business's own branches already
 * honour its memberships); and, online, on the account's proved number. A
 * members-only host lets them in as a visiting member (lib/entries.ts); a
 * private venue takes no part, as host or as home.
 *
 * **Away from home.** The host is at least {@link TRAVEL_MIN_KM} from every
 * branch of the home business that has its place set, and both the host and
 * the venue that sold the membership have theirs: the arrangement is for
 * somebody on a trip, not a second gym down the road.
 *
 * **How many.** A day with a travel visit at a host's business is one visit,
 * however many times, and at however many of its branches, they come in that
 * day; the admitting branch's number caps the days in its calendar month,
 * counted across all the business's branches. Counted under a lock on the
 * business and the number, so two admissions at once, at one branch or two,
 * never both take the last one.
 */

/** The nearest a host may be to the member's home business. */
export const TRAVEL_MIN_KM = 50;
/** The most visits a month a host may allow each visitor. */
export const TRAVEL_MAX_VISITS = 8;
/** What a venue joining is offered first. */
export const TRAVEL_DEFAULT_VISITS = 4;

export interface TravelSetting {
  /** Visits a month for each visitor; null: not in the arrangement. */
  perMonth: number | null;
  /** Whether the venue's place is set: none, and it cannot join. */
  located: boolean;
  /** A private venue takes no part: it cannot join, and a number it had counts for nothing while it is private. */
  private: boolean;
}

/** What lets this person in here on a travel visit today, and how many they have left. */
export interface TravelOption {
  membershipId: number;
  membershipCode: string;
  home: { id: number; name: string; area: string };
  perMonth: number;
  /** Days visited at the host's business (any branch) this month, today included if they came in already. */
  used: number;
  /** In already today on a travel visit: coming in again spends nothing. */
  visitedToday: boolean;
}

type Refusal = { ok: false; error: string; code: string };

export async function travelSetting(venueId: number): Promise<TravelSetting> {
  const row = (await getDb().prepare("SELECT travel_visits_per_month AS n, lat, lng, access FROM venues WHERE id = ?").get(venueId)) as
    | { n: number | null; lat: number | null; lng: number | null; access: string }
    | undefined;
  return { perMonth: row?.n ?? null, located: row?.lat != null && row?.lng != null, private: row?.access === "private" };
}

/** Join (a number of visits a month for each visitor), change it, or leave (null). Leaving takes effect at once. */
export async function setTravelVisits(venueId: number, raw: unknown): Promise<{ ok: true; setting: TravelSetting } | Refusal> {
  const perMonth = raw === null ? null : raw;
  if (perMonth !== null && (!Number.isInteger(perMonth) || (perMonth as number) < 1 || (perMonth as number) > TRAVEL_MAX_VISITS))
    return { ok: false, error: `Visits a month are 1 to ${TRAVEL_MAX_VISITS}.`, code: "TRAVEL_VISITS" };
  const now = await travelSetting(venueId);
  if (perMonth !== null && now.private)
    return { ok: false, error: "A private venue cannot take part in travel visits: it lets in only the people on its list.", code: "TRAVEL_PRIVATE" };
  if (perMonth !== null && !now.located)
    return { ok: false, error: "Set where the venue is on the map first: travel visits are only for members from far away.", code: "TRAVEL_NEEDS_PLACE" };
  await getDb().prepare("UPDATE venues SET travel_visits_per_month = ? WHERE id = ?").run(perMonth, venueId);
  return { ok: true, setting: { ...now, perMonth: perMonth as number | null } };
}

/** Kilometres between two points on the earth. */
export function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Days with a travel visit by this number at any branch of this venue's business: this month, and whether today is one. A reversed admission (lib/entry-reversals.ts) is no visit. */
async function visitsHere(venueId: number, phone: string, date: string, zone: string): Promise<{ used: number; visitedToday: boolean }> {
  const row = (await getDb()
    .prepare(
      `SELECT COUNT(DISTINCT (e.admitted_at AT TIME ZONE ?)::date)::int AS used,
              COALESCE(BOOL_OR((e.admitted_at AT TIME ZONE ?)::date = ?::date), FALSE) AS today
         FROM entries e
        WHERE e.venue_id IN (SELECT b.id FROM venues b JOIN venues h ON COALESCE(b.business_id, -b.id) = COALESCE(h.business_id, -h.id) WHERE h.id = ?)
          AND e.admitted_by = 'travel' AND e.takes_part_as = 'customer' AND phone_key(e.phone) = phone_key(?)
          AND e.out_reason IS DISTINCT FROM 'reversed'
          AND (e.admitted_at AT TIME ZONE ?)::date >= ?::date AND (e.admitted_at AT TIME ZONE ?)::date <= ?::date`
    )
    .get(zone, zone, date, venueId, phone, zone, `${date.slice(0, 7)}-01`, zone, date)) as { used: number; today: boolean };
  return { used: Number(row.used), visitedToday: row.today === true };
}

/** Hold the count of this number's visits at the host's business still until the transaction ends: one lock for all its branches. */
export async function lockTravelVisits(court: Pick<Court, "venueId">, phone: string): Promise<void> {
  const row = (await getDb().prepare("SELECT COALESCE(business_id, -id) AS business FROM venues WHERE id = ?").get(court.venueId)) as { business: number };
  await getDb().prepare("SELECT pg_advisory_xact_lock(hashtext(?))").get(`travel-visit:${row.business}:${phone.replace(/\D/g, "")}`);
}

/**
 * The membership that lets this person in at this resource on a travel visit
 * today, with the visits used: null where none does (whether or not any are
 * left: `used` against `perMonth` says that).
 */
export async function travelOption(
  court: Court,
  person: { participantId: number | null; phone: string; userId?: number | null },
  channel: "desk" | "self",
  date: string,
  zone: string
): Promise<TravelOption | null> {
  if (person.participantId !== null) return null;
  const db = getDb();
  const host = (await db.prepare("SELECT travel_visits_per_month AS n, lat, lng, business_id, access FROM venues WHERE id = ?").get(court.venueId)) as
    | { n: number | null; lat: number | null; lng: number | null; business_id: number | null; access: string }
    | undefined;
  if (!host || host.n === null || host.lat === null || host.lng === null || host.access === "private") return null;
  const rows = (await db
    .prepare(
      // Whether it admits, and for what, as the term was sold (ADR 0071), as at home (lib/entries.ts).
      `SELECT m.id, m.code, v.id AS home_id, v.name AS home_name, v.area AS home_area, v.lat, v.lng, COALESCE(v.business_id, -v.id) AS business,
              CASE WHEN m.benefits IS NULL THEN t.admits_entry_sport ELSE m.benefits->>'admitsEntrySport' END AS sport
         FROM memberships m JOIN membership_plans t ON t.id = m.tier_id JOIN venues v ON v.id = m.venue_id
        WHERE m.status = 'active' AND m.starts_on <= ? AND m.expires_on >= ? AND m.holder_kind = 'customer' AND phone_key(m.holder_phone) = phone_key(?)
          AND CASE WHEN m.benefits IS NULL THEN t.admits_entry ELSE COALESCE((m.benefits->>'admitsEntry')::boolean, FALSE) END
          AND NOT ${suspendedOn("m")}
          AND v.travel_visits_per_month IS NOT NULL AND v.access <> 'private' AND v.suspended_at IS NULL AND v.lat IS NOT NULL AND v.lng IS NOT NULL
          AND COALESCE(v.business_id, -v.id) <> COALESCE(?::int, ?::int)
        ORDER BY m.expires_on DESC, m.id`
    )
    .all(date, date, person.phone, date, date, host.business_id, -court.venueId)) as {
    id: number;
    code: string;
    home_id: number;
    home_name: string;
    home_area: string;
    lat: number;
    lng: number;
    business: number;
    sport: string | null;
  }[];
  const here = { lat: host.lat, lng: host.lng };
  let fits: (typeof rows)[number] | undefined;
  for (const r of rows) {
    if (r.sport !== null && !courtOffers(court, r.sport)) continue;
    // Away from every branch of the home business whose place is known.
    const branches = (await db
      .prepare("SELECT lat, lng FROM venues WHERE COALESCE(business_id, -id) = ? AND lat IS NOT NULL AND lng IS NOT NULL")
      .all(r.business)) as { lat: number; lng: number }[];
    if (branches.some((b) => kmBetween(b, here) < TRAVEL_MIN_KM)) continue;
    fits = r;
    break;
  }
  if (!fits) return null;
  // The customer's own: on their word at the desk; online, the account's proved number (as a membership at home).
  if (!(await memberNumberTrusted(person.phone, { userId: person.userId ?? null, by: channel === "desk" ? "staff" : "customer" }))) return null;
  const seen = await visitsHere(court.venueId, person.phone, date, zone);
  return {
    membershipId: fits.id,
    membershipCode: fits.code,
    home: { id: fits.home_id, name: fits.home_name, area: fits.home_area },
    perMonth: host.n,
    ...seen,
  };
}

/** Whether a travel option still lets somebody in today. */
export const travelLeft = (o: TravelOption): boolean => o.visitedToday || o.used < o.perMonth;

/** This month at a venue: travel visits it let in, and its own members' visits elsewhere (counts only, never who). */
export async function travelThisMonth(venueId: number, date: string, zone: string): Promise<{ hosted: number; away: number }> {
  const from = `${date.slice(0, 7)}-01`;
  const row = (await getDb()
    .prepare(
      `SELECT (SELECT COUNT(DISTINCT (phone_key(e.phone), (e.admitted_at AT TIME ZONE ?)::date))::int FROM entries e
                WHERE e.venue_id = ? AND e.admitted_by = 'travel' AND e.out_reason IS DISTINCT FROM 'reversed' AND (e.admitted_at AT TIME ZONE ?)::date BETWEEN ?::date AND ?::date) AS hosted,
              (SELECT COUNT(DISTINCT (phone_key(e.phone), e.venue_id, (e.admitted_at AT TIME ZONE ?)::date))::int FROM entries e
                WHERE e.home_venue_id = ? AND e.admitted_by = 'travel' AND e.out_reason IS DISTINCT FROM 'reversed' AND (e.admitted_at AT TIME ZONE ?)::date BETWEEN ?::date AND ?::date) AS away`
    )
    .get(zone, venueId, zone, from, date, zone, venueId, zone, from, date)) as { hosted: number; away: number };
  return { hosted: Number(row.hosted), away: Number(row.away) };
}
