import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { entryCodeQr, entryCodeStatus, makeEntryCode, showOrMakeEntryCode } from "@/lib/entry-codes";

export const dynamic = "force-dynamic";

/** The code opens doors: not kept by anything in between. */
const PRIVATE = { "Cache-Control": "private, no-store" };

async function signedIn(req: NextRequest) {
  return (await getSessionUser(req)) ?? NextResponse.json({ error: "Please sign in." }, { status: 401 });
}

/**
 * The signed-in account's personal entry code (lib/entry-codes.ts, ADR 0090): `offered` (somewhere its doors take it),
 * `venues` (where), `on` and `madeAt`. Never the code itself: that is asked for by `POST`.
 */
export async function GET(req: NextRequest) {
  const user = await signedIn(req);
  if (user instanceof NextResponse) return user;
  return NextResponse.json(await entryCodeStatus(user.id), { headers: PRIVATE });
}

/**
 * The account's code to show (`code`, and `qr`, an SVG of it), made on first asking; `{ new: true }` makes a new one, and the
 * old one stops at once. Refused (403, `ENTRY_CODE_NOT_OFFERED`) where no venue's door takes it for this account.
 */
export async function POST(req: NextRequest) {
  const user = await signedIn(req);
  if (user instanceof NextResponse) return user;
  const body = ((await req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
  const status = await entryCodeStatus(user.id);
  if (!status.offered)
    return NextResponse.json({ error: "No venue's door takes an entry code for you yet.", code: "ENTRY_CODE_NOT_OFFERED" }, { status: 403, headers: PRIVATE });
  const code = body.new === true ? await makeEntryCode(user.id) : await showOrMakeEntryCode(user.id);
  return NextResponse.json({ code, qr: await entryCodeQr(code), ...(await entryCodeStatus(user.id)) }, { headers: PRIVATE });
}
