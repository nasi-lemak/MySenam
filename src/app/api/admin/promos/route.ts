import { isActivity } from "@/lib/activities";
import { NextRequest, NextResponse } from "next/server";
import { canAccessVenue, denyVenue, requireAdmin } from "@/lib/admin-auth";
import { createPromoCode, listPromoCodes } from "@/lib/store";
import { discountStacking } from "@/lib/discounts";
import { MAX_HOURS_PER_BOOKING, PromoKind, Sport } from "@/lib/types";
import { logAction } from "@/lib/activity";
import { clockOf } from "@/lib/interval";
import { getDb } from "@/lib/db";
import { setAsideNames } from "@/lib/promo-names";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;

  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  if (!Number.isInteger(venueId) || venueId <= 0)
    return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;

  // With the venue's rule on a concession and a code together (lib/discounts.ts), the other branches of its business
  // this member of staff manages, which a new code may also cover, and the codes migration 0413 set aside here or at a
  // branch its own codes name (lib/promo-names.ts).
  return NextResponse.json({
    promos: await listPromoCodes(venueId),
    stacking: await discountStacking(venueId),
    branches: (await otherBranches(venueId)).filter((b) => canAccessVenue(admin, b.id)),
    setAside: await setAsideNames(venueId),
  });
}

/** The business's other branches, by name. */
async function otherBranches(venueId: number): Promise<{ id: number; name: string }[]> {
  return (await getDb()
    .prepare("SELECT id, name FROM venues WHERE business_id IS NOT NULL AND business_id = (SELECT business_id FROM venues WHERE id = ?) AND id <> ? ORDER BY name, id")
    .all(venueId, venueId)) as { id: number; name: string }[];
}

export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const input = (body ?? {}) as Record<string, unknown>;

  const venueId = input.venueId;
  if (!Number.isInteger(venueId) || (venueId as number) <= 0)
    return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId as number);
  if (denied) return denied;

  for (const field of ["code", "description", "validFrom", "validTo"] as const) {
    if (typeof input[field] !== "string" || (input[field] as string).trim() === "")
      return NextResponse.json({ error: `A valid ${field} is required.` }, { status: 400 });
  }
  if (input.kind !== "percent" && input.kind !== "amount")
    return NextResponse.json({ error: "kind must be percent or amount." }, { status: 400 });
  if (!Number.isInteger(input.value) || (input.value as number) < 1)
    return NextResponse.json({ error: "A discount above zero is required." }, { status: 400 });
  if (input.minHours !== undefined && input.minHours !== null &&
      (!Number.isInteger(input.minHours) || (input.minHours as number) < 1 ||
       (input.minHours as number) > MAX_HOURS_PER_BOOKING))
    return NextResponse.json(
      { error: `minHours must be 1–${MAX_HOURS_PER_BOOKING}.` },
      { status: 400 }
    );

  let sport: Sport | null = null;
  if (input.sport !== undefined && input.sport !== null && input.sport !== "") {
    if (!(await isActivity(input.sport)))
      return NextResponse.json({ error: "Unknown sport." }, { status: 400 });
    sport = input.sport as Sport;
  }

  // Other branches of the business, each one this member of staff manages (lib/store.ts checks they are the business's).
  if (input.branchIds !== undefined && input.branchIds !== null && (!Array.isArray(input.branchIds) || input.branchIds.length > 50 || !input.branchIds.every((b) => Number.isInteger(b) && b > 0)))
    return NextResponse.json({ error: "branchIds must be a list of venue ids." }, { status: 400 });
  const branchIds = (input.branchIds ?? []) as number[];
  for (const b of branchIds) {
    const deniedThere = denyVenue(admin, b);
    if (deniedThere) return deniedThere;
  }

  const result = await createPromoCode({
    venueId: venueId as number,
    code: input.code as string,
    description: input.description as string,
    kind: input.kind as PromoKind,
    value: input.value as number,
    sport,
    minHours: (input.minHours as number) ?? 1,
    validFrom: input.validFrom as string,
    validTo: input.validTo as string,
    maxUses: Number.isInteger(input.maxUses) ? (input.maxUses as number) : null,
    maxPerCustomer: Number.isInteger(input.maxPerCustomer) ? (input.maxPerCustomer as number) : null,
    // May go with a concession price, where the venue allows discounts together.
    combinable: input.combinable === true,
    // An off-peak code: weekdays (0 Sunday) and minutes of the day, in the venue's time; checked in lib/store.ts.
    days: (input.days ?? null) as number[] | null,
    fromMin: (input.fromMin ?? null) as number | null,
    untilMin: (input.untilMin ?? null) as number | null,
    // Only for a customer's first booking in the code's scope (docs/features/pricing.md#first-time-codes).
    firstTime: input.firstTime === true,
    branchIds,
    adminId: admin.id,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  await logAction(admin, {
    venueId: result.promo.venueId,
    action: "promo.created",
    detail: `${result.promo.code}${result.promo.combinable ? ", goes with a concession price" : ""}${promoWindowText(result.promo)}${
      result.promo.firstTime ? ", first booking only" : ""
    }${(result.promo.branches ?? []).length > 0 ? `, also at ${result.promo.branches!.map((b) => b.name).join(", ")}` : ""}${
      typeof input.copiedFrom === "string" && input.copiedFrom.trim() !== "" ? `, copied from ${input.copiedFrom.trim().slice(0, 20)}` : ""
    }` });
  return NextResponse.json({ promo: result.promo }, { status: 201 });
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The weekdays and hours an off-peak code is limited to, for the activity log. */
function promoWindowText(p: { days?: number[] | null; fromMin?: number | null; untilMin?: number | null }): string {
  const days = p.days && p.days.length > 0 ? p.days.map((d) => DAY_NAMES[d]).join(" ") : "";
  const hours = p.fromMin != null && p.untilMin != null ? `${clockOf(p.fromMin)}–${clockOf(p.untilMin)}` : "";
  return days || hours ? `, only ${[days, hours].filter(Boolean).join(" ")}` : "";
}
