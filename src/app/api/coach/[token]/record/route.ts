import { NextRequest, NextResponse } from "next/server";
import { coachOwed, coachPastSessions, monthOf } from "@/lib/coach-record";
import { coachForToken } from "@/lib/coach-schedule";
import { rateLimit } from "@/lib/rate-limit";
import { todayISO } from "@/lib/time";

export const dynamic = "force-dynamic";

/**
 * `GET [?month=YYYY-MM]` → a coach's own look back, at the private link the venue gave them (lib/coach-record.ts): their lessons and
 * classes of the last 60 days with how each register stands (counts, no names), and what they are owed for the month (this month on the
 * venue's clock unless one is asked), from the manager's coach report's own calculation, their own row and lessons only.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const limited = await rateLimit(req, "official", "coach-record");
  if (limited) return limited;
  const found = await coachForToken((await params).token);
  if (!found) return NextResponse.json({ error: "This link is no longer in use." }, { status: 404 });
  const today = todayISO(found.zone);
  const asked = req.nextUrl.searchParams.get("month");
  const month = asked === null ? today.slice(0, 7) : monthOf(asked);
  if (!month) return NextResponse.json({ error: "month is YYYY-MM." }, { status: 400 });
  return NextResponse.json(
    { past: await coachPastSessions(found.coach.id, today), owed: await coachOwed(found.coach, month) },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
