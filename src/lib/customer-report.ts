import { bookingCredited, bookingGross } from "./accounting";
import { getDb } from "./db";
import { roundMoney } from "./region";
import { addDays, todayISO } from "./time";
import { venueZoneOf } from "./zones";
import { retentionWindows, type CustomerRetention, type CustomerCohort } from "./customer-retention";

/**
 * Who the customers are, for a venue's owner: how many came, how many were
 * new, who the best customers are, which regulars have stopped coming, and how
 * often people do not turn up.
 *
 * A customer is a phone number, however it was typed (phone_key), as
 * everywhere else at the counter. Demo bookings and bookings whose names have
 * been removed under the retention policy are left out; so are classes'
 * enrolments, which are counted by the classes' own figures.
 */

export interface TopCustomer {
  name: string;
  phone: string;
  bookings: number;
  hours: number;
  spent: number;
  /** Their first booking here, ever. */
  since: string;
}

export interface LapsedCustomer {
  name: string;
  phone: string;
  /** Bookings in the half year before they stopped. */
  bookings: number;
  last: string;
}

export interface CustomerReport {
  from: string;
  to: string;
  customers: number;
  /** Booked here for the first time ever in the period. */
  newCustomers: number;
  returning: number;
  /** Customers with two or more confirmed bookings in the selected period, not a cohort retention rate. */
  repeatCustomers?: number;
  /** Completed-date comparison and mature first-booking cohorts, aggregate only. */
  retention?: CustomerRetention | null;
  /** Bookings per customer in the period. */
  perCustomer: number;
  /** Of bookings in the period that have been played (or not): marked no-show. */
  noShows: number;
  noShowRate: number;
  lateCancels: number;
  top: TopCustomer[];
  /** Regulars (4 or more bookings in the six months before) with none since `lapsedSince`, and none coming. */
  lapsed: LapsedCustomer[];
  lapsedSince: string;
}

/** How long without a booking before a regular counts as lapsed. */
export const LAPSED_DAYS = 45;
/** How many bookings in half a year make a regular. */
export const REGULAR_BOOKINGS = 4;

/** Bookings that name a customer: not demo, not a test from before going live, not anonymised, not a class enrolment. */
const COUNTED = "b.demo = 0 AND NOT b.test AND b.phone <> '' AND b.class_id IS NULL";

/**
 * What a customer actually paid on a booking (SQL, for the booking aliased `b`; ADR 0068): its own receipt as the sales journal draws it
 * (`bookingGross`) when it is paid, less the credit notes taken off it, and the deposit they paid online towards it (net of what places
 * taken off it took of it). Not what it was priced at: an unpaid booking, a booking a pass paid (the pass was the sale; entries are not
 * money) and a friend's share on their own receipt are not this customer's spending. A paid no-show counts: the money was paid and kept.
 */
const SPENT = `(CASE WHEN b.payment_status = 'paid' AND COALESCE(b.paid_via, '') <> 'pass'
                    THEN GREATEST(0, ${bookingGross("b")} - ${bookingCredited("b", "total")}) ELSE 0 END
                + GREATEST(0, b.deposit_paid - COALESCE((SELECT SUM(w.deposit_part) FROM place_withdrawals w WHERE w.booking_id = b.id), 0)))`;

/** Only aggregates leave this query. It uses the same venue, customer key and
 * booking exclusions as the rest of the customer report. No attendance inference.
 */
