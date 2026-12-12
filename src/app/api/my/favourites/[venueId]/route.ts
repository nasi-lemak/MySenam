import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { addFavourite, removeFavourite } from "@/lib/favourites";

export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "private, no-store", Vary: "Cookie" };

async function venueOf(params: Promise<{ venueId: string }>): Promise<number | null> {
  const id = Number((await params).venueId);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Save this venue as a favourite of the signed-in account: `{ saved: true }`, the same however often; 404 for a venue it may not see. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ venueId: string }> }) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401, headers: PRIVATE });
  const venueId = await venueOf(params);
  if (venueId === null) return NextResponse.json({ error: "Venue not found." }, { status: 404, headers: PRIVATE });
  const done = await addFavourite(user.id, venueId);
  if (!done.ok) return NextResponse.json({ error: done.error }, { status: done.status, headers: PRIVATE });
  return NextResponse.json({ saved: true }, { headers: PRIVATE });
}

/** Take this venue off the account's favourites: `{ saved: false }`, whether or not it was there. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ venueId: string }> }) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401, headers: PRIVATE });
  const venueId = await venueOf(params);
  if (venueId === null) return NextResponse.json({ error: "Venue not found." }, { status: 404, headers: PRIVATE });
  await removeFavourite(user.id, venueId);
  return NextResponse.json({ saved: false }, { headers: PRIVATE });
}
