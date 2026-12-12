import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { deleteShareList, markShare, saveShareList, shareListFor, takeNewAmount, type ShareListResult } from "@/lib/share-lists";

export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/**
 * The signed-in booker's own list of who owes them on one of their bookings (lib/share-lists.ts): a note for their eyes
 * only. Nothing here pays, asks, reminds or tells anybody, and nothing of the booking or the venue's records changes.
 */

async function bookingOf(params: Promise<{ bookingId: string }>): Promise<number | null> {
  const id = Number((await params).bookingId);
  return Number.isInteger(id) && id > 0 ? id : null;
}

const NOT_FOUND = { error: "Booking not found.", code: "BOOKING_NOT_FOUND" };

function answer(result: ShareListResult) {
  if (result.ok) return NextResponse.json({ list: result.list }, { headers: PRIVATE });
  const { status, ...refusal } = result;
  return NextResponse.json({ error: refusal.error, code: refusal.code, vars: refusal.vars }, { status, headers: PRIVATE });
}

/** `{ list, may, paid, paidThroughSplit }`; 404 for a booking that is not the account's and holds no list of its own. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ bookingId: string }> }) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401, headers: PRIVATE });
  const bookingId = await bookingOf(params);
  const state = bookingId === null ? null : await shareListFor(user.id, bookingId);
  if (!state) return NextResponse.json(NOT_FOUND, { status: 404, headers: PRIVATE });
  return NextResponse.json(state, { headers: PRIVATE });
}

/** `{ entries: [{ id?, name, amount }] }`: make the list, or change it → `{ list }`. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ bookingId: string }> }) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401, headers: PRIVATE });
  const bookingId = await bookingOf(params);
  if (bookingId === null) return NextResponse.json(NOT_FOUND, { status: 404, headers: PRIVATE });
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  return answer(await saveShareList(user.id, bookingId, body.entries));
}

/** `{ entryId, received }`: a share marked received, or the mark undone; `{ useAmount }`: the booking's new amount shared out instead → `{ list }`. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ bookingId: string }> }) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401, headers: PRIVATE });
  const bookingId = await bookingOf(params);
  if (bookingId === null) return NextResponse.json(NOT_FOUND, { status: 404, headers: PRIVATE });
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  if (body.useAmount !== undefined) return answer(await takeNewAmount(user.id, bookingId, body.useAmount));
  return answer(await markShare(user.id, bookingId, body.entryId, body.received));
}

/** Delete the list → `{ list: null }`, whether or not there was one. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ bookingId: string }> }) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401, headers: PRIVATE });
  const bookingId = await bookingOf(params);
  if (bookingId === null) return NextResponse.json(NOT_FOUND, { status: 404, headers: PRIVATE });
  await deleteShareList(user.id, bookingId);
  return NextResponse.json({ list: null }, { headers: PRIVATE });
}
