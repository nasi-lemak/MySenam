import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { readJsonObject } from "@/lib/api";
import { isMarketplace } from "@/lib/mode";
import { storefrontForRequest } from "@/lib/storefront";
import { rateLimitSubject } from "@/lib/rate-limit";
import {
  answerProposal, arrangeGame, blockFromProposal, proposeSession, reportFromProposal, withdrawProposal, type ProposalResult,
} from "@/lib/session-proposals";

const headers = { "Cache-Control": "private, no-store" };

/**
 * Sessions proposed between two players (docs/features/matchmaking.md#sessions-proposed-between-two-players). Proposing
 * and saying yes are counted by the hourly limit (and proposing by its own daily ones); declining, withdrawing, blocking
 * and reporting never are, so a person can always step back.
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Sign in." }, { status: 401, headers });
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    return NextResponse.json({ error: "Expected JSON." }, { status: 415, headers });
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const id = typeof body.id === "string" ? body.id : "";
  const reply = (r: ProposalResult, made = false) => r.ok
    ? NextResponse.json({ id: r.id, status: r.status, ...(r.gameId ? { gameId: r.gameId } : {}) }, { status: made ? 201 : 200, headers })
    : NextResponse.json({ error: r.error ?? "That cannot be done now.", code: r.code }, { status: r.status, headers });
  if (body.action === "withdraw") return reply(await withdrawProposal(user.id, id));
  if (body.action === "decline") return reply(await answerProposal(user.id, id, "decline"));
  if (body.action === "block" || body.action === "report") {
    const done = body.action === "block" ? await blockFromProposal(user.id, id) : await reportFromProposal(user.id, id, body.reason, body.note);
    return done.ok ? NextResponse.json({ ok: true }, { headers }) : NextResponse.json({ error: done.error }, { status: done.status ?? 400, headers });
  }
  if (body.action !== "propose" && body.action !== "accept" && body.action !== "arrange")
    return NextResponse.json({ error: "Unknown action." }, { status: 400, headers });
  if (body.action !== "arrange") {
    const limited = await rateLimitSubject("playIntent", `account:${user.id}`);
    if (limited) return limited;
  }
  if (body.action === "accept") return reply(await answerProposal(user.id, id, "accept"));
  if (body.action === "arrange") return reply(await arrangeGame(user.id, id, body.bookingCode));
  if (!isMarketplace() || await storefrontForRequest(req)) return NextResponse.json({ error: "Unavailable." }, { status: 404, headers });
  if (typeof body.intentId !== "string" || !Number.isInteger(body.userId)) return NextResponse.json({ error: "Choose a player." }, { status: 400, headers });
  return reply(await proposeSession(user.id, body.intentId, body.userId as number), true);
}
