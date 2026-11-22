import { NextRequest, NextResponse } from "next/server";
import { matchFeed, userForMatchFeed } from "@/lib/match-feed";

export const dynamic = "force-dynamic";

/** Never kept by anything in between: what an account's matches are, and the names of the people it acts for. */
const PRIVATE = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };

/**
 * A customer account's *Your matches* as an iCalendar feed, for its own calendar apps (lib/match-feed.ts). The token
 * is the only key: an unknown, stopped or lapsed one gets the same 404, and nothing else.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token.replace(/\.ics$/, "");
  const userId = await userForMatchFeed(token);
  if (userId === null) return NextResponse.json({ error: "Not found." }, { status: 404, headers: PRIVATE });
  return new NextResponse(await matchFeed(userId), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="matches.ics"', ...PRIVATE },
  });
}
