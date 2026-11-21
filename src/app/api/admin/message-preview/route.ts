import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { isLocale } from "@/lib/i18n";
import { messagePreviews } from "@/lib/notify";

export const dynamic = "force-dynamic";

/**
 * The confirmation, reminder and cancellation a customer of the venue would receive, in the language asked for, for a
 * sample booking (lib/notify.ts `messagePreviews`). It writes and sends nothing.
 */
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;

  const params = req.nextUrl.searchParams;
  const venueId = Number(params.get("venueId"));
  const locale = params.get("locale") ?? "en";
  if (!Number.isInteger(venueId) || venueId <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  if (!isLocale(locale)) return NextResponse.json({ error: "Choose one of the site's languages." }, { status: 400 });
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;

  const shown = await messagePreviews(venueId, locale);
  if (!shown) return NextResponse.json({ error: "Venue not found." }, { status: 404 });
  return NextResponse.json(shown);
}
