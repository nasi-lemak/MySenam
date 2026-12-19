import { NextRequest, NextResponse } from "next/server";
import { phoneRefusal } from "@/lib/phone-check";
import { refusal } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { jsonBody } from "@/lib/league-access";
import { join, joinAs, leagueById, leagueDetail, leave, managedLeague, myLeague } from "@/lib/leagues";
import { guardianEntrant, isEntrantRefusal } from "@/lib/competition-entrants";
import { listManaged } from "@/lib/managed-people";
import { mayShowVenue } from "@/lib/listing";
import { startLeaguePayment } from "@/lib/payments";
import { rateLimit } from "@/lib/rate-limit";
import { endPlacePartner, invitePlacePartner, partneredPlaces, withdrawPlaceInvitation } from "@/lib/place-partners";

export const dynamic = "force-dynamic";

async function visible(req: NextRequest, id: number) {
  const league = await leagueById(id);
  if (!league) return null;
  return (await mayShowVenue(league.venueId, req)).show ? league : null;
}

/**
 * The boxes, the tables and the results, `?season=` for an earlier one; and, signed in, your place and box-mates,
 * the places you hold for people you act for (`managed`), and those people (`people`, to enter one). A pair's place
 * carries its partner invitation (`partner`: one out, or accepted; who, only on a child's place); `partnered` are
 * the places you are the partner on with your own account (lib/place-partners.ts), named by the boxes' public names.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const league = await visible(req, Number((await params).id));
  if (!league) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const raw = req.nextUrl.searchParams.get("season");
  const user = await getSessionUser(req);
  const detail = await leagueDetail(league.id, { season: raw ? Number(raw) : undefined });
  return NextResponse.json({
    // Nobody's paid status in the public answer: a place's own holder has theirs in `mine` and `managed`.
    league: detail && { ...detail, places: detail.places.map(({ paid: _paid, ...p }) => p) },
    mine: user ? await myLeague(user.id, league.id) : null,
    managed: user ? await managedLeague(user.id, league.id) : [],
    people: user ? (await listManaged(user.id)).map((p) => ({ id: p.id, name: p.displayName })) : [],
    partnered: user ? (await partneredPlaces(user.id, "league", league.id)).map((p) => ({ playerId: p.playerId })) : [],
    signedIn: user !== null,
  });
}

/**
 * `{ action: "join", partnerName?, partnerGender? }` (a partner's declared gender in a women's or men's league of
 * pairs); with `participantId`, somebody the account acts for joins (their declared `gender` in a women's or men's
 * league). `{ action: "leave", playerId? }`, or `{ action: "pay", playerId? }` this season's fee: the account's own
 * place, or one it holds for somebody it acts for. A pair's partner with an account of their own (lib/place-partners.ts):
 * `{ action: "invite_partner", playerId?, email }` and `{ action: "withdraw_partner_invitation", playerId? }` for a place
 * the account holds (the same answer whoever holds the address), and `{ action: "end_partner", playerId }` by either side.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in to join." }, { status: 401 });
  const league = await visible(req, Number((await params).id));
  if (!league) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const body = await jsonBody(req);
  if (body instanceof NextResponse) return body;
  if (body.action === "pay") {
    const limited = await rateLimit(req, "payment");
    if (limited) return limited;
    const paying = await startLeaguePayment(user, league.id, Number.isInteger(body.playerId) ? (body.playerId as number) : undefined);
    if (!paying.ok) return NextResponse.json({ error: paying.error }, { status: paying.status });
    return NextResponse.json({ url: paying.url });
  }
  if (body.action === "join") {
    const limited = await rateLimit(req, "booking", "league-join");
    if (limited) return limited;
    // Box-mates are given this number to arrange matches: it had better be theirs.
    const noPhone = await phoneRefusal(user.id);
    if (noPhone) return refusal(noPhone, 403);
    const forSomebody = body.participantId !== undefined && body.participantId !== null;
    const entrant = forSomebody ? await guardianEntrant(user, body.participantId) : null;
    if (isEntrantRefusal(entrant)) return NextResponse.json({ error: entrant.error, code: entrant.code }, { status: entrant.status ?? 403 });
    const input = {
      partnerName: typeof body.partnerName === "string" ? body.partnerName : undefined,
      partnerGender: typeof body.partnerGender === "string" ? body.partnerGender : undefined,
      gender: typeof body.gender === "string" ? body.gender : undefined,
    };
    const result = entrant ? await joinAs(entrant, league.id, input) : await join(user, league.id, input);
    if (!result.ok)
      return NextResponse.json({ error: result.error, code: result.code, ...(result.vars ? { vars: result.vars } : {}) }, { status: result.code ? 403 : 409 });
    return NextResponse.json({ mine: await myLeague(user.id, league.id), managed: await managedLeague(user.id, league.id) }, { status: 201 });
  }
  if (body.action === "invite_partner" || body.action === "withdraw_partner_invitation") {
    const limited = await rateLimit(req, "social");
    if (limited) return limited;
    const held = Number.isInteger(body.playerId)
      ? [await myLeague(user.id, league.id), ...(await managedLeague(user.id, league.id))].find((p) => p?.playerId === body.playerId) ?? null
      : await myLeague(user.id, league.id);
    if (!held) return NextResponse.json({ error: "You are not in this league." }, { status: 404 });
    const done = body.action === "invite_partner" ? await invitePlacePartner(user, "league", held.playerId, body.email) : await withdrawPlaceInvitation(user.id, "league", held.playerId);
    if (!done.ok) return refusal(done, done.status ?? 409);
    return NextResponse.json({ partner: done.value });
  }
  if (body.action === "end_partner") {
    const done = await endPlacePartner(user.id, "league", body.playerId);
    if (!done.ok) return refusal(done, done.status ?? 409);
    return NextResponse.json({ ok: true });
  }
  if (body.action === "leave") {
    // The account's own place, or one it holds for somebody it still acts for.
    const mine = Number.isInteger(body.playerId)
      ? [await myLeague(user.id, league.id), ...(await managedLeague(user.id, league.id))].find((p) => p?.playerId === body.playerId) ?? null
      : await myLeague(user.id, league.id);
    if (!mine) return NextResponse.json({ error: "You are not in this league." }, { status: 404 });
    const result = await leave(mine.playerId);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409 });
    return NextResponse.json({ mine: null });
  }
  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
