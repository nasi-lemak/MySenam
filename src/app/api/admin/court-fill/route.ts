import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, denyVenue } from "@/lib/admin-auth";
import { rateLimitSubject } from "@/lib/rate-limit";
import { readJsonObject } from "@/lib/api";
import { releaseExpiredHolds } from "@/lib/holds";
import { approveFillOffer, courtFillOffers, courtFillReport } from "@/lib/court-fill";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers });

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
  const limited = await rateLimitSubject("planVote", "court-fill-read:" + admin.id);
  if (limited) return limited;
  await releaseExpiredHolds();
  const report = await courtFillReport(admin, venueId, sport, date);
  if (!report) return json({ error: "Choose a listed public venue, sport and date in the next seven days." }, 400);
  return json({ ...report, offers: await courtFillOffers(admin, venueId, sport, date) });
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
  const limited = await rateLimitSubject("planCreate", "court-fill-approve:" + admin.id);
  if (limited) return limited;
  const result = await approveFillOffer(admin, { venueId, sport, date, startMin, percent, expectedTotal });
  return result ? json(result, 201) : json({ error: "The opportunity changed, is not off-peak, or already has an offer." }, 409);
}
