import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, denyVenue } from "@/lib/admin-auth";
import { rateLimitSubject } from "@/lib/rate-limit";
import { readJsonObject } from "@/lib/api";
import { releaseExpiredHolds } from "@/lib/holds";
import { approveFillOffer, courtFillOffers, courtFillReport, saveFillSettings, type FillRefusal } from "@/lib/court-fill";
import { readFillSettings } from "@/lib/court-fill-capacity";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers });

/** What a refused approval tells the manager (the panel says it in the staff language by `code`). */
const REFUSED: Record<FillRefusal, string> = {
  percent: "That discount is above this venue's limit for these offers.",
  taken: "No court is free for that time any more.",
  offered: "That time already has an offer.",
  peak: "That time is now at peak rates on a court that could take it.",
  lastMinute: "A last-minute price applies to that time, and a code does not come off it.",
  soon: "That time starts too soon for an offer, by this venue's own limit.",
  noPrice: "That time has no price to take a discount from.",
  priceChanged: "The price of that time has changed since the scan.",
};

export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  if (admin.role !== "manager") return json({ error: "Manager only." }, 403);
  const q = req.nextUrl.searchParams;
  const venueId = Number(q.get("venueId"));
  const sport = q.get("sport") ?? "";
  const date = q.get("date") ?? "";
  if (!Number.isSafeInteger(venueId) || venueId <= 0) return json({ error: "Choose a venue." }, 400);
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  const limited = await rateLimitSubject("courtFillRead", `admin:${admin.id}`);
  if (limited) return limited;
  await releaseExpiredHolds();
  // The demand band has a daily allowance of its own, per venue (ADR 0113): past it the hours are still read.
  const withDemand = (await rateLimitSubject("courtFillDemand", `venue:${venueId}`)) === null;
  const report = await courtFillReport(admin, venueId, sport, date, withDemand);
  if (!report) return json({ error: "Choose a listed public venue, sport and date in the next seven days." }, 400);
  const history = await courtFillOffers(admin, venueId, sport, date);
  return json({ ...report, offers: history.offers, totals: history.totals });
}

export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  if (admin.role !== "manager") return json({ error: "Manager only." }, 403);
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") return json({ error: "Expected JSON." }, 415);
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const { venueId, sport, date, startMin, percent, expectedTotal, confirmed } = body;
  if (typeof venueId !== "number" || !Number.isSafeInteger(venueId) || venueId <= 0 || typeof sport !== "string" || typeof date !== "string" ||
      typeof startMin !== "number" || typeof percent !== "number" || typeof expectedTotal !== "number" || confirmed !== true) return json({ error: "Review and approve a valid offer." }, 400);
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  const limited = await rateLimitSubject("courtFillApprove", `admin:${admin.id}`);
  if (limited) return limited;
  const result = await approveFillOffer(admin, { venueId, sport, date, startMin, percent, expectedTotal });
  if (!result) return json({ error: "Choose a listed public venue, sport, date in the next seven days and an hour on the hour." }, 400);
  if (!result.ok) return json({ error: REFUSED[result.reason], code: result.reason, ...(result.total !== undefined ? { total: result.total } : {}), ...(result.maxPercent !== undefined ? { maxPercent: result.maxPercent } : {}) }, 409);
  return json({ code: result.code, maxUses: result.maxUses, endMin: result.endMin }, 201);
}

/** The venue's own limits for its offers: `{ venueId, maxPercent, maxUses, leadHours }`, inside the system's bounds. */
export async function PUT(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  if (admin.role !== "manager") return json({ error: "Manager only." }, 403);
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") return json({ error: "Expected JSON." }, 415);
  const body = await readJsonObject(req);
  if (body instanceof NextResponse) return body;
  const venueId = body.venueId;
  if (typeof venueId !== "number" || !Number.isSafeInteger(venueId) || venueId <= 0) return json({ error: "Choose a venue." }, 400);
  const denied = denyVenue(admin, venueId);
  if (denied) return denied;
  const limited = await rateLimitSubject("courtFillSettings", `admin:${admin.id}`);
  if (limited) return limited;
  const read = readFillSettings(body);
  if (!read.ok) return json({ error: "A limit is outside what the system allows.", field: read.field }, 400);
  if (!await saveFillSettings(admin, venueId, read.settings)) return json({ error: "Fill My Empty Courts is for a marketplace venue's managers." }, 403);
  return json({ settings: read.settings });
}
