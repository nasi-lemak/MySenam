import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { mayShowVenue } from "@/lib/listing";
import { managedPerson } from "@/lib/managed-people";
import { phoneStatus } from "@/lib/phone-check";
import { currentWaiver, waiverSigned, waiverSignedFor } from "@/lib/waivers";

export const dynamic = "force-dynamic";

/**
 * The venue's waiver as it stands, or null: whether a form asks for it
 * (lib/waivers.ts). With it, `agreed`: whether everybody this booking is for
 * has agreed to it already, so the form need not ask again. Told only to a
 * signed-in account with a proved number, and only of itself (`self`, unless
 * `self=0`) and of people it manages (`people=1,2`); anybody else, an
 * unproved number, or somebody the account does not manage, is `false`:
 * whether a number has agreed is not something to tell a stranger.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const venueId = Number((await params).id);
  if (!Number.isInteger(venueId) || venueId <= 0 || !(await mayShowVenue(venueId, req)).show)
    return NextResponse.json({ error: "Venue not found." }, { status: 404 });
  const waiver = await currentWaiver(venueId);
  if (!waiver) return NextResponse.json({ waiver: null, agreed: true });
  const shown = { text: waiver.text, since: waiver.createdAt.slice(0, 10) };
  return NextResponse.json({ waiver: shown, agreed: await agreedAlready(req, venueId) });
}

async function agreedAlready(req: NextRequest, venueId: number): Promise<boolean> {
  const user = await getSessionUser(req);
  if (!user) return false;
  // Only a number this account has proved is its own (lib/phone-check.ts): an unproved one could be anybody's.
  if (!(await phoneStatus(user.id))?.verified) return false;
  const query = req.nextUrl.searchParams;
  const self = query.get("self") !== "0";
  const people = (query.get("people") ?? "")
    .split(",")
    .map((x) => Number(x.trim()))
    .filter((x) => Number.isInteger(x) && x > 0)
    .slice(0, 20);
  if (!self && people.length === 0) return false;
  if (self && !(await waiverSigned(venueId, user.phone))) return false;
  for (const id of people) {
    if (!(await managedPerson(user.id, id, { live: true }))) return false;
    if (!(await waiverSignedFor(venueId, id))) return false;
  }
  return true;
}
