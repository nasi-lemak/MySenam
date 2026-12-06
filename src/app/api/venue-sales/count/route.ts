import { NextRequest, NextResponse } from "next/server";
import { isMarketplace } from "@/lib/mode";
import { POLICIES, checkRateLimit, clientAddress } from "@/lib/rate-limit";
import { countSalesEvent, declinedCounting, isSalesCount } from "@/lib/venue-sales-counts";

export const dynamic = "force-dynamic";

/** Longer than any event and subject on the list together; anything longer is not one. */
const MAX_BODY = 200;

const done = () => new NextResponse(null, { status: 204 });

/**
 * `{ event, subject }`: one count from the venue sales pages (components/fit/SalesCount.tsx; ADR 0100), added to
 * today's total for that event and subject. Anything not on the list (lib/venue-sales-events.ts) is a 400.
 *
 * It reads no cookie and sets none, and keeps nothing about who sent it: a browser that asks not to be tracked
 * (`Sec-GPC: 1`, `DNT: 1`) or a request another site made is answered the same and not counted. The address is
 * held only in this process's memory, for the rate limit's ten minutes.
 */
export async function POST(req: NextRequest) {
  if (!isMarketplace()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const header = (name: string) => req.headers.get(name);
  if (declinedCounting(header)) return done();
  const site = header("sec-fetch-site");
  if (site && site !== "same-origin") return done();

  const text = await req.text().catch(() => "");
  let body: Record<string, unknown> | null = null;
  if (text.length <= MAX_BODY) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
    } catch {
      body = null;
    }
  }
  if (!body || !isSalesCount(body.event, body.subject)) return NextResponse.json({ error: "Not something these pages count." }, { status: 400 });

  // In memory whatever MYSENAM_RATE_LIMITS says: the shared limits would write the address to the database.
  const limit = checkRateLimit(`salesCount:${clientAddress(req)}`, POLICIES.salesCount);
  if (!limit.allowed) return NextResponse.json({ error: "Too many." }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });

  await countSalesEvent(body.event, body.subject as string);
  return done();
}
