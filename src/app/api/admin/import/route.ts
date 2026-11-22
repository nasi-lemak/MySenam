import { NextRequest, NextResponse } from "next/server";
import { denyVenue, requireAdmin } from "@/lib/admin-auth";
import { jsonObject } from "@/lib/api";
import { linkingNotYetOpen } from "@/lib/customer-lookup";
import { isImportKind, runImport } from "@/lib/customer-import";
import { isBusy } from "@/lib/db";
import { rateLimitSubject } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * `{ venueId, kind, text, commit? }`: bring one kind of the venue's customers across (lib/customer-import.ts): `customers`,
 * `members`, `balances` or `weekly`, the rows pasted or read from a CSV file. Without `commit`, a preview: every row checked
 * and what it would make, nothing written (200). With it, the import: written all at once (201), or, where any row has a
 * problem, nothing written and the rows sent back (409). A manager's, at their own venue (lib/roles.ts); front desk is refused.
 */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  let body: Record<string, unknown>;
  try {
    body = (await jsonObject(req)) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const { venueId, kind, text, commit } = body;
  if (!Number.isInteger(venueId) || (venueId as number) <= 0) return NextResponse.json({ error: "venueId is required." }, { status: 400 });
  const denied = denyVenue(admin, venueId as number);
  if (denied) return denied;
  if (!isImportKind(kind)) return NextResponse.json({ error: "kind must be customers, members, balances or weekly." }, { status: 400 });
  if (typeof text !== "string") return NextResponse.json({ error: "text is the rows, as pasted or read from a CSV file." }, { status: 400 });
  // Each preview runs the whole import and rolls it back: a brake on a script asking it over and over.
  const limited = await rateLimitSubject("staffImport", `admin:${admin.id}`);
  if (limited) return limited;
  // Credit is held on an account found by its email, as the counter links a sale: not from a venue that is not live yet
  // on the marketplace, where a draft is a free sign-up (lib/customer-lookup.ts). Each credit row says so.
  const mayLinkAccounts = kind === "balances" && (await linkingNotYetOpen(admin)) === null;

  let result: Awaited<ReturnType<typeof runImport>>;
  try {
    result = await runImport({ venueId: venueId as number, kind, text, admin: { id: admin.id, name: admin.name }, commit: commit === true, mayLinkAccounts });
  } catch (err) {
    // Other work at the venue kept getting in the way, the transaction tried again and gave up: nothing was written.
    if (isBusy(err)) return NextResponse.json({ error: "The venue is busy. Nothing was imported: try again in a moment.", code: "BUSY" }, { status: 503 });
    throw err;
  }
  if ("ok" in result) return NextResponse.json(result, { status: 400 });
  return NextResponse.json(result, { status: result.committed ? 201 : commit === true ? 409 : 200 });
}
