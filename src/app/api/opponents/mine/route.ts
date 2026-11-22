import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { bookerListingOf, bookerListings, myRequests } from "@/lib/opponents";

export const dynamic = "force-dynamic";

/**
 * The signed-in account's own side of finding an opponent: `?booking=CODE` → `{ listing }`, its listing on that booking with
 * every request to play it (null when it has none); otherwise `{ listings, requests }`: its listings still to come and its
 * own requests to play, each with the booker's team and first name and initial once accepted, and the half to pay.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const code = req.nextUrl.searchParams.get("booking");
  if (code) return NextResponse.json({ listing: await bookerListingOf(user.id, code) });
  const [listings, requests] = await Promise.all([bookerListings(user.id), myRequests(user.id)]);
  return NextResponse.json({ listings, requests });
}
