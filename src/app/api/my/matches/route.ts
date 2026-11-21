import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { myMatches } from "@/lib/my-matches";

export const dynamic = "force-dynamic";

/**
 * "Your matches" (lib/my-matches.ts): the signed-in account's tournament matches, box-league matches, ladder challenges and
 * team-league fixtures still to be played or settled, its own and those of people it acts for, soonest first, each with what
 * is waiting on it and a link to it.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  return NextResponse.json({ matches: await myMatches(user.id) });
}
