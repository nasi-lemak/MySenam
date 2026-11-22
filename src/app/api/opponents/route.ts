import { NextRequest, NextResponse } from "next/server";
import { isActivity } from "@/lib/activities";
import { jsonObject, refusal } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { findOpponents, listForOpponent, mayFind } from "@/lib/opponents";
import { phoneRefusal } from "@/lib/phone-check";
import { rateLimit } from "@/lib/rate-limit";
import { storefrontForRequest } from "@/lib/storefront";
import { isValidDateString } from "@/lib/time";

export const dynamic = "force-dynamic";

/**
 * Bookings looking for an opposing team (lib/opponents.ts; docs/features/matchmaking.md#finding-an-opponent):
 * `?sport=&area=&date=`, soonest first. Signed in (401) and a declared adult (403 `OPP_ADULT`) only; never your own,
 * never across a block. Each says where your own request to play it stands.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  if (!(await mayFind(user.id)))
    return NextResponse.json({ error: "Finding an opponent is for players who have said they are 18 or over, in their playing profile.", code: "OPP_ADULT" }, { status: 403 });
  const params = req.nextUrl.searchParams;
  const sport = params.get("sport");
  if (sport && !(await isActivity(sport))) return NextResponse.json({ error: "Unknown sport." }, { status: 400 });
  const date = params.get("date");
  if (date && !isValidDateString(date)) return NextResponse.json({ error: "Invalid date." }, { status: 400 });
  const listings = await findOpponents(user.id, {
    sport: sport || undefined,
    area: params.get("area")?.trim() || undefined,
    date: date || undefined,
    venueIds: (await storefrontForRequest(req))?.venueIds,
  });
  return NextResponse.json({ listings });
}

/** `{ bookingCode, teamName, level?, note?, money: "half" | "free" }` — the booker marks their booking as looking for an opponent. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  {
    const noPhone = await phoneRefusal(user.id);
    if (noPhone) return refusal(noPhone, 403);
  }
  const limited = await rateLimit(req, "social");
  if (limited) return limited;
  let body: Record<string, unknown>;
  try {
    body = (await jsonObject(req)) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const made = await listForOpponent(user.id, { bookingCode: body.bookingCode, teamName: body.teamName, level: body.level, note: body.note, money: body.money });
  if (!made.ok) return NextResponse.json({ error: made.error, code: made.code }, { status: made.status });
  return NextResponse.json({ listing: made.listing }, { status: 201 });
}
