import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { storefrontForRequest } from "@/lib/storefront";
import { accountAgenda } from "@/lib/agenda-reads";
import { listUserBookings } from "@/lib/store";
import { addDays, todayISO } from "@/lib/time";
import { isMarketplace } from "@/lib/mode";
import { routineGame } from "@/lib/routine-games";
import { usualFor, usualOptions } from "@/lib/usual";

export const dynamic = "force-dynamic";

/**
 * The signed-in account's usual places (lib/usual.ts), each with the next
 * free times near its usual one: `{ usual: [{ ...Usual, options }] }`. On a
 * storefront, only its venues. Private to the account, never cached.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401, headers });
  const venueIds = (await storefrontForRequest(req))?.venueIds;
  const places = await usualFor(user.id, { venueIds });
  if (places.length === 0) return NextResponse.json({ usual: [] }, { headers });
  // Account agenda includes family, games and scheduled competitions. Fail closed if it cannot be read.
  const busy = await listUserBookings(user.id, { confirmedSince: addDays(todayISO(), -1) })
    .then(bookings => accountAgenda(user.id, bookings)).catch(() => null);
  const usual = [];
  for (const u of places) {
    const options = busy ? await usualOptions(u, 3, busy) : [];
    const game = busy && isMarketplace() && !venueIds ? await routineGame(user, u, busy).catch(() => null) : null;
    usual.push({ ...u, options, ...(game ? { game } : {}) });
  }
  return NextResponse.json({ usual }, { headers });
}
