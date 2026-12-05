import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { pastCompetitions } from "@/lib/past-competitions";

export const dynamic = "force-dynamic";

/**
 * "Past competitions" (lib/past-competitions.ts): the tournaments, box-league seasons and team leagues the signed-in account
 * played in, or entered somebody it acts for in, that are over, the latest first, each with how it ended and its results page.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  return NextResponse.json({ competitions: await pastCompetitions(user.id) }, { headers: { "Cache-Control": "private, no-store" } });
}
