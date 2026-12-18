"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useStaffT } from "./StaffLanguage";
import { useAnnounce } from "./useAnnounce";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useRecruitmentClock, recruitmentMinutesLeft } from "@/components/useRecruitmentClock";
import { readJson } from "@/lib/read-response";
import { shortDate } from "@/lib/region";
import { formatHour } from "@/lib/time";
import type { VenueRecruitmentQueue, RecruitmentRequestView } from "@/lib/group-plan-recruitment-view";
import type { StaffPhrase } from "@/lib/staff-i18n";
import "@/lib/phrases/account";

/** Mounted only for a manager when the existing authenticated settings
 * response confirms admissions are open or this venue has existing history. */
export function RecruitmentQueue({ venueId }: { venueId: number }) {
  return <RecruitmentQueueForVenue key={venueId} venueId={venueId} />;
}

function RecruitmentQueueForVenue({ venueId }: { venueId: number }) {
  const t = useStaffT();
  const now = useRecruitmentClock();
  const [confirmDialog, ask] = useConfirm();
  const [queue, setQueue] = useState<(VenueRecruitmentQueue & { acceptingNewRequests: boolean }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<StaffPhrase | null>(null);
  const [notice, setNotice] = useState<StaffPhrase | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  // What a decision did, or why it was refused, said to a screen reader too.
  useAnnounce(error ? t(error) : notice ? t(notice) : null);
  const running = useRef(false);
  const confirming = useRef(false);
  const alive = useRef(true);

  const read = useCallback(async () => {
    const response = await fetch(`/api/admin/recruitment-requests?venueId=${venueId}`, { cache: "no-store" });
    const data = await readJson(response);
    if (!alive.current) return false;
    if (!response.ok || !Array.isArray(data?.requests)) {
      // Never keep actionable private rows after a failed/stale scope read.
      setQueue(null);
      if ([401, 403, 404].includes(response.status)) setUnavailable(true);
      return false;
    }
    const requests = (data.requests as RecruitmentRequestView[]).filter(r => r.venueId === venueId && (r.state === "pending" || r.state === "held"));
    setQueue({ requests, pendingLimit: data.pendingLimit, acceptingNewRequests: data.acceptingNewRequests === true });
    setUnavailable(false);
    return true;
  }, [venueId]);

  const refresh = useCallback(async (silent = false) => {
    if (!alive.current || running.current || confirming.current) return;
    running.current = true;
    setBusy(true);
    if (!silent) { setError(null); setNotice(null); }
    try {
      if (!(await read()) && alive.current) setError("recruit.queueLoadError");
      else if (alive.current) setError(null);
    } catch {
      if (alive.current) { setQueue(null); setError("recruit.queueLoadError"); }
    } finally {
      running.current = false;
      if (alive.current) setBusy(false);
    }
  }, [read]);

  useEffect(() => {
    alive.current = true;
    void refresh();
    return () => { alive.current = false; };
  }, [refresh]);
  useEffect(() => {
    if (unavailable) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh(true);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [refresh, unavailable]);

  const slot = (r: RecruitmentRequestView) => `${shortDate(r.date, t.locale, true)} · ${formatHour(r.startMin / 60, t.locale)} – ${formatHour(r.endMin / 60, t.locale)}`;

  async function decide(row: RecruitmentRequestView, action: "approve" | "end") {
    if (running.current || confirming.current || unavailable || !alive.current || row.venueId !== venueId) return;
    if (action === "approve" && !queue?.acceptingNewRequests) return;
    const held = row.state === "held";
    const title = action === "approve" ? "recruit.approve" : held ? "recruit.release" : "recruit.decline";
    const explanation = action === "approve" ? "recruit.approveConfirm" : held ? "recruit.releaseConfirm" : "recruit.declineConfirm";
    // Freeze the exact visible court/interval and decision, not whoever is
    // first in a changing queue. The server checks the pending/held state.
    confirming.current = true;
    const confirmed = await ask({ title: t(title), body: <div className="space-y-2">
      <p className="font-medium">{row.courtName} · {slot(row)}</p>
      <p>{t(explanation, { n: row.minutes })}</p>
    </div>, confirmLabel: t(title), cancelLabel: t("c.neverMind"), tone: action === "end" ? "danger" : "primary" });
    confirming.current = false;
    if (!confirmed) return;
    if (!alive.current || running.current || unavailable) return;
    if (action === "approve" && row.requestExpiresAtMs <= Date.now()) { void refresh(); return; }
    running.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/recruitment-requests", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, requestId: row.requestId, action, ...(action === "end" ? { expectedState: row.state } : {}) }) });
      const data = await readJson(res);
      if (!alive.current) return;
      if (res.ok && data?.ok === true) {
        setNotice(action === "approve" ? "recruit.approved" : data.state === "alreadyEnded" ? "recruit.alreadyEnded" : held ? "recruit.released" : "recruit.declined");
      } else {
        setError(res.status === 429 ? "recruit.rate" : "recruit.decisionError");
      }
      if (!(await read()) && alive.current) setError("recruit.queueLoadError");
    } catch {
      if (alive.current) { setQueue(null); setError("recruit.queueLoadError"); }
    } finally {
      running.current = false;
      if (alive.current) setBusy(false);
    }
  }

  const rows = queue?.requests ?? [];
  return <section aria-label={t("recruit.queue")} className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-white p-4">
    {confirmDialog}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">{t("recruit.queue")}</h3>
      <Button variant="quiet" size="sm" disabled={busy} onClick={() => void refresh()}>{t("recruit.refresh")}</Button>
    </div>
    {queue && <>
      {!queue.acceptingNewRequests && <p role="status" className="text-sm text-amber-800">{t("recruit.admissionsPaused")}</p>}
      <p className="text-sm text-slate-600">{t("recruit.queueCount", { pending: rows.filter(r => r.state === "pending").length, max: queue.pendingLimit, active: rows.filter(r => r.state === "held").length })}</p>
      {rows.length === 0 ? <p className="text-sm text-slate-600">{t("recruit.empty")}</p> :
        <ul className="divide-y divide-slate-200">
          {rows.map(row => {
            const held = row.state === "held";
            const remaining = recruitmentMinutesLeft(held ? row.grantExpiresAtMs : row.requestExpiresAtMs, now);
            return <li key={row.requestId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 flex-1 space-y-1 text-sm">
                <p className="font-medium">{row.courtName} · {slot(row)}</p>
                <p className="text-slate-600">{t(held ? "recruit.held" : "recruit.pending", { n: row.minutes })}</p>
                {remaining !== null && <p className="text-xs font-medium text-amber-800">{t(remaining === 0 ? "recruit.expired" : "recruit.minutesLeft", { n: remaining })}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                {!held && queue.acceptingNewRequests && <Button size="sm" disabled={busy || remaining === 0} onClick={() => void decide(row, "approve")}>{t("recruit.approve")}</Button>}
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void decide(row, "end")}>{t(held ? "recruit.release" : "recruit.decline")}</Button>
              </div>
            </li>;
          })}
        </ul>}
    </>}
    {!queue && busy && <p role="status" className="text-sm">{t("recruit.loading")}</p>}
    {notice && <p role="status" className="text-sm text-emerald-700">{t(notice)}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{t(error)}</p>}
  </section>;
}
