import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { changeAccountName } from "@/lib/account-name";
import { jsonObject } from "@/lib/api";
import { rateLimitSubject } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * `{ name }`: the signed-in account's name, changed (lib/account-name.ts). Only the account's own: bookings and receipts
 * keep the name they were made with.
 */
export async function PATCH(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  let body: Record<string, unknown>;
  try {
    body = (await jsonObject(req)) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const limited = await rateLimitSubject("accountName", String(user.id));
  if (limited) return limited;
  const changed = await changeAccountName(user.id, body.name);
  if (!changed.ok) return NextResponse.json(changed, { status: 400 });
  return NextResponse.json({ name: changed.name });
}
