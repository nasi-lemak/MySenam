import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { isMarketplace } from "@/lib/mode";
import { storefrontForRequest } from "@/lib/storefront";
import { favouriteCoaches } from "@/lib/favourite-coaches";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401, headers });
  if (!isMarketplace() || await storefrontForRequest(req)) return NextResponse.json({ error: "Not available." }, { status: 404, headers });
  return NextResponse.json({ bookmarks: await favouriteCoaches(user.id) }, { headers });
}
