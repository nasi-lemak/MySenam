import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { isMarketplace } from "@/lib/mode";
import { storefrontForRequest } from "@/lib/storefront";
import { sportsOfferedAt } from "@/lib/store";
import { playerPreferences, savePlayerPreferences } from "@/lib/player-preferences-read";
import { parsePreferences } from "@/lib/player-preferences";
import { currencySymbol } from "@/lib/region";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
/** The signed-in customer, 401 without a session, 403 where the marketplace's preferences do not apply (a storefront, or no marketplace). */
async function customer(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401, headers });
  return isMarketplace() && !(await storefrontForRequest(req)) ? user : NextResponse.json({ error: "Not available." }, { status: 403, headers });
}
export async function GET(req: NextRequest) {
  const user = await customer(req);
  if (user instanceof NextResponse) return user;
  const [preferences, sports] = await Promise.all([playerPreferences(user.id), sportsOfferedAt()]);
  return NextResponse.json({ preferences, sports, currency: currencySymbol() }, { headers });
}
export async function PUT(req: NextRequest) {
  const user = await customer(req);
  if (user instanceof NextResponse) return user;
  if (!req.headers.get("content-type")?.startsWith("application/json")) return NextResponse.json({ error: "Invalid content." }, { status: 415, headers });
  const raw = await req.text();
  if (raw.length > 4000) return NextResponse.json({ error: "Invalid preferences." }, { status: 400, headers });
  let data: unknown;
  try { data = JSON.parse(raw); } catch { data = null; }
  const preferences = parsePreferences(data);
  if (!preferences) return NextResponse.json({ error: "Invalid preferences." }, { status: 400, headers });
  const allowed = new Set([...(await sportsOfferedAt()), ...(await playerPreferences(user.id)).sports]);
  if (preferences.sports.some(s => !allowed.has(s))) return NextResponse.json({ error: "Invalid sport." }, { status: 400, headers });
  await savePlayerPreferences(user.id, preferences);
  return NextResponse.json({ preferences }, { headers });
}
