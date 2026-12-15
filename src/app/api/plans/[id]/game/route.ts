import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { groupPlan } from "@/lib/group-plans";
import { groupPlanGame } from "@/lib/group-plan-court";
import { storefrontForRequest } from "@/lib/storefront";

type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };

export async function GET(req: NextRequest, { params }: Context) {
  const user = await getSessionUser(req);
  const { id } = await params;
  const plan = user && await groupPlan(id, user.id);
  const game = user && plan ? await groupPlanGame(plan, user.id, (await storefrontForRequest(req))?.venueIds) : null;
  if (game === null) return NextResponse.json({ error: "Not found." }, { status: 404, headers });
  return new Response(null, { status: 303, headers: { ...headers, Location: `/games?game=${game}` } });
}
