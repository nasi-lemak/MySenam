import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { accountSummary } from "@/lib/account-summary";

export const dynamic = "force-dynamic";

/**
 * The account page's first screen in one answer (lib/account-summary.ts): who is signed in, the account's bookings,
 * the headlines of its money and family sections, and its agenda (lib/agenda.ts). The page draws it on the server and reads it again here after
 * a change (a cancellation), so nothing on it waits on another request first. The account's alone: never cached.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  return NextResponse.json(await accountSummary(user), { headers: { "Cache-Control": "private, no-store" } });
}
