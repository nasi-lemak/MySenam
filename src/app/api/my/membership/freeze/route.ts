import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { askToFreeze, freezableFor, withdrawFreeze } from "@/lib/membership-freezes";
import { rateLimit } from "@/lib/rate-limit";
import { tickOutbox } from "@/lib/notify";

export const dynamic = "force-dynamic";

/**
 * The memberships the signed-in account may ask to freeze (its own, or a child's own it is a live guardian of), each with
 * the shortest and longest freeze it may ask for and its open request, or the last one closed in the past 30 days
 * (lib/membership-freezes.ts; docs/features/pricing.md#a-member-asks-to-freeze-their-membership).
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  return NextResponse.json({ memberships: await freezableFor(user.id) }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * `{ membershipId, from, until, reason? }`: ask the venue to freeze it for those days (the first tomorrow or later, 7 to 90
 * days or its plan's limits; one open request per membership). `201 {request}`; refused with why (`FRZ_*`).
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const limited = await rateLimit(req, "booking", "membership-freeze");
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const asked = await askToFreeze(user.id, body ?? {});
  if (!asked.ok) return NextResponse.json({ error: asked.error, code: asked.code, vars: asked.vars }, { status: asked.status });
  await tickOutbox();
  return NextResponse.json({ request: asked.request }, { status: 201 });
}

/** `?id=`: withdraw an open request before the venue decides it. */
export async function DELETE(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const done = await withdrawFreeze(user.id, Number(req.nextUrl.searchParams.get("id")));
  if (!done.ok) return NextResponse.json({ error: done.error, code: done.code, vars: done.vars }, { status: done.status });
  return NextResponse.json({ request: done.request });
}
