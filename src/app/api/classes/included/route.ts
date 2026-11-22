import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { includedPreview } from "@/lib/class-allowances";
import { mayShowVenue } from "@/lib/listing";
import { isRefusal } from "@/lib/participants";
import { readSelection, selectionForAccount } from "@/lib/participant-bookings";
import { getClass } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * `{ classId, phone, participantIds?, customerTakesPart? }` (signed in) → `{ places }`: for each person the enrolment would
 * be for whom a membership includes this class (lib/class-allowances.ts), whether this place would cost nothing and, for N a
 * month, how many of the session's month are left before it (`left` of `perMonth` in `month`). Said on the form before the
 * customer confirms (docs/features/pricing.md#classes-included-in-a-membership). Whom the account books for is checked as
 * enrolling checks it; the number counts only where the account has proved it or is linked to it, as for a member's price.
 * Nobody signed in: nothing (a guest online is not given a member's price). The enrolment itself decides again.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const classId = body?.classId;
  if (!body || !Number.isInteger(classId) || (classId as number) <= 0) return NextResponse.json({ error: "classId is required." }, { status: 400 });
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ places: [] });
  const session = await getClass(classId as number);
  if (!session || session.status !== "scheduled" || !(await mayShowVenue(session.venueId, req)).show) return NextResponse.json({ places: [] });
  const phone = typeof body.phone === "string" && body.phone.trim() !== "" ? body.phone.trim() : (user.phone ?? "");
  const asked = readSelection(body);
  if (asked && isRefusal(asked)) return NextResponse.json({ error: asked.error, code: asked.code }, { status: asked.status });
  const selection = asked ? await selectionForAccount(user.id, asked.ids, asked.customerTakesPart) : { participants: [], customerTakesPart: true };
  if (isRefusal(selection)) return NextResponse.json({ error: selection.error, code: selection.code }, { status: selection.status });
  const people = [
    ...(selection.customerTakesPart || selection.participants.length === 0 ? [{ participantId: null, name: user.name }] : []),
    ...selection.participants.map((p) => ({ participantId: p.id, name: p.name })),
  ];
  const places = await includedPreview(session, people, { phone, userId: user.id, by: "customer" });
  return NextResponse.json({ places }, { headers: { "Cache-Control": "no-store" } });
}
