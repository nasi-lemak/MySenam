import { NextRequest, NextResponse } from "next/server";
import { getSessionAdmin, isOwner, needsBranchChoice, type Admin } from "@/lib/admin-auth";
import { getDb } from "@/lib/db";
import { listVenues, listVenuesByIds } from "@/lib/store";
import { pruneIfDue } from "@/lib/privacy";
import { hasTwoFactor, twoFactorRequired, twoFactorStatus } from "@/lib/two-factor";
import { staffMay } from "@/lib/roles";
import { isMarketplace } from "@/lib/mode";

export const dynamic = "force-dynamic";

let lastFailedAt = 0;
async function houseKeep(): Promise<void> {
  if (Date.now() - lastFailedAt < 3_600_000) return;
  try {
    await pruneIfDue();
  } catch (err) {
    lastFailedAt = Date.now();
    console.error("[mysenam] applying the retention policy on a dashboard load failed:", err);
    try {
      const { raiseAlert } = await import("@/lib/alerts");
      await raiseAlert("scheduler:retention-failed", "Scheduled work failed: applying the retention policy", err instanceof Error ? err.stack ?? err.message : String(err));
    } catch {
      // The alert is a courtesy; the dashboard still opens.
    }
  }
}

/** The branches an account working at several holds, each with its name and the role there, for choosing (ADR 0092); empty otherwise. */
async function branchesOf(admin: Admin): Promise<{ venueId: number; name: string; role: "manager" | "desk" }[]> {
  const held = admin.heldBranches ?? [];
  if (held.length < 2) return [];
  const names = (await getDb()
    .prepare(`SELECT id, name FROM venues WHERE id IN (${held.map(() => "?").join(",")})`)
    .all(...held.map((b) => b.venueId))) as { id: number; name: string }[];
  return held.map((b) => ({ venueId: b.venueId, name: names.find((n) => n.id === b.venueId)?.name ?? "", role: b.role }));
}

export async function GET(req: NextRequest) {
  const admin = await getSessionAdmin(req);
  if (!admin) return NextResponse.json({ admin: null, venues: [] });

  // An account the install requires two-factor authentication of, before it has set it up, is told only that (its name and what to do): no
  // venues, and no housekeeping on its behalf. It is signed in to enrol and nothing else (lib/admin-auth.ts `requireAdmin`, ADR 0064).
  if (twoFactorRequired(admin) && !(await hasTwoFactor(admin.id)))
    return NextResponse.json({ admin, venues: [], twoFactor: await twoFactorStatus(admin), canManage: false, may: staffMay("desk") });

  // An account working at several branches is asked which first (lib/admin-auth.ts `requireAdmin`): its branches and
  // its role at each, and nothing else until it has chosen. Chosen, `admin` is as it works at that branch.
  const branches = await branchesOf(admin);
  if (needsBranchChoice(admin))
    return NextResponse.json({ admin, venues: [], branches, branchRequired: true, twoFactor: await twoFactorStatus(admin), canManage: false, may: staffMay("desk") });

  // Housekeeping, on the way past. There is no scheduler in this system, so
  // the retention policy applies itself the first time staff open the
  // dashboard each day — and a venue nobody opens is a venue accumulating
  // nothing either.
  // It must never be the reason a dashboard does not open: a failure is logged and the owners told, and the
  // heavy attempt is not repeated on every load (an hour apart at most, per process).
  await houseKeep();

  // Only the venues this admin may manage: every one for the platform owner,
  // and for anybody else their own, read on its own rather than picked out
  // of every venue there is.
  const venues = isOwner(admin) ? await listVenues() : await listVenuesByIds(admin.venueIds ?? []);
  // What the dashboard may offer this account, as lib/roles.ts answers it: `may` for each control it asks about.
  return NextResponse.json({
    admin,
    venues,
    branches,
    twoFactor: await twoFactorStatus(admin),
    canManage: admin.role !== "desk",
    courtFillEnabled: isMarketplace() && admin.role === "manager",
    may: staffMay(admin.role),
  });
}