async function retentionReport(venueId: number, from: string, to: string, today: string): Promise<CustomerRetention | null> {
  const windows = retentionWindows(from, to, today);
  if (!windows) return null;
  const db = getDb();
  const at = "b.court_id IN (SELECT id FROM courts WHERE venue_id = ?)";
  const { current, previous, cohorts } = windows;
  const overlap = (await db.prepare(
    `WITH people AS (
       SELECT b.phone_key,
              COUNT(*) FILTER (WHERE b.date BETWEEN ? AND ?) > 0 AS prior,
              COUNT(*) FILTER (WHERE b.date BETWEEN ? AND ?) > 0 AS current_period
         FROM bookings b
        WHERE ${at} AND ${COUNTED} AND b.status = 'confirmed' AND b.date BETWEEN ? AND ?
        GROUP BY b.phone_key
     )
     SELECT COUNT(*) FILTER (WHERE prior)::int AS previous_customers,
            COUNT(*) FILTER (WHERE current_period)::int AS current_customers,
            COUNT(*) FILTER (WHERE prior AND current_period)::int AS retained
       FROM people`
  ).get(previous.from, previous.to, current.from, current.to, venueId, previous.from, current.to)) as { previous_customers: number; current_customers: number; retained: number };

  // Six mature acquisition months. Only phones with a booking in the bounded
  // acquisition window need their first known date checked against history.
  const first = cohorts[0].from;
  const last = cohorts[cohorts.length - 1].to;
  const followupEnd = cohorts[cohorts.length - 1].followupTo;
  const values = cohorts.map(() => "(CAST(? AS text), CAST(? AS text), CAST(? AS text), CAST(? AS text))").join(", ");
  const rows = (await db.prepare(
    `WITH windows(acquired_from, acquired_to, followup_from, followup_to) AS (VALUES ${values}),
       activity AS (
         SELECT DISTINCT b.phone_key, b.date FROM bookings b
          WHERE ${at} AND ${COUNTED} AND b.status = 'confirmed' AND b.date BETWEEN ? AND ?
       ), candidates AS (
         SELECT DISTINCT phone_key FROM activity WHERE date BETWEEN ? AND ?
       ), firsts AS (
         SELECT b.phone_key, MIN(b.date) AS first_date FROM bookings b
          WHERE ${at} AND ${COUNTED} AND b.status = 'confirmed' AND b.date <= ?
            AND b.phone_key IN (SELECT phone_key FROM candidates)
          GROUP BY b.phone_key
       )
       SELECT w.acquired_from AS month_start, COUNT(f.phone_key)::int AS acquired,
              COUNT(f.phone_key) FILTER (WHERE EXISTS (
                SELECT 1 FROM activity a WHERE a.phone_key = f.phone_key
                  AND a.date BETWEEN w.followup_from AND w.followup_to
              ))::int AS returned
         FROM windows w LEFT JOIN firsts f ON f.first_date BETWEEN w.acquired_from AND w.acquired_to
        GROUP BY w.acquired_from ORDER BY w.acquired_from`
  ).all(...cohorts.flatMap((w) => [w.from, w.to, w.followupFrom, w.followupTo]), venueId, first, followupEnd, first, last, venueId, last)) as { month_start: string; acquired: number; returned: number }[];
  const byMonth = new Map(rows.map((r) => [r.month_start, r]));
  const result: CustomerCohort[] = cohorts.map((w) => ({
    ...w,
    acquired: byMonth.get(w.from)?.acquired ?? 0,
    returned: byMonth.get(w.from)?.returned ?? 0,
  }));
  return { current, previous, previousCustomers: overlap.previous_customers, currentCustomers: overlap.current_customers, retained: overlap.retained, cohorts: result };
}

