import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { readJsonObject } from "@/lib/api";
import { rateLimitSubject } from "@/lib/rate-limit";
import { isMarketplace } from "@/lib/mode";
import { storefrontForRequest } from "@/lib/storefront";
import { acceptPlayMatch, linkPlayMatchGame, setPlayMatchConsent } from "@/lib/play-matches";

const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Sign in." }, { status: 401, headers });
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    return NextResponse.json({ error: "Expected JSON." }, { status: 415, headers });
  const limited = await rateLimitSubject("planCreate", `play-match:${user.id}`);
  if (limited) return limited;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  if (typeof body.id !== "string") return NextResponse.json({ error: "Invalid request." }, { status: 400, headers });
  // Withdrawal remains possible if the installation mode changes.
  if (body.action === "consent" && body.on === false) {
    const ok = await setPlayMatchConsent(user.id, body.id, false);
    return NextResponse.json({ ok }, { status: ok ? 200 : 409, headers });
  }
  if (!isMarketplace() || await storefrontForRequest(req)) return NextResponse.json({ error: "Unavailable." }, { status: 404, headers });
  let ok = false;
  if (body.action === "consent" && body.on === true) ok = await setPlayMatchConsent(user.id, body.id, true);
  else if (body.action === "accept") ok = await acceptPlayMatch(user.id, body.id);
  else if (body.action === "link" && typeof body.gameId === "number") ok = await linkPlayMatchGame(user.id, body.id, body.gameId);
  else return NextResponse.json({ error: "Invalid request." }, { status: 400, headers });
  return NextResponse.json({ ok }, { status: ok ? 200 : 409, headers });
}
