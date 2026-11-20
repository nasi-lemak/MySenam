import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { lastBuyerFor, requestEInvoice } from "@/lib/myinvois";
import { rateLimit } from "@/lib/rate-limit";
import { receiptFor } from "@/lib/receipts";

export const dynamic = "force-dynamic";

/**
 * `{ ref, t, name, tin, idType, idNumber, sst?, email, phone, addressLine, city, postcode, stateCode }`
 * → an LHDN e-invoice made out to the customer for this receipt, sent at once
 * (lib/myinvois.ts). The receipt's signed link is the proof they hold it.
 */
export async function POST(req: NextRequest) {
  const limited = await rateLimit(req, "bookingLookup");
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.ref !== "string" || typeof body.t !== "string")
    return NextResponse.json({ error: "ref and t are required." }, { status: 400 });
  const made = await requestEInvoice(body.ref, body.t, {
    name: body.name,
    tin: body.tin,
    idType: body.idType,
    idNumber: body.idNumber,
    sst: body.sst,
    email: body.email,
    phone: body.phone,
    addressLine: body.addressLine,
    city: body.city,
    postcode: body.postcode,
    stateCode: body.stateCode,
  }, (await getSessionUser(req))?.id ?? null);
  if (!made.ok) {
    const code = "code" in made ? made.code : undefined;
    return NextResponse.json(
      { error: made.error, code, vars: "vars" in made ? made.vars : undefined },
      { status: code === "EINVOICE_NO_RECEIPT" ? 404 : code ? 409 : 400 }
    );
  }
  return NextResponse.json({ einvoice: made.einvoice });
}

/**
 * `?ref&t` → what to start the e-invoice form with, for whoever holds this
 * receipt's signed link: `contact` (name, email, phone) from the signed-in
 * account, or else the receipt's own customer name; and `last`, the buyer
 * details this account gave for its own last e-invoice (lib/myinvois.ts
 * `lastBuyerFor`), null when signed out or never asked. Never anybody else's.
 */
export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "bookingLookup");
  if (limited) return limited;
  const ref = req.nextUrl.searchParams.get("ref");
  const token = req.nextUrl.searchParams.get("t");
  if (!ref || !token) return NextResponse.json({ error: "ref and t are required." }, { status: 400 });
  const receipt = await receiptFor(ref, token);
  if (!receipt) return NextResponse.json({ error: "No such receipt." }, { status: 404 });
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ contact: { name: receipt.customer, email: "", phone: "" }, last: null });
  const last = await lastBuyerFor(user.id);
  return NextResponse.json({
    contact: { name: user.name, email: user.email, phone: user.phone },
    last: last && {
      name: last.name,
      tin: last.tin,
      idType: last.idType,
      idNumber: last.idNumber,
      sst: last.sst ?? "",
      email: last.email,
      phone: last.phone,
      addressLine: last.addressLine,
      city: last.city,
      postcode: last.postcode,
      stateCode: last.stateCode,
    },
  });
}