export async function customerReport(venueId: number, from: string, to: string): Promise<CustomerReport> {
  const db = getDb();
  const at = "b.court_id IN (SELECT id FROM courts WHERE venue_id = ?)";

  const people = (await db
    .prepare(
      `WITH period AS (
         SELECT b.phone_key, COUNT(*)::int AS n FROM bookings b
          WHERE ${at} AND ${COUNTED} AND b.status = 'confirmed' AND b.date BETWEEN ? AND ?
          GROUP BY b.phone_key
       ), firsts AS (
         SELECT b.phone_key, MIN(b.date) AS first FROM bookings b
          WHERE ${at} AND ${COUNTED} AND b.status = 'confirmed' AND b.phone_key IN (SELECT phone_key FROM period)
          GROUP BY b.phone_key
       )
       SELECT COUNT(*)::int AS customers, COALESCE(SUM(p.n), 0)::int AS bookings,
              COUNT(*) FILTER (WHERE f.first >= ?)::int AS new_customers,
              COUNT(*) FILTER (WHERE p.n >= 2)::int AS repeat_customers
         FROM period p JOIN firsts f ON f.phone_key = p.phone_key`
    )
    .get(venueId, from, to, venueId, from)) as { customers: number; bookings: number; new_customers: number; repeat_customers: number };

  const venue = (await db.prepare("SELECT time_zone, lat, lng FROM venues WHERE id = ?").get(venueId)) as { time_zone: string | null; lat: number | null; lng: number | null } | undefined;
  const today = todayISO(venueZoneOf(venue ?? {}));
  const retention = await retentionReport(venueId, from, to, today);
  const shows = (await db
    .prepare(
      // Played: confirmed and before today, or marked no-show already (today's), so a no-show is always one of those played.
      `SELECT COUNT(*) FILTER (WHERE b.status = 'confirmed' AND (b.date < ? OR b.no_show = 1))::int AS played,
              COUNT(*) FILTER (WHERE b.status = 'confirmed' AND b.no_show = 1)::int AS no_shows,
              COUNT(*) FILTER (WHERE b.late_cancelled = 1)::int AS late
         FROM bookings b WHERE ${at} AND ${COUNTED} AND b.date BETWEEN ? AND ?`
    )
    .get(today, venueId, from, to)) as { played: number; no_shows: number; late: number };

  const top = (await db
    .prepare(
      `SELECT b.phone_key, (array_agg(b.name ORDER BY b.date DESC, b.id DESC))[1] AS name,
              (array_agg(b.phone ORDER BY b.date DESC, b.id DESC))[1] AS phone,
              COUNT(*)::int AS bookings, (SUM(b.end_min - b.start_min) / 60.0)::float AS hours, SUM(${SPENT})::float AS spent,
              (SELECT MIN(x.date) FROM bookings x WHERE x.phone_key = b.phone_key AND x.court_id IN (SELECT id FROM courts WHERE venue_id = ?)
                 AND x.status = 'confirmed' AND x.demo = 0 AND NOT x.test) AS since
         FROM bookings b
        WHERE ${at} AND ${COUNTED} AND b.status = 'confirmed' AND b.date BETWEEN ? AND ?
        GROUP BY b.phone_key ORDER BY spent DESC, bookings DESC LIMIT 10`
    )
    .all(venueId, venueId, from, to)) as { name: string; phone: string; bookings: number; hours: number; spent: number; since: string }[];

  const lapsedSince = addDays(to < today ? to : today, -LAPSED_DAYS);
  const lapsed = (await db
    .prepare(
      `SELECT (array_agg(b.name ORDER BY b.date DESC, b.id DESC))[1] AS name,
              (array_agg(b.phone ORDER BY b.date DESC, b.id DESC))[1] AS phone,
              COUNT(*) FILTER (WHERE b.date >= ?)::int AS bookings, MAX(b.date) AS last
         FROM bookings b
        WHERE ${at} AND ${COUNTED} AND b.status = 'confirmed'
        GROUP BY b.phone_key
       HAVING MAX(b.date) < ? AND COUNT(*) FILTER (WHERE b.date >= ?) >= ?
        ORDER BY bookings DESC, last DESC LIMIT 20`
    )
    .all(addDays(lapsedSince, -182), venueId, lapsedSince, addDays(lapsedSince, -182), REGULAR_BOOKINGS)) as LapsedCustomer[];

  return {
    from,
    to,
    customers: people.customers,
    newCustomers: people.new_customers,
    returning: people.customers - people.new_customers,
    repeatCustomers: people.repeat_customers,
    retention,
    perCustomer: people.customers === 0 ? 0 : Math.round((people.bookings / people.customers) * 10) / 10,
    noShows: shows.no_shows,
    noShowRate: shows.played === 0 ? 0 : Math.round((shows.no_shows / shows.played) * 1000) / 10,
    lateCancels: shows.late,
    top: top.map((r) => ({ name: r.name, phone: r.phone, bookings: r.bookings, hours: Number(r.hours), spent: roundMoney(Number(r.spent)), since: r.since })),
    lapsed: lapsed.map((r) => ({ name: r.name, phone: r.phone, bookings: Number(r.bookings), last: r.last })),
    lapsedSince,
  };
}
