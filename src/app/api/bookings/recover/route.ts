import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api";
import { sendLinkAgain } from "@/lib/booking-recovery";
import { PRIVATE_ANSWER } from "@/lib/booking-phone";
import { currentLocale } from "@/lib/locale";
import { tickOutbox } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * `{code, phone}` → `{ok: true}`, always the same: the booking's own link, sent again to the address already on the booking
 * where it has one and is under its allowance (lib/booking-recovery.ts `sendLinkAgain`), never to an address in the request.
 * The reply never says whether anything was sent, nor carries the link or the address.
 */
export async function POST(req: NextRequest) {
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const { code, phone } = body;
  if (typeof code !== "string" || !code.trim() || code.length > 40 ||
      typeof phone !== "string" || !phone.trim() || phone.length > 30)
    return NextResponse.json({ error: "code and phone are required." }, { status: 400, headers: PRIVATE_ANSWER });
  const limited = (await rateLimit(req, "bookingLookup")) ?? (await rateLimit(req, "bookingRecovery"));
  if (limited) return limited;
  await sendLinkAgain(code, phone, await currentLocale());
  await tickOutbox();
  return NextResponse.json({ ok: true }, { headers: PRIVATE_ANSWER });
}
