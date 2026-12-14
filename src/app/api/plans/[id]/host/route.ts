import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { groupPlan } from "@/lib/group-plans";
import { groupPlanHostBooking } from "@/lib/group-plan-court";
import { hostableBookings } from "@/lib/games";
import { getDb } from "@/lib/db";
import { storefrontForRequest } from "@/lib/storefront";

type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };

export async function GET(req: NextRequest, { params }: Context) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Not found." }, { status: 404, headers });
  const { id } = await params;
  const plan = await groupPlan(id, user.id);
  const booking = plan && await groupPlanHostBooking(plan, (await storefrontForRequest(req))?.venueIds);
  if (!booking) return NextResponse.json({ error: "Not found." }, { status: 404, headers });

  const existing = await getDb().prepare(
    "SELECT id FROM open_games WHERE booking_id = ? AND host_id = ? AND status <> 'cancelled' ORDER BY id DESC LIMIT 1"
  ).get(booking.id, user.id) as { id: number } | undefined;
  const code = encodeURIComponent(booking.code);
  const path = existing ? `/games?game=${existing.id}` :
    (await hostableBookings(user.id)).includes(booking.code) ? `/games?booking=${code}&groupPlan=1` : `/my-booking?code=${code}`;
  // A same-origin relative redirect avoids trusting Host or forwarded-host headers.
  return new Response(null, { status: 303, headers: { ...headers, Location: path } });
}
