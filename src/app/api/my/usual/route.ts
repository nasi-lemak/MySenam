import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { storefrontForRequest } from "@/lib/storefront";
import { accountAgenda } from "@/lib/agenda-reads";
import { listUserBookings } from "@/lib/store";
import { addDays, todayISO } from "@/lib/time";
import { isMarketplace } from "@/lib/mode";
import { routineGame } from "@/lib/routine-games";
import { playerPreferences } from "@/lib/player-preferences-read";
import { applyRoutinePreferences, defaultPreferences, wantsActivity } from "@/lib/player-preferences";
import { favouriteIds } from "@/lib/favourites";
import { readStarterOpportunities } from "@/lib/starter-opportunities-read";
import type { StarterResult } from "@/lib/starter-opportunities";
import { accessRefusal } from "@/lib/access";
import { isBlocked } from "@/lib/limits";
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
  const marketplace = isMarketplace() && !venueIds;
  const prefs = marketplace ? await playerPreferences(user.id).catch(() => ({ ...defaultPreferences(), enabled: false })) : defaultPreferences();
  if (!prefs.enabled) return NextResponse.json({ usual: [] }, { headers });
  const starterRequested = marketplace && req.nextUrl.searchParams.get("opportunities") === "1" && (wantsActivity(prefs, "court") || wantsActivity(prefs, "social") || wantsActivity(prefs, "learning"));
  if (!wantsActivity(prefs, "court") && !wantsActivity(prefs, "social") && !wantsActivity(prefs, "learning")) return NextResponse.json({ usual: [] }, { headers });
  const favourites = prefs.favouriteOnly || starterRequested ? await favouriteIds(user.id) : [];
  const places = applyRoutinePreferences(await usualFor(user.id, { venueIds, limit: marketplace ? 100 : 3 }), prefs, favourites).slice(0, 3);
  if (places.length === 0 && !starterRequested) return NextResponse.json({ usual: [] }, { headers });
  if (places.length === 0 && !prefs.sports.length && !favourites.length) {
    const starter: StarterResult = { status: prefs.favouriteOnly ? "none" : "setup", rows: [], sports: [] };
    return NextResponse.json({ usual: [], starter }, { headers });
  }
  // Account agenda includes family, games and scheduled competitions. Fail closed if it cannot be read.
  const busy = await listUserBookings(user.id, { confirmedSince: addDays(todayISO(), -1) })
    .then(bookings => accountAgenda(user.id, bookings)).catch(() => null);
  const usual = [];
  for (const u of places) {
    if (await isBlocked(u.venueId, user.phone) || await accessRefusal(u.venueId, user.id)) continue;
    const showCourts = wantsActivity(prefs, "court");
    const showLearning = wantsActivity(prefs, "learning");
    const options = busy && showCourts ? await usualOptions(u, 3, busy, prefs.maxCourtPrice) : [];
    const game = busy && marketplace && wantsActivity(prefs, "social") ? await routineGame(user, u, busy, prefs.minutes).catch(() => null) : null;
    if (!showCourts && !(showLearning && u.times >= 2) && !game) continue;
    const preferred = prefs.startMin !== null || prefs.minutes !== null || prefs.weekdays.length > 0;
    usual.push({ ...u, options, showCourts, showLearning, preferred, ...(game ? { game } : {}) });
  }
  const hasConcreteRoutine = usual.some(u => u.options.length > 0 || "game" in u);
  const starter = starterRequested && !hasConcreteRoutine ? await readStarterOpportunities(user, prefs, favourites, busy)
    .catch((): StarterResult => ({ status: "unavailable", rows: [], sports: prefs.sports.slice(0, 2) })) : undefined;
  return NextResponse.json({ usual, ...(starter ? { starter } : {}) }, { headers });
}
