import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { createGroupPlan, readPlanInput } from "@/lib/group-plans";
import { rateLimitSubject } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Sign in to create a plan." }, { status: 401 });
  const limit = await rateLimitSubject("planCreate", String(user.id));
  if (limit) return limit;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const input = readPlanInput(body);
  if (!input) return NextResponse.json({ error: "Choose two or three different dates and valid search details." }, { status: 400 });
  const id = await createGroupPlan(user.id, input);
  return NextResponse.json({ path: `/plan/${id}` }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
