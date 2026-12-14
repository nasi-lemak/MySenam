import { NextRequest, NextResponse } from "next/server";
import { apiCaller } from "@/lib/api-keys";
import { entryCheck } from "@/lib/entry-devices";

export const dynamic = "force-dynamic";

/**
 * A venue's own door, turnstile or gate asking whether a person may enter now (ADR 0090; keys made *For a door or turnstile*
 * only, lib/entry-devices.ts): `{ credential, door?, record? }` → `{ allow, reason, until?, name?, recorded? }`. No customer's
 * number, email or full name is ever in the answer. `no-store`: an answer is for this moment.
 */
export async function POST(req: NextRequest) {
  const caller = await apiCaller(req, "entry");
  if (caller instanceof NextResponse) return caller;
  let body: Record<string, unknown>;
  try {
    body = ((await req.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (typeof body.credential !== "string" || body.credential.trim() === "" || body.credential.length > 512)
    return NextResponse.json({ error: "credential is required: the entry code or the booking's QR code as scanned." }, { status: 400 });
  if (body.record !== undefined && typeof body.record !== "boolean") return NextResponse.json({ error: "record is true or false." }, { status: 400 });
  const answer = await entryCheck({ venueId: caller.venueId, keyId: caller.keyId, credential: body.credential, door: body.door, boundDoor: caller.entryCourtId, record: body.record });
  return NextResponse.json(answer, { headers: { "Cache-Control": "no-store" } });
}
