import { NextRequest, NextResponse } from "next/server";
import { isMarketplace } from "@/lib/mode";
import { rateLimit } from "@/lib/rate-limit";
import { independentQuickFill } from "@/lib/independent-quick-fill";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
export async function POST(req: NextRequest) {
  if (!isMarketplace()) return NextResponse.json({ error: "Not found." }, { status: 404, headers });
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json") ||
      req.headers.get("sec-fetch-site") === "cross-site")
    return NextResponse.json({ error: "Invalid request." }, { status: 400, headers });
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400, headers }); }
  const query = (body as { query?: unknown } | null)?.query;
  if (typeof query !== "string" || query.trim().length < 3 || query.length > 300)
    return NextResponse.json({ error: "Invalid query." }, { status: 400, headers });
  const limited = await rateLimit(req, "geocode");
  if (limited) return limited;
  return NextResponse.json({ match: await independentQuickFill(query) }, { headers });
}
