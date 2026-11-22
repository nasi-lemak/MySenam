import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { matchFeedStatus, matchFeedToken, matchFeedUrl, showOrMakeMatchFeed, stopMatchFeed } from "@/lib/match-feed";

export const dynamic = "force-dynamic";

/** The address is the feed's only key: not kept by anything in between. */
const PRIVATE = { "Cache-Control": "private, no-store" };

async function signedIn(req: NextRequest) {
  return (await getSessionUser(req)) ?? NextResponse.json({ error: "Please sign in." }, { status: 401 });
}

/**
 * The signed-in account's calendar feed of *Your matches* (lib/match-feed.ts): `on`, `madeAt`, `expiresAt`, `lapsed`,
 * and the address to subscribe to (`url`), null when there is none, it lapsed, or it cannot be shown again.
 */
export async function GET(req: NextRequest) {
  const user = await signedIn(req);
  if (user instanceof NextResponse) return user;
  const token = await matchFeedToken(user.id);
  return NextResponse.json({ url: token ? matchFeedUrl(token) : null, ...(await matchFeedStatus(user.id)) }, { headers: PRIVATE });
}

/** The account's live address, or a new one where it has none it can be shown; good for a year from when it was made. */
export async function POST(req: NextRequest) {
  const user = await signedIn(req);
  if (user instanceof NextResponse) return user;
  const made = await showOrMakeMatchFeed(user.id);
  return NextResponse.json({ url: matchFeedUrl(made.token), ...made.status }, { headers: PRIVATE });
}

/** Stops the account's address; a new one can be made. */
export async function DELETE(req: NextRequest) {
  const user = await signedIn(req);
  if (user instanceof NextResponse) return user;
  await stopMatchFeed(user.id);
  return NextResponse.json({ url: null, ...(await matchFeedStatus(user.id)) }, { headers: PRIVATE });
}
