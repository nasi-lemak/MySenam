import { NextRequest, NextResponse } from "next/server";
import { accessCodeFor, findBooking } from "@/lib/store";
import { managementRequired, mayManageBooking } from "@/lib/booking-management";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * Let a customer into an unmanned resource.
 *
 * POST rather than GET: this is not a read. It writes a reveal to the log and
 * checks the customer in, and it should never land in a browser history, a
 * proxy log or a shared link.
 */
export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const { code, phone, token } = (body ?? {}) as Record<string, unknown>;
  if (typeof code !== "string" || code.trim() === "" || typeof phone !== "string" || phone.trim() === "")
    return NextResponse.json({ error: "code and phone are required." }, { status: 400 });

  const limited = await rateLimit(req, "accessCode");
  if (limited) return limited;

  // A door code is for the booking's own link or account, never for its code and phone alone (S38).
  const booking = await findBooking(code, phone);
  if (booking && !(await mayManageBooking(req, booking, token))) return managementRequired();
  const result = await accessCodeFor(code, phone);
  if (result === null)
    return NextResponse.json(
      { error: "Booking not found. Check the code and phone number." },
      { status: 404 }
    );
  if (!result.ok)
    // A refusal with a code (a membership that no longer covers the session) is said in the customer's language from it.
    return NextResponse.json({ error: result.message, reason: result.reason, ...(result.code ? { code: result.code, vars: result.vars } : {}) }, { status: 409 });

  return NextResponse.json(result, {
    // A door code has no business in any cache between here and the customer.
    headers: { "Cache-Control": "no-store" },
  });
}
