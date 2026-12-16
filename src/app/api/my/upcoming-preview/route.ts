import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { isMarketplace } from "@/lib/mode";
import { currentStorefront } from "@/lib/storefront";
import { serverT } from "@/lib/locale";
import { readUpcomingPreview } from "@/lib/upcoming-preview-read";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

/** No supplied account identifier: all access derives from the caller's current account. */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401, headers });
  if (!isMarketplace() || await currentStorefront()) return NextResponse.json({ error: "Not available." }, { status: 404, headers });
  const rows = await readUpcomingPreview(user.id, await serverT(), "learning");
  return NextResponse.json({ rows }, { headers });
}
