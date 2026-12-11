"use client";

import { useCallback, useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import type { FreezeRequest } from "@/lib/membership-freezes";
import { useStaffT } from "./StaffLanguage";
import { ManagerOnly } from "./StaffMay";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { announce } from "@/components/ui/Announcer";
import { useAnnounce } from "./useAnnounce";

/**
 * Members' requests to freeze their membership, at this venue (lib/membership-freezes.ts;
 * docs/features/pricing.md#a-member-asks-to-freeze-their-membership): those waiting, oldest first, with the dates, whose it
 * is, who asked and their reason; a manager approves (the suspension is applied as *Suspend* does) or declines with a reason
 * the member is told. Front desk reads them. Below, those decided or withdrawn in the past 30 days.
 */
export function MembershipFreezeQueue({ venueId, onDecided }: { venueId: number; onDecided?: () => void }) {
  const t = useStaffT();
  const [queue, setQueue] = useState<{ open: FreezeRequest[]; recent: FreezeRequest[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [declining, setDeclining] = useState<number | null>(null);
  const [why, setWhy] = useState("");
  useAnnounce(error);
  const [confirmDialog, ask] = useConfirm();

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/membership-freezes?venueId=${venueId}`, { cache: "no-store" });
    if (!res.ok) return;
    setQueue(await readJson(res));
  }, [venueId]);
  useEffect(() => {
    load();
  }, [load]);

  async function decide(r: FreezeRequest, decision: "approve" | "decline") {
    if (
      decision === "approve" &&
      !(await ask({
        title: t("frz.cr.approveConfirm", { code: r.membershipCode, from: r.from, until: r.until }),
        body: t("frz.cr.approveBody"),
        confirmLabel: t("frz.cr.approve"),
        cancelLabel: t("c.neverMind"),
      }))
    )
      return;
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/admin/membership-freezes/${r.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, ...(decision === "decline" ? { reason: why } : {}) }),
    });
    const data = await readJson(res).catch(() => ({}));
    if (!res.ok) return setError(t.err(data, t("frz.cr.failed")));
    const said = decision === "approve" ? t("frz.cr.approved", { from: r.from, until: r.until }) : t("frz.cr.declined");
    setNotice(said);
    announce(said);
    setDeclining(null);
    setWhy("");
    await load();
    onDecided?.();
  }

  if (!queue || (queue.open.length === 0 && queue.recent.length === 0 && !notice)) return null;
  const line = (r: FreezeRequest) => t("frz.cr.line", { code: r.membershipCode, holder: r.holderName, from: r.from, until: r.until, days: r.days });
  return (
    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/50 p-4" data-testid="freeze-queue">
      {confirmDialog}
      <h3 className="font-semibold">{t("frz.cr.title")}</h3>
      <p className="mt-0.5 text-sm text-slate-600">{t("frz.cr.intro")}</p>
      {error && <p className="mt-2 text-sm font-medium text-red-700">{error}</p>}
      {notice && <p className="mt-2 text-sm font-medium text-emerald-700">{notice}</p>}
      {queue.open.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">{t("frz.cr.none")}</p>
      ) : (
        <ul className="mt-2 divide-y divide-amber-100 text-sm">
          {queue.open.map((r) => (
            <li key={r.id} className="py-2">
              <div className="font-medium">{line(r)}</div>
              <div className="text-xs text-slate-600">
                {[
                  r.holderParticipantName ? t("frz.cr.forChild", { name: r.holderParticipantName }) : null,
                  r.requestedBy ? t(r.requestedAs === "guardian" ? "frz.cr.askedByGuardian" : "frz.cr.askedBy", { name: r.requestedBy }) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
              {r.reason && <div className="text-xs text-slate-700">{t("frz.cr.reason", { reason: r.reason })}</div>}
              <ManagerOnly may="membershipFreezeDecide">
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => decide(r, "approve")} className="rounded-md bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700">
                    {t("frz.cr.approve")}
                  </button>
                  {declining === r.id ? (
                    <>
                      <input
                        aria-label={t("frz.cr.declineReason")}
                        placeholder={t("frz.cr.declineReason")}
                        value={why}
                        onChange={(e) => setWhy(e.target.value)}
                        className="w-64 rounded border border-slate-300 px-2 py-1 text-xs"
                      />
                      <button type="button" onClick={() => decide(r, "decline")} className="rounded-md border border-red-300 px-3 py-1 text-xs font-semibold text-red-700">
                        {t("frz.cr.decline")}
                      </button>
                    </>
                  ) : (
                    <button type="button" onClick={() => setDeclining(r.id)} className="rounded-md border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700">
                      {t("frz.cr.decline")}
                    </button>
                  )}
                </div>
              </ManagerOnly>
            </li>
          ))}
        </ul>
      )}
      {queue.recent.length > 0 && (
        <details className="mt-2 text-xs text-slate-600">
          <summary className="cursor-pointer">{t("frz.cr.recent")}</summary>
          <ul className="mt-1 space-y-0.5">
            {queue.recent.map((r) => (
              <li key={r.id}>
                {line(r)} ·{" "}
                {r.status === "approved"
                  ? t("frz.cr.statusApproved", { name: r.decidedBy ?? "" })
                  : r.status === "declined"
                    ? t("frz.cr.statusDeclined", { name: r.decidedBy ?? "", reason: r.declineReason ?? "" })
                    : t("frz.cr.statusWithdrawn")}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
