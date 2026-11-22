import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { tickOutbox } from "@/lib/notify";
import { rateLimit, rateLimitSubject } from "@/lib/rate-limit";
import { createSupportCase } from "@/lib/support";

export const dynamic = "force-dynamic";

/**
 * `{ topic, bookingCode?, message, email, locale? }`: a customer reporting a problem to the platform's operator, signed in or
 * not (lib/support.ts). Answered `{ ok, ref }`; the person is emailed that it arrived.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  // A field no person sees: a form that fills it in is a script. Answered as if it went, so the script learns nothing.
  if (typeof body.website === "string" && body.website !== "") return NextResponse.json({ ok: true, ref: null }, { status: 201 });
  const limited = await rateLimit(req, "supportCase");
  if (limited) return limited;
  // Each case emails the address given: a few an hour for one address, from anywhere.
  if (typeof body.email === "string" && body.email.trim() !== "") {
    const tooMany = await rateLimitSubject("supportCaseEmail", body.email);
    if (tooMany) return tooMany;
  }
  const user = await getSessionUser(req);
  const done = await createSupportCase(body, { userId: user?.id ?? null, locale: body.locale });
  if (!done.ok) return NextResponse.json({ error: done.error, code: done.code }, { status: 400 });
  await tickOutbox();
  return NextResponse.json({ ok: true, ref: done.case.ref }, { status: 201 });
}
