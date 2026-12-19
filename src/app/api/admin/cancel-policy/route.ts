import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { cancelPolicy, setCancelPolicy } from "@/lib/cancel-policy";
import { logFromRequest } from "@/lib/activity";
import { gatewayFor, offeredGateways } from "@/lib/gateways";
import { venueAccount } from "@/lib/payments";

export const dynamic = "force-dynamic";

async function venueOf(req: NextRequest, raw: unknown) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const venueId = Number(raw);
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  return denyVenue(admin, venueId) ?? venueId;
}

/**
 * The gateway the venue has connected, or else those the install lets it connect (lib/gateways), by whether they refund
 * through their own API: the settings offer "refund it straight away" only through one that does, and say which leave it to
 * staff (B316).
 */
async function refundGateways(venueId: number): Promise<{ through: string[]; byHand: string[] }> {
  const account = await venueAccount(venueId);
  const connected = account ? gatewayFor(account.provider) : null;
  const usable = connected ? [connected] : offeredGateways();
  return { through: usable.filter((g) => g.refund).map((g) => g.name), byHand: usable.filter((g) => !g.refund).map((g) => g.name) };
}

/** `?venueId` → what a late cancellation or a no-show costs at the venue, and which gateways it can use refund on their own. */
export async function GET(req: NextRequest) {
  const venueId = await venueOf(req, req.nextUrl.searchParams.get("venueId"));
  if (venueId instanceof NextResponse) return venueId;
  return NextResponse.json({ policy: await cancelPolicy(venueId), refunds: await refundGateways(venueId) });
}

/** `{ venueId, lateKeep, giveBack, strikeLimit, strikeDays, onlineRefunds }`; null turns lateKeep and strikeLimit off; giveBack left out stays as it is. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  const venueId = await venueOf(req, body.venueId);
  if (venueId instanceof NextResponse) return venueId;
  const result = await setCancelPolicy(venueId, body);
  if (!result.ok) return NextResponse.json(result, { status: 400 });
  const p = result.policy;
  await logFromRequest(req, {
    venueId,
    action: "settings.changed",
    detail: `Late cancelling: ${p.lateKeep === null ? (p.giveBack ? "off, but a court may be given back (nothing refunded)" : "off") : `keep ${p.lateKeep}%`}; strikes: ${
      p.strikeLimit === null ? "off" : `${p.strikeLimit} in ${p.strikeDays} days`
    }; online refunds: ${p.onlineRefunds}`,
  });
  return NextResponse.json({ policy: p });
}
