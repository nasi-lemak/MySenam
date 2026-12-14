import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { readJsonObject } from "@/lib/api";
import { setPlanFollow } from "@/lib/group-plan-notices";
import { rateLimitSubject } from "@/lib/rate-limit";
import { storefrontForRequest } from "@/lib/storefront";

type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

export async function POST(req: NextRequest, { params }: Context) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Sign in." }, { status: 401, headers });
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    return NextResponse.json({ error: "Expected JSON." }, { status: 415, headers });
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  if (typeof body.on !== "boolean") return NextResponse.json({ error: "Choose a notification preference." }, { status: 400, headers });
  // Stopping the emails is never refused by a limit; only starting them is counted.
  if (body.on) {
    const limited = await rateLimitSubject("planCreate", `follow:${user.id}`);
    if (limited) return limited;
  }
  const { id } = await params;
  if (!(await setPlanFollow(id, user.id, body.on, (await storefrontForRequest(req))?.venueIds)))
    return NextResponse.json({ error: "Notifications unavailable." }, { status: 409, headers });
  return NextResponse.json({ ok: true }, { headers });
}
