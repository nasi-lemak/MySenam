import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/rate-limit";
import { isMarketplace } from "@/lib/mode";
import { googleListingPreview } from "@/lib/google-listing-preview";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
export async function POST(req: NextRequest) {
  if (!isMarketplace()) return NextResponse.json({ error: "Not found." }, { status: 404, headers });
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json") || req.headers.get("sec-fetch-site") === "cross-site")
    return NextResponse.json({ error: "Invalid request." }, { status: 400, headers });
  let input: { id?: unknown; locale?: unknown } | null;
  try { input = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400, headers }); }
  const limited = await rateLimit(req, "geocode");
  if (limited) return limited;
  return NextResponse.json({ preview: await googleListingPreview(input?.id, typeof input?.locale === "string" ? input.locale : "en") }, { headers });
}
