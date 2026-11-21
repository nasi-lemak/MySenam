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
 * are nobody. The route counts every lookup against the staff account (`counterLookup`).
 */

/** At least this many digits before anything is looked up: a prefix any shorter is half the venue. */
export const LOOKUP_MIN_DIGITS = 6;
/** The most people one lookup offers. */
export const LOOKUP_MAX = 5;

export interface KnownCustomer {
  name: string;
  phone: string;
  email: string | null;
  /** The day of their latest booking here. */
  lastDate: string;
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
  const rows = (await getDb()
    .prepare(
      `SELECT * FROM (
         SELECT DISTINCT ON (b.phone_key) b.phone_key, b.name, b.phone, b.email, b.date
           FROM bookings b JOIN courts c ON c.id = b.court_id
          WHERE c.venue_id = ? AND NOT b.test AND b.phone_key <> ''
            AND (${prefixes.map(() => "b.phone_key LIKE ?").join(" OR ")})
          ORDER BY b.phone_key, b.date DESC, b.id DESC
       ) AS latest
       ORDER BY latest.date DESC LIMIT ${LOOKUP_MAX}`
    )
    .all(venueId, ...prefixes.map((p) => `${p}%`))) as { phone_key: string; name: string; phone: string; email: string | null; date: string }[];
  if (rows.length === 0) return [];
  const policy = await cancelPolicy(venueId);
  const notes = await notesFor(rows.map((r) => ({ venueId, phone: r.phone })));
  const out: KnownCustomer[] = [];
  for (const r of rows)
    out.push({
      name: r.name,
      phone: r.phone,
      email: r.email ?? null,
      lastDate: r.date,
      note: notes.get(`${venueId}:${phoneKey(r.phone)}`) ?? null,
      strikes: policy.strikeLimit === null ? null : { count: await strikesFor(venueId, r.phone, policy.strikeDays), limit: policy.strikeLimit },
      waiverSigned: await waiverSigned(venueId, r.phone),
    });
  return out;
}
