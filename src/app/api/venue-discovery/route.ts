import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/rate-limit";
import { isMarketplace } from "@/lib/mode";
import { discoverGoogleVenues } from "@/lib/google-venue-discovery";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function POST(req: NextRequest) {
  if (!isMarketplace()) return NextResponse.json({ error: "Not found." }, { status: 404, headers });
  // Cross-origin forms must not consume paid provider quota.
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json") ||
      req.headers.get("sec-fetch-site") === "cross-site")
    return NextResponse.json({ error: "Invalid request." }, { status: 400, headers });
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400, headers }); }
  const input = body && typeof body === "object" ? body as Record<string, unknown> : {};
  if (typeof input.query !== "string" || input.query.trim().length < 3 || input.query.length > 200)
    return NextResponse.json({ error: "Enter 3–200 characters." }, { status: 400, headers });
  const limited = await rateLimit(req, "geocode");
  if (limited) return limited;
  return NextResponse.json(await discoverGoogleVenues(input.query, typeof input.language === "string" ? input.language : "en"), { headers });
}
