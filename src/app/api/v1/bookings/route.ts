import { NextRequest, NextResponse } from "next/server";
import { apiCaller, seesPersonalData } from "@/lib/api-keys";
import { bookThroughKey } from "@/lib/key-bookings";
import { bookingsPage, MAX_PAGE, MAX_RANGE_DAYS, readCursor, spanDays } from "@/lib/public-api";
import { getCourt } from "@/lib/store";
import { isValidDateString } from "@/lib/time";

export const dynamic = "force-dynamic";

/**
 * `?from=&to=` (at most 31 days) → the venue's bookings, cancelled ones included, a page at a time: `limit` (1 to 1000, 1000 when not
 * given, as before paging), `after` (the `next` of the page before), and only one court's (`courtId`) or one status's (`status`:
 * `confirmed` or `cancelled`). `next` is null on the last page (lib/public-api.ts `bookingsPage`). An occupancy key (a lights
 * controller's) is given each booking with nothing personal in it: court, times and states, `ref` for its code (migration 0380).
 */
export async function GET(req: NextRequest) {
  // A gateway's occupancy key reads its own courts' only (ADR 0106).
  const caller = await apiCaller(req, "occupancy", { courtScoped: true });
  if (caller instanceof NextResponse) return caller;
  const q = req.nextUrl.searchParams;
  const from = q.get("from") ?? "";
  const to = q.get("to") ?? from;
  if (!isValidDateString(from) || !isValidDateString(to) || to < from)
    return NextResponse.json({ error: "from and to (YYYY-MM-DD) are required, to not before from." }, { status: 400 });
  if (spanDays(from, to) > MAX_RANGE_DAYS) return NextResponse.json({ error: `At most ${MAX_RANGE_DAYS} days at a time.` }, { status: 400 });
  const limitRaw = q.get("limit");
  const limit = limitRaw === null ? MAX_PAGE : Number(limitRaw);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE) return NextResponse.json({ error: `limit is a whole number from 1 to ${MAX_PAGE}.` }, { status: 400 });
  const after = q.get("after");
  if (after !== null && !readCursor(after)) return NextResponse.json({ error: "after must be the next value of an earlier page." }, { status: 400 });
  const status = q.get("status");
  if (status !== null && status !== "confirmed" && status !== "cancelled")
    return NextResponse.json({ error: "status is confirmed or cancelled." }, { status: 400 });
  const courtRaw = q.get("courtId");
  const courtId = courtRaw === null ? null : Number(courtRaw);
  if (courtId !== null) {
    const court = Number.isInteger(courtId) && courtId > 0 ? await getCourt(courtId) : null;
    if (!court || court.venueId !== caller.venueId || (caller.courtIds && !caller.courtIds.includes(courtId)))
      return NextResponse.json({ error: "That court is not at this key's venue." }, { status: 404 });
  }
  return NextResponse.json(
    await bookingsPage(caller.venueId, { from, to, limit, after, courtId, courtIds: caller.courtIds ?? null, status, personal: seesPersonalData(caller.scope) })
  );
}

/**
 * `{ courtId, date, start, end, name, phone, email?, players?, participantIds?,
 * customerTakesPart?, concessionId?, placeConcessions?, promoCode?, guestOf? }` → a
 * booking, as the venue's own system makes it (write keys). `start` and `end` are minutes of
 * the business day or HH:MM (`minutes` may stand for `end`; `hours`, a list
 * of grid times, is the older form). `players` is how many places it takes
 * on a resource with places, or how many play on a court priced per player,
 * up to the most the venue lets one booking take. The court's booking policy applies as
 * to any customer. The customer is sent the usual confirmation. Unpaid; the
 * venue settles it as any other.
 *
 * `participantIds` books for people other than (or, with `customerTakesPart`,
 * as well as) the customer, each taking a place and checked on their own
 * sign-offs (lib/participant-bookings.ts; docs/integrations/external-api.md).
 * Only participants this venue already knows, whose guardian is on `phone`
 * (the booking is made with, and told to, that guardian), and whose
 * guardian's agreement to the venue's waiver is on record: a key creates no
 * participant, reaches no other venue's, and attaches nobody else's
 * eligibility.
 *
 * Asked of the number as the counter asks it (lib/limits.ts `mayBookOn`): a
 * refused number, the venue open, the house rules, the unpaid-bookings limit
 * and no-show strikes. Discounts as the booking form and the counter put them
 * on (lib/booking-discounts.ts): a concession on the venue's word, each
 * person's own, and a promo code, by the one rule and order
 * (lib/discounts.ts), best-effort with the reason (`concessionError`,
 * `promoError`, `promoErrorCode`) and what the code took off (`discount`).
 *
 * `guestOf` (the host's number) books the person as a member's or resident's
 * guest rather than an ordinary customer, as the counter does
 * (lib/guest-invites.ts): the host on the venue's list for the date, the
 * guest put on it as theirs against the host's guest allowance, which a key
 * never goes past.
 */
export async function POST(req: NextRequest) {
  const caller = await apiCaller(req, "write");
  if (caller instanceof NextResponse) return caller;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  // The same code the MCP server's create_booking runs (lib/key-bookings.ts).
  return bookThroughKey(caller, body, { log: true });
}
