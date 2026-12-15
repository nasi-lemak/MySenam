import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { readJsonObject } from "@/lib/api";
import { isMarketplace } from "@/lib/mode";
import { listAreas, sportsOfferedAt } from "@/lib/store";
import { storefrontForRequest } from "@/lib/storefront";
import { rateLimitSubject } from "@/lib/rate-limit";
import { readPlayIntent } from "@/lib/play-intent";
import { setVenueDemandConsent } from "@/lib/court-fill-demand";
import { removePlayIntent, savePlayIntent } from "@/lib/play-intents";
import { setProposalConsent } from "@/lib/session-proposals";

const headers = { "Cache-Control": "private, no-store" };

export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Sign in." }, { status: 401, headers });
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    return NextResponse.json({ error: "Expected JSON." }, { status: 415, headers });
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  // Removing a request, withdrawing it from venues' demand or from proposals is never refused by a limit; saving and agreeing are counted.
  if (body.action === "save" || ((body.action === "demand" || body.action === "proposals") && body.on === true)) {
    const limited = await rateLimitSubject("playIntent", `account:${user.id}`);
    if (limited) return limited;
  }
  if (body.action === "demand" && typeof body.id === "string" && typeof body.on === "boolean") {
    if (body.on && (!isMarketplace() || await storefrontForRequest(req))) return NextResponse.json({ error: "Unavailable." }, { status: 404, headers });
    const ok = await setVenueDemandConsent(user.id, body.id, body.on);
    return NextResponse.json({ ok }, { status: ok ? 200 : 409, headers });
  }
  // Letting compatible players propose a session on this request (lib/session-proposals.ts): separate from venues' demand.
  if (body.action === "proposals" && typeof body.id === "string" && typeof body.on === "boolean") {
    if (body.on && (!isMarketplace() || await storefrontForRequest(req))) return NextResponse.json({ error: "Unavailable." }, { status: 404, headers });
    const done = await setProposalConsent(user.id, body.id, body.on);
    return done.ok ? NextResponse.json({ ok: true }, { headers }) : NextResponse.json({ ok: false, code: done.code }, { status: 409, headers });
  }
  if (body.action === "remove" && typeof body.id === "string") {
    await removePlayIntent(user.id, body.id);
    return NextResponse.json({ ok: true }, { headers });
  }
  if (body.action !== "save" || body.consent !== true || !isMarketplace() || await storefrontForRequest(req))
    return NextResponse.json({ error: "Explicit consent required on the marketplace." }, { status: 400, headers });
  const [sports, areas] = await Promise.all([sportsOfferedAt(undefined, { courtsOnly: true }), listAreas()]);
  const intent = readPlayIntent(body, sports, areas);
  if (!intent) return NextResponse.json({ error: "Choose valid play preferences." }, { status: 400, headers });
  const id = await savePlayIntent(user.id, intent);
  if (!id) return NextResponse.json({ error: "Up to ten active requests." }, { status: 409, headers });
  return NextResponse.json({ id }, { status: 201, headers });
}
