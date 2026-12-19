import { isActivity } from "@/lib/activities";
import { NextRequest, NextResponse } from "next/server";
import { isWho, type Who } from "@/lib/who";
import { phoneRefusal } from "@/lib/phone-check";
import { jsonObject, refusal } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { findGames, gameDays, gameVenues, invitePrevious, LEVELS, openGame, type Level } from "@/lib/games";
import type { Intensity } from "@/lib/player-profiles";
import { rateLimit } from "@/lib/rate-limit";
import { tickOutbox } from "@/lib/notify";
import { readNear } from "@/lib/store";
import { storefrontForRequest } from "@/lib/storefront";
import { isValidDateString } from "@/lib/time";
import { readNarrowing } from "@/components/games/game-filters";
import { type Sport } from "@/lib/types";

export const dynamic = "force-dynamic";

const NARROWING_REFUSED = { venue: "Unknown venue.", price: "The most to pay is an amount.", places: "Places free is a number from 1 to 50." } as const;

/**
 * Open games with room, soonest first: `?sport=&date=&area=&level=&who=women`, or
 * `?near=lat,lng&km=` for nearest; `venue=` one venue, `price=` the most joining
 * may cost each player (0: free only; a court paid in full takes no shares, so
 * its games are free), `places=` at least this many places free (not counting
 * requests, places held or anybody waiting). Each is applied in the one query
 * that finds the games, before any limit. Signed in, each says where you stand
 * in it. `days`: how many games each day has for the same choices on any day,
 * for the date strip (ADR 0083), or null when there are too many to count
 * exactly; `venues`: the venues with games for the other choices, by name, for
 * the choice of venue.
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const sport = params.get("sport");
  if (sport && !(await isActivity(sport))) return NextResponse.json({ error: "Unknown sport." }, { status: 400 });
  const date = params.get("date");
  if (date && !isValidDateString(date)) return NextResponse.json({ error: "Invalid date." }, { status: 400 });
  const level = params.get("level");
  if (level && !LEVELS.includes(level as Level)) return NextResponse.json({ error: "Unknown level." }, { status: 400 });
  const who = params.get("who");
  if (who && !isWho(who)) return NextResponse.json({ error: "Anyone, women or men." }, { status: 400 });
  // The same reading as the page's address (components/games/game-filters.ts): one not understood is refused here.
  const narrower = readNarrowing(params);
  if (narrower.bad) return NextResponse.json({ error: NARROWING_REFUSED[narrower.bad] }, { status: 400 });
  const user = await getSessionUser(req);
  const choices = {
    who: who && who !== "anyone" ? (who as Who) : undefined,
    sport: (sport as Sport) || undefined,
    area: params.get("area") || undefined,
    near: readNear(params.get("near"), params.get("km")) ?? undefined,
    level: (level as Level) || undefined,
    venueIds: (await storefrontForRequest(req))?.venueIds,
    maxPrice: narrower.price ?? undefined,
    minPlaces: narrower.places ?? undefined,
  };
  const venueId = narrower.venue ?? undefined;
  const [games, days, venues] = await Promise.all([
    findGames({ ...choices, venueId, date: date || undefined, forUser: user?.id }),
    gameDays({ ...choices, venueId }),
    gameVenues({ ...choices, date: date || undefined }),
  ]);
  return NextResponse.json({ games, days, venues, signedIn: user !== null });
}

/**
 * `{ bookingCode, spots, level, share, autoAccept, note?, who?, visibility?, waitlist?, intensity?, adultsOnly?, groupId?, title?,
 * format?, equipment?, inviteFrom? }` — open one of your bookings to other players; with `groupId`, a group you are in gets its
 * roll call (lib/roll-call.ts); with `inviteFrom`, an old game of yours organised again, whose players the host asked to
 * invite (lib/games.ts `invitePrevious`): answered with `invited`, how many were.
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  {
    const noPhone = await phoneRefusal(user.id);
    if (noPhone) return refusal(noPhone, 403);
  }
  const limited = await rateLimit(req, "booking", "game-open");
  if (limited) return limited;
  let body: Record<string, unknown>;
  try {
    body = (await jsonObject(req)) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (typeof body.bookingCode !== "string") return NextResponse.json({ error: "Which booking?" }, { status: 400 });
  const result = await openGame(user.id, {
    bookingCode: body.bookingCode,
    spots: Number(body.spots),
    level: typeof body.level === "string" && body.level ? (body.level as Level) : null,
    share: Number(body.share),
    autoAccept: body.autoAccept === true,
    note: typeof body.note === "string" ? body.note : undefined,
    who: typeof body.who === "string" ? (body.who as Who) : undefined,
    visibility: body.visibility === "private" ? "private" : body.visibility === undefined || body.visibility === "public" ? "public" : (body.visibility as never),
    waitlist: body.waitlist === true,
    intensity: typeof body.intensity === "string" ? (body.intensity as Intensity) : undefined,
    adultsOnly: body.adultsOnly === true,
    rollCallGroupId: body.groupId === undefined || body.groupId === null ? null : (body.groupId as number),
    title: typeof body.title === "string" ? body.title : null,
    format: typeof body.format === "string" ? body.format : null,
    equipment: Array.isArray(body.equipment) ? (body.equipment as string[]) : undefined,
  });
  if (!result.ok) return NextResponse.json({ error: result.error, code: result.code, vars: result.vars }, { status: result.status ?? 400 });
  // Only once the game is open, and only where the host ticked it: the old game's players, each by the invitation rules.
  if (Number.isInteger(body.inviteFrom)) {
    const sent = await invitePrevious(user.id, body.inviteFrom as number, result.game.id);
    if (sent.ok) {
      await tickOutbox();
      return NextResponse.json({ game: result.game, invited: sent.invited }, { status: 201 });
    }
  }
  return NextResponse.json({ game: result.game }, { status: 201 });
}
