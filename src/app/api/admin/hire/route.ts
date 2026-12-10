import { NextRequest, NextResponse } from "next/server";
import { denyBookingVenue, denyVenue, requireAdmin } from "@/lib/admin-auth";
import { getVenue, getVenueIdForBookingCode, listOpenHires, returnHire, stateDepositMethod, takeHire } from "@/lib/store";
import { deductionTreatments } from "@/lib/deposit-deductions";
import { logAction } from "@/lib/activity";
import { asStaff } from "@/lib/acting-staff";
import { money } from "@/lib/region";
import { COUNTER_METHODS, type CounterMethod, HIRE_CONDITIONS, HireCondition } from "@/lib/types";

export const dynamic = "force-dynamic";

/** What is still out at a venue, and how each reason for keeping money back is treated there. */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;

  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  if (!Number.isInteger(venueId) || venueId <= 0)
    return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  if (!await getVenue(venueId)) return NextResponse.json({ error: "Venue not found." }, { status: 404 });

  return NextResponse.json({ hires: await listOpenHires(venueId), deductions: await deductionTreatments(venueId) });
}

/**
 * Hand kit over (`action: "take"`, with `via`: how the deposit is held, cash, qr, transfer or card, for any deposit above nothing) or take it
 * back in (`action: "return"`). As the member of staff doing it: the cash-up lists the deposits each took and gave back (lib/cash-up.ts).
 * `action: "state_method"` with `via`: say, once, how a deposit taken before the method was recorded was held (lib/store.ts `stateDepositMethod`,
 * ADR 0068): written beside the "not recorded" marker with who said it and when, never over it; the deposit is counted under that method from then on.
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const { code, action, deposit, condition, deductions, withheld, note, via } = (body ?? {}) as Record<
    string,
    unknown
  >;
  if (typeof code !== "string" || code.trim() === "")
    return NextResponse.json({ error: "code is required." }, { status: 400 });
  if (action !== "take" && action !== "return" && action !== "state_method")
    return NextResponse.json({ error: 'action must be "take", "return" or "state_method".' }, { status: 400 });

  const venueId = await getVenueIdForBookingCode(code);
  if (venueId === null) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  const denied = denyBookingVenue(admin, venueId);
  if (denied) return denied;

  if (action === "state_method") {
    if (!COUNTER_METHODS.includes(via as CounterMethod)) return NextResponse.json({ error: "via is cash, qr, transfer or card." }, { status: 400 });
    const stated = await asStaff(admin, () => stateDepositMethod(code, via));
    if (!stated.ok) return NextResponse.json({ error: stated.error }, { status: 409 });
    // Said once: a repeat of the same words writes nothing and logs nothing.
    if (stated.changed)
      await logAction(admin, {
        venueId,
        action: "hire.method_stated",
        bookingCode: stated.hire.bookingCode,
        detail: `${stated.hire.name}: the ${money(stated.hire.deposit)} deposit, taken before its method was recorded, was held by ${via as string}`,
      });
    return NextResponse.json({ hire: stated.hire, booking: stated.booking, changed: stated.changed === true });
  }

  if (action === "take") {
    if (deposit !== undefined && typeof deposit !== "number")
      return NextResponse.json({ error: "deposit must be a number." }, { status: 400 });
    if (via !== undefined && !COUNTER_METHODS.includes(via as CounterMethod))
      return NextResponse.json({ error: "via is cash, qr, transfer or card." }, { status: 400 });
    const result = await asStaff(admin, () => takeHire(code, deposit as number | undefined, via as CounterMethod | undefined));
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409 });
    await logAction(admin, {
      venueId,
      action: "hire.taken",
      bookingCode: result.hire.bookingCode,
      detail: `${result.hire.name}: kit handed out, ${money(result.hire.deposit)} deposit held${result.hire.depositVia ? ` (${result.hire.depositVia})` : ""}`,
    });
    return NextResponse.json({ hire: result.hire, booking: result.booking });
  }

  if (typeof condition !== "string" || !HIRE_CONDITIONS.includes(condition as HireCondition))
    return NextResponse.json({ error: "condition is required." }, { status: 400 });
  if (deductions !== undefined && !Array.isArray(deductions))
    return NextResponse.json({ error: "deductions must be a list of { reason, amount }." }, { status: 400 });
  if (withheld !== undefined && typeof withheld !== "number")
    return NextResponse.json({ error: "withheld must be a number." }, { status: 400 });
  if (note !== undefined && typeof note !== "string")
    return NextResponse.json({ error: "note must be text." }, { status: 400 });

  if (via !== undefined && !COUNTER_METHODS.includes(via as CounterMethod))
    return NextResponse.json({ error: "via is cash, qr, transfer or card." }, { status: 400 });
  const result = await asStaff(admin, () =>
    returnHire(code, {
      condition: condition as HireCondition,
      deductions: deductions as { reason: unknown; amount: unknown }[] | undefined,
      withheld: withheld as number | undefined,
      note: note as string | undefined,
      // How the deposit was held, for one whose method was not recorded at handover; what is kept is in the takings under it.
      via: via as CounterMethod | undefined,
    })
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409 });
  // Money kept back from a deposit is the venue's takings: who kept it, how much, and why.
  const kept = result.hire.withheld ?? 0;
  await logAction(admin, {
    venueId,
    action: "hire.returned",
    bookingCode: result.hire.bookingCode,
    detail: `${result.hire.name}: kit back (${result.hire.condition ?? condition}); ${
      kept > 0 ? `${money(kept)} of ${money(result.hire.deposit)} kept${result.hire.depositVia ?? via ? ` (${(result.hire.depositVia ?? via) as string})` : ""}` : `${money(result.hire.deposit)} deposit given back`
    }${result.hire.note ? `: ${result.hire.note}` : ""}`,
  });
  return NextResponse.json({ hire: result.hire, booking: result.booking });
}
