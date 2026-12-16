import { NextRequest, NextResponse } from "next/server";
import { denyBookingVenue, requireAdmin, roleAt, type Admin } from "@/lib/admin-auth";
import { getDb } from "@/lib/db";
import { customerChangeRefusal, customerRescheduleAllowance, customerRescheduleLimitRefusal, findBookingByCode, getVenueIdForBookingCode, rescheduleBooking, rescheduleOptions } from "@/lib/store";
import { COUNTER_METHODS, type CounterMethod } from "@/lib/types";
import { isMinute } from "@/lib/interval";
import { refusal } from "@/lib/api";
import { notifyRescheduled, tickOutbox } from "@/lib/notify";
import { logAction } from "@/lib/activity";
import { rescheduleCounterQuote } from "@/lib/reschedule-policy";
import { houseRuleRefusal, houseRuleRefusalForMove } from "@/lib/house-rules";

export const dynamic = "force-dynamic";
const privateHeaders = { "Cache-Control": "private, no-store" };

async function authorised(req: NextRequest, code: string, signedIn?: Admin) {
  const admin = signedIn ?? (await requireAdmin(req));
  if (admin instanceof NextResponse) return admin;
  const venueId = await getVenueIdForBookingCode(code);
  if (venueId === null) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  const denied = denyBookingVenue(admin, venueId);
  if (denied) return denied;
  if (roleAt(admin, venueId) !== "manager") return NextResponse.json({ error: "Ask a manager.", code: "MANAGER_ONLY" }, { status: 403 });
  const booking = await findBookingByCode(code);
  if (!booking) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  return { admin, venueId, booking };
}

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code") ?? "";
  const who = await authorised(req, code);
  if (who instanceof NextResponse) return who;
  const { booking } = who;
  const allowance = await customerRescheduleAllowance(booking.id);
  const count = await getDb().prepare("SELECT reschedule_customer_changes FROM bookings WHERE id = ?").get(booking.id) as { reschedule_customer_changes: number };
  const date = req.nextUrl.searchParams.get("date");
  const source = { expectedCents: allowance?.feeDueCents ?? 0, expectedDate: booking.date, expectedStart: booking.startMin, expectedCourtId: booking.courtId, expectedChanges: count.reschedule_customer_changes };
  if (!date) return NextResponse.json({ allowance, source }, { headers: privateHeaders });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "Invalid date." }, { status: 400 });
  const limited = (await customerChangeRefusal(booking)) ?? (await customerRescheduleLimitRefusal(booking.id, date));
  if (limited) return refusal(limited);
  const house = await houseRuleRefusalForMove(booking.id, date);
  if (house) return refusal(house);
  if (source.expectedCents <= 0) return NextResponse.json({ error: "No rescheduling fee is due." }, { status: 409 });
  return NextResponse.json({ allowance, source, options: await rescheduleOptions(booking.code, date, { customer: true }) }, { headers: privateHeaders });
}

export async function POST(req: NextRequest) {
  // Who is asking comes first: a stranger, a session with no branch chosen and the front desk are refused before the body is read.
  const signedIn = await requireAdmin(req);
  if (signedIn instanceof NextResponse) return signedIn;
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body.code !== "string") return NextResponse.json({ error: "Booking code required." }, { status: 400 });
  const who = await authorised(req, body.code, signedIn);
  if (who instanceof NextResponse) return who;
  const { admin, venueId, booking } = who;
  const { date, start, courtId, expectedCents, expectedDate, expectedStart, expectedCourtId, expectedChanges, preview, via, received, expectedMoney } = body;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !isMinute(start) ||
      typeof courtId !== "number" || !Number.isSafeInteger(courtId) || typeof expectedCents !== "number" || !Number.isInteger(expectedCents) || expectedCents <= 0 ||
      typeof expectedDate !== "string" || !isMinute(expectedStart) || typeof expectedCourtId !== "number" || !Number.isInteger(expectedCourtId) ||
      typeof expectedChanges !== "number" || !Number.isInteger(expectedChanges) || expectedChanges < 0)
    return NextResponse.json({ error: "A current fee quote and target time are required." }, { status: 400 });
  if (preview !== true && (received !== true || typeof via !== "string" || !(COUNTER_METHODS as readonly string[]).includes(via) || !expectedMoney || typeof expectedMoney !== "object"))
    return NextResponse.json({ error: "Confirm receipt of the fee and its payment method." }, { status: 400 });
  const userId = ((await getDb().prepare("SELECT user_id FROM bookings WHERE id = ?").get(booking.id)) as { user_id: number | null } | undefined)?.user_id ?? null;
  const house = await houseRuleRefusal({ venueId, phone: booking.phone, userId, dates: [date], excluding: booking.id, online: true });
  if (house) return refusal(house);
  const result = await rescheduleBooking(booking.code, {
    date, start, courtId, preview: preview === true,
    counterFee: { adminId: admin.id, expectedCents, expectedDate, expectedStart, expectedCourtId, expectedChanges, ...(preview === true ? {} : { via: via as CounterMethod, expectedMoney }) },
  }, "customer");
  if (!result.ok) return refusal(result);
  if (preview === true) return NextResponse.json({ preview: { money: result.money }, expectedMoney: rescheduleCounterQuote(result.money), source: { expectedCents, expectedDate, expectedStart, expectedCourtId, expectedChanges } }, { headers: privateHeaders });
  await logAction(admin, { venueId, action: "booking.rescheduled", bookingCode: booking.code, detail: "Customer-requested counter reschedule; fee received separately: " + expectedCents / 100 + "; receipt " + (result.money.rescheduleFeeReceipt?.number ?? "") });
  await notifyRescheduled(result.booking, "customer", result.priceChange, booking, result.money.settles === "refund" ? result.money.refund : null);
  await tickOutbox();
  return NextResponse.json({ booking: result.booking, money: result.money }, { headers: privateHeaders });
}
