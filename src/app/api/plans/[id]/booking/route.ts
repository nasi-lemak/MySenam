import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { linkGroupBooking } from "@/lib/group-plan-booking";
import { rateLimitSubject } from "@/lib/rate-limit";
import { storefrontForRequest } from "@/lib/storefront";
import { readJsonObject } from "@/lib/api";

type Context = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Context) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Sign in." }, { status: 401 });
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    return NextResponse.json({ error: "Expected JSON." }, { status: 415 });
  const limited = await rateLimitSubject("planCreate", `booking:${user.id}`);
  if (limited) return limited;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const revision = body.revision ?? 0;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 || revision > 2147483647)
    return NextResponse.json({ error: "Invalid revision." }, { status: 400 });
  const { id } = await params;
  if (!(await linkGroupBooking(id, user.id, (await storefrontForRequest(req))?.venueIds, revision)))
    return NextResponse.json({ error: "No matching confirmed booking could be shared." }, { status: 409 });
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
}
