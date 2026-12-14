import { NextRequest, NextResponse } from "next/server";
import { readJsonObject, refusal } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { includedFor } from "@/lib/class-allowances";
import { refuse } from "@/lib/entitlements";
import { mayShowVenue } from "@/lib/listing";
import { isRefusal, type ParticipantRefusal } from "@/lib/participants";
import { readSelection, selectionForAccount } from "@/lib/participant-bookings";
import { rateLimit } from "@/lib/rate-limit";
import { getClass, getCourt, quotePromo } from "@/lib/store";

export const dynamic = "force-dynamic";

function refusedPeople({ error, code, vars, status }: ParticipantRefusal) {
  return NextResponse.json({ error, code, ...(vars ? { vars } : {}) }, { status });
}

/** Advisory price for a single drop-in place; the enrolment claims it again atomically. */
export async function POST(req: NextRequest) {
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const { classId, promoCode, phone } = body;
  if (!Number.isInteger(classId) || (classId as number) <= 0 ||
      typeof promoCode !== "string" || !promoCode.trim() || promoCode.length > 80 ||
      typeof phone !== "string" || !/^\+?[0-9 -]{7,20}$/.test(phone.trim()))
    return NextResponse.json({ error: "Choose a class, a code and a valid phone number." }, { status: 400 });
  if (body.term === true) return NextResponse.json({ error: "Promo codes are not available for whole terms." }, { status: 409 });
  const limited = await rateLimit(req, "booking");
  if (limited) return limited;
  const user = await getSessionUser(req);
  const session = await getClass(classId as number);
  if (!session || !(await mayShowVenue(session.venueId, req)).show) return refusal(refuse("CLASS_NOT_FOUND"), 404);
  if (session.status !== "scheduled") return refusal(refuse("CLASS_CANCELLED"));
  if (session.enrolled >= session.capacity) return refusal(refuse("CLASS_FULL"));
  const asked = readSelection(body);
  if (asked && isRefusal(asked)) return refusedPeople(asked);
  if (asked && !user) return NextResponse.json({ error: "Sign in to book for another person." }, { status: 403 });
  const selection = asked && user ? await selectionForAccount(user.id, asked.ids, asked.customerTakesPart) : null;
  if (selection && isRefusal(selection)) return refusedPeople(selection);
  const people = [...(!selection || selection.customerTakesPart ? [null] : []), ...(selection?.participants.map((p) => p.id) ?? [])];
  if (people.length !== 1) return NextResponse.json({ error: "A promo code is for one paid drop-in class place booked online." }, { status: 409 });
  const included = await includedFor(session, people[0], { phone: phone.trim(), userId: user?.id ?? null, by: "customer" });
  if (included?.included) return refusal(refuse("MCI_INCLUDED"));
  const court = await getCourt(session.courtId);
  if (!court) return refusal(refuse("COURT_NOT_FOUND"), 404);
  const quote = await quotePromo({
    venueId: session.venueId, code: promoCode.trim(), sport: court.sport,
    date: session.date, startMin: session.startMin, endMin: session.endMin,
    hours: (session.endMin - session.startMin) / 60, price: session.price,
    customer: { userId: user?.id ?? null, phone: phone.trim() },
  });
  if (!quote.ok) return refusal(quote);
  return NextResponse.json({ discount: quote.discount, expectedClassCents: Math.round((session.price - quote.discount) * 100) },
    { headers: { "Cache-Control": "no-store" } });
}
