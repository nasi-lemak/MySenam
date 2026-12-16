import { NextRequest, NextResponse } from "next/server";
import { isMarketplace } from "@/lib/mode";
import { rateLimit } from "@/lib/rate-limit";
import { independentReverseFill } from "@/lib/independent-quick-fill";
import { inCountry, readPoint } from "@/lib/geo";
import { readJsonObject } from "@/lib/api";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

/** Explicit lookup of an independently obtained venue pin. Never accepts a Google listing ID. */
export async function POST(req: NextRequest) {
  if (!isMarketplace()) return NextResponse.json({ error: "Not found." }, { status: 404, headers });
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json") ||
      req.headers.get("sec-fetch-site") === "cross-site")
    return NextResponse.json({ error: "Invalid request." }, { status: 400, headers });
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const point = readPoint(body.lat, body.lng);
  if (!point || !inCountry(point) || Object.keys(body).some(k => k !== "lat" && k !== "lng"))
    return NextResponse.json({ error: "Invalid independent venue pin." }, { status: 400, headers });
  const limited = await rateLimit(req, "geocode");
  if (limited) return limited;
  return NextResponse.json({ match: await independentReverseFill(point) }, { headers });
}
