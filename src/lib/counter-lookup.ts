import { getDb } from "./db";
import { cancelPolicy, strikesFor } from "./cancel-policy";
import { notesFor } from "./customer-notes";
import { waiverSigned } from "./waivers";
import { phoneKey } from "./phone";

/**
 * The counter's lookup by number (docs/features/venue-operations.md#a-walk-in-at-the-counter):
 * as staff type a customer's number on the counter form, the people **this venue** already
 * knows on a number starting with what is typed, to fill the form in with one tap. Known means
 * a booking at this venue under that number (the venue's own record, never the marketplace's
 * customer table, ADR 0057); what is shown is what the day list shows staff already: the name,
 * number and email on their latest booking here, the venue's note on the number, its strikes
 * here and whether it has agreed to the venue's waiver. Test bookings and erased ones (no number)
 * are nobody. A customer the venue brought across from its old records (lib/customer-import.ts,
 * `venue_customers`) is known too, with the name and email brought across, until they book here.
 * The route counts every lookup against the staff account (`counterLookup`).
 */

/** At least this many digits before anything is looked up: a prefix any shorter is half the venue. */
export const LOOKUP_MIN_DIGITS = 6;
/** The most people one lookup offers. */
export const LOOKUP_MAX = 5;

export interface KnownCustomer {
  name: string;
  phone: string;
  email: string | null;
  /** The day of their latest booking here; null for a customer brought across who has not booked here yet. */
  lastDate: string | null;
  /** Brought across from the venue's old records, and not booked here since (lib/customer-import.ts). */
  broughtAcross: boolean;
  /** The venue's note on the number (lib/customer-notes.ts). */
  note: string | null;
  /** Strikes here in the venue's window, and its limit; null where it counts none. */
  strikes: { count: number; limit: number } | null;
  /** Agreed to the venue's waiver as it stands (true where it asks for none). */
  waiverSigned: boolean;
}

/** The ways a number being typed may begin as stored (`phone_key`: national form), digits only. */
export function typedPrefixes(typed: string): string[] {
  const raw = typed.replace(/\D/g, "");
  const d = raw.startsWith("00") ? raw.slice(2) : raw;
  if (d.length < LOOKUP_MIN_DIGITS) return [];
  // +60 12… is kept as 012…; a number typed without its trunk 0 (12 345…) is tried with it too.
  const national = d.startsWith("60") ? `0${d.slice(2)}` : d;
  const out = new Set([national, phoneKey(d)]);
  if (!national.startsWith("0")) out.add(`0${national}`);
  return [...out].filter((p) => p.length >= LOOKUP_MIN_DIGITS - 1);
}

/** The venue's own customers on a number starting with `typed`, latest booked first. */
export async function knownCustomers(venueId: number, typed: string): Promise<KnownCustomer[]> {
  const prefixes = typedPrefixes(typed);
  if (prefixes.length === 0) return [];
  const match = (column: string) => prefixes.map(() => `${column} LIKE ?`).join(" OR ");
  const likes = prefixes.map((p) => `${p}%`);
  const rows = (await getDb()
    .prepare(
      `SELECT * FROM (
         SELECT DISTINCT ON (k.phone_key) k.phone_key, k.name, k.phone, k.email, k.date FROM (
           SELECT b.phone_key, b.name, b.phone, b.email, b.date, b.id AS ord
             FROM bookings b JOIN courts c ON c.id = b.court_id
            WHERE c.venue_id = ? AND NOT b.test AND b.phone_key <> '' AND (${match("b.phone_key")})
           UNION ALL
           SELECT vc.phone_key, vc.name, vc.phone, vc.email, NULL AS date, 0 AS ord
             FROM venue_customers vc
            WHERE vc.venue_id = ? AND vc.phone_key <> '' AND (${match("vc.phone_key")})
         ) AS k
         ORDER BY k.phone_key, k.date DESC NULLS LAST, k.ord DESC
       ) AS latest
       ORDER BY latest.date DESC NULLS LAST, latest.name LIMIT ${LOOKUP_MAX}`
    )
    .all(venueId, ...likes, venueId, ...likes)) as { phone_key: string; name: string; phone: string; email: string | null; date: string | null }[];
  if (rows.length === 0) return [];
  const policy = await cancelPolicy(venueId);
  const notes = await notesFor(rows.map((r) => ({ venueId, phone: r.phone })));
  const out: KnownCustomer[] = [];
  for (const r of rows)
    out.push({
      name: r.name,
      phone: r.phone,
      email: r.email ?? null,
      lastDate: r.date ?? null,
      broughtAcross: r.date === null,
      note: notes.get(`${venueId}:${phoneKey(r.phone)}`) ?? null,
      strikes: policy.strikeLimit === null ? null : { count: await strikesFor(venueId, r.phone, policy.strikeDays), limit: policy.strikeLimit },
      waiverSigned: await waiverSigned(venueId, r.phone),
    });
  return out;
}
