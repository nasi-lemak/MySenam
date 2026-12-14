import { NextRequest, NextResponse } from "next/server";
import { readJsonObject } from "@/lib/api";
import { getSessionUser } from "@/lib/auth";
import { recoverGroupPlan } from "@/lib/group-plan-recovery";
import { rateLimitSubject } from "@/lib/rate-limit";
import { storefrontForRequest } from "@/lib/storefront";

type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store" };

export async function POST(req: NextRequest, { params }: Context) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Sign in." }, { status: 401, headers });
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
    return NextResponse.json({ error: "Expected JSON." }, { status: 415, headers });
  const limited = await rateLimitSubject("planCreate", `recover:${user.id}`);
  if (limited) return limited;
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const { option, dates, revision } = body;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 || revision >= 2147483647)
    return NextResponse.json({ error: "Choose a current revision." }, { status: 400, headers });
  let selection: number | string[];
  if (dates !== undefined && option === undefined && Array.isArray(dates) && dates.length >= 2 && dates.length <= 3 &&
      dates.every((date): date is string => typeof date === "string")) selection = dates;
  else if (dates === undefined && typeof option === "number" && Number.isInteger(option) && option >= 0 && option <= 2)
    selection = option;
  else return NextResponse.json({ error: "Choose one original date or two to three fresh dates." }, { status: 400, headers });
  const { id } = await params;
  if (!(await recoverGroupPlan(id, user.id, selection, revision, (await storefrontForRequest(req))?.venueIds)))
    return NextResponse.json({ error: "This plan cannot be restarted. Check the previous booking and refresh." }, { status: 409, headers });
  return NextResponse.json({ ok: true }, { headers });
}
