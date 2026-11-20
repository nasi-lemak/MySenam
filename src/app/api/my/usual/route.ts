import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { storefrontForRequest } from "@/lib/storefront";
import { usualFor, usualOptions } from "@/lib/usual";

export const dynamic = "force-dynamic";

/**
 * The signed-in account's usual places (lib/usual.ts), each with the next
 * free times near its usual one: `{ usual: [{ ...Usual, options }] }`. On a
 * storefront, only its venues. Private to the account, never cached.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401, headers });
  const venueIds = (await storefrontForRequest(req))?.venueIds;
  const places = await usualFor(user.id, { venueIds });
  const usual = [];
  for (const u of places) usual.push({ ...u, options: await usualOptions(u) });
  return NextResponse.json({ usual }, { headers });
}
