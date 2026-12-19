import { NextRequest, NextResponse } from "next/server";
import { findAddress, geocoderOn, placeAt } from "@/lib/geo";
import { rateLimit } from "@/lib/rate-limit";
import { discoverAddresses } from "@/lib/location-discovery";

export const dynamic = "force-dynamic";

/**
 * `?q=` — where an address is, so the map on the application and branch
 * forms can put the pin on it; `?lat=&lng=` — what the map calls the place
 * there (`{ place }`), so a form can fill its address in from the phone's
 * location. Asked through here rather than from the browser so every lookup
 * shares one queue and one cache (lib/geo.ts). `?status` — whether this
 * install looks addresses up at all (`{ lookup }`), so the map can say so
 * rather than call every address unknown where nothing is configured.
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  if (params.has("status")) return NextResponse.json({ lookup: geocoderOn() });
  if (params.has("lat") || params.has("lng")) {
    // Both given, as numbers: Number("") and Number(null) would read as 0, a point in the sea off Africa.
    const number = (v: string | null) => (v !== null && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN);
    const lat = number(params.get("lat"));
    const lng = number(params.get("lng"));
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
      return NextResponse.json({ error: "Give a latitude and a longitude." }, { status: 400 });
    const limited = await rateLimit(req, "geocode");
    if (limited) return limited;
    return NextResponse.json({ place: await placeAt({ lat, lng }) });
  }
  const q = params.get("q")?.trim() ?? "";
  if (params.get("mode") === "suggest") {
    if (q.length < 3 || q.length > 300) return NextResponse.json({ error: "Enter 3–300 characters." }, { status: 400 });
    const limited = await rateLimit(req, "geocode");
    if (limited) return limited;
    return NextResponse.json(await discoverAddresses(q), { headers: { "Cache-Control": "private, no-store" } });
  }
  if (q.length < 3) return NextResponse.json({ error: "Type more of the address." }, { status: 400 });
  const limited = await rateLimit(req, "geocode");
  if (limited) return limited;
  return NextResponse.json({ found: await findAddress(q) });
}
