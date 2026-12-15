import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { isMarketplace } from "@/lib/mode";
import { storefrontForRequest } from "@/lib/storefront";
import { saveFavouriteCoach, removeFavouriteCoach } from "@/lib/favourite-coaches";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
type Context = { params: Promise<{ coachId: string }> };
async function change(req: NextRequest, ctx: Context, save: boolean) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401, headers });
  if (!isMarketplace() || await storefrontForRequest(req)) return NextResponse.json({ error: "Not available." }, { status: 404, headers });
  const raw = (await ctx.params).coachId;
  const id = /^[1-9]\d{0,9}$/.test(raw) ? Number(raw) : 0;
  if (!id || id > 2147483647) return NextResponse.json({ error: "Coach not found." }, { status: 404, headers });
  if (save) {
    const result = await saveFavouriteCoach(user.id, id);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status, headers });
  } else await removeFavouriteCoach(user.id, id);
  return NextResponse.json({ saved: save }, { headers });
}
export async function PUT(req: NextRequest, ctx: Context) { return change(req, ctx, true); }
export async function DELETE(req: NextRequest, ctx: Context) { return change(req, ctx, false); }
