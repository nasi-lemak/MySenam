"use client";

import { readJson } from "@/lib/read-response";
import { useEffect, useState } from "react";
import type { ReschedulePolicy } from "@/lib/reschedule-policy";
import { useUnsaved } from "./unsaved";
import { useStaffT } from "./StaffLanguage";
import { useAnnounce } from "./useAnnounce";
import { RescheduleObservations } from "./RescheduleObservations";

export function ReschedulePolicyEditor({ venueId }: { venueId: number }) {
  const t = useStaffT();
  const [policy, setPolicy] = useState<ReschedulePolicy | null>(null);
  const [saved, setSaved] = useState<ReschedulePolicy | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useAnnounce(error);
  useAnnounce(notice);

  useEffect(() => {
    let live = true;
    void fetch("/api/admin/reschedule-policy?venueId=" + venueId, { cache: "no-store" })
      .then(async (res) => {
        const data = await readJson(res);
        if (!res.ok) throw new Error(t.err(data, t("cxl.rescheduleLoad")));
        if (live) {
          setPolicy(data.policy as ReschedulePolicy);
          setSaved(data.policy as ReschedulePolicy);
        }
      })
      .catch((err) => { if (live) setError(err instanceof Error ? err.message : t("cxl.rescheduleLoad")); });
    return () => { live = false; };
  }, [venueId, t]);

  async function save() {
    if (!policy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/reschedule-policy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, ...policy }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("cxl.couldNotSave")));
      setPolicy(data.policy as ReschedulePolicy);
      setSaved(data.policy as ReschedulePolicy);
      setNotice(t("c.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cxl.couldNotSave"));
    } finally {
      setBusy(false);
    }
  }

  const dirty = !!policy && (policy.maxCustomerChanges !== saved?.maxCustomerChanges || policy.maxPostponementDays !== saved?.maxPostponementDays || (policy.minNoticeHours ?? null) !== (saved?.minNoticeHours ?? null) || !!policy.keepPromoWindow !== !!saved?.keepPromoWindow || (policy.feeCents ?? 0) !== (saved?.feeCents ?? 0) || (policy.freeChanges ?? 0) !== (saved?.freeChanges ?? 0));
  // Not yet saved: asked about before a change of tab, venue or page throws it away (./unsaved.tsx).
  useUnsaved(dirty);
  const valid = (n: number | null, max: number) => n === null || (Number.isInteger(n) && n >= 0 && n <= max);
  const invalid = !!policy && (!valid(policy.maxCustomerChanges, 20) || !valid(policy.maxPostponementDays, 365) || !valid(policy.minNoticeHours ?? null, 168) || !valid(policy.feeCents ?? 0, 100000) || !valid(policy.freeChanges ?? 0, 20));
  const input = "w-20 rounded-md border border-slate-300 px-2 py-1 text-sm disabled:opacity-50";

  return (
    <section className="mt-4 border-t border-slate-200 pt-4" aria-label={t("cxl.rescheduleTitle")}>
      <h3 className="font-semibold">{t("cxl.rescheduleTitle")}</h3>
      <p className="mt-1 text-xs text-slate-500">{t("cxl.rescheduleIntro")}</p>
      {policy && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={policy.maxCustomerChanges !== null} disabled={busy}
                onChange={(e) => { setNotice(null); setPolicy({ ...policy, maxCustomerChanges: e.target.checked ? 2 : null }); }} />
              {t("cxl.rescheduleCount")}
            </label>
            <input type="number" min={0} max={20} step={1} aria-label={t("cxl.rescheduleCountValue")}
              disabled={busy || policy.maxCustomerChanges === null} value={policy.maxCustomerChanges === null || Number.isNaN(policy.maxCustomerChanges) ? "" : policy.maxCustomerChanges}
              onChange={(e) => { setNotice(null); setPolicy({ ...policy, maxCustomerChanges: e.target.value === "" ? NaN : Number(e.target.value) }); }}
              className={input} />
          </div>
          <p className="mt-1 text-xs text-slate-500">{t("cxl.rescheduleCountNote")}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={policy.maxPostponementDays !== null} disabled={busy}
                onChange={(e) => { setNotice(null); setPolicy({ ...policy, maxPostponementDays: e.target.checked ? 30 : null }); }} />
              {t("cxl.rescheduleDays")}
            </label>
            <input type="number" min={0} max={365} step={1} aria-label={t("cxl.rescheduleDaysValue")}
              disabled={busy || policy.maxPostponementDays === null} value={policy.maxPostponementDays === null || Number.isNaN(policy.maxPostponementDays) ? "" : policy.maxPostponementDays}
              onChange={(e) => { setNotice(null); setPolicy({ ...policy, maxPostponementDays: e.target.value === "" ? NaN : Number(e.target.value) }); }}
              className={input} />
          </div>
          <p className="mt-1 text-xs text-slate-500">{t("cxl.rescheduleDaysNote")}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={policy.minNoticeHours != null} disabled={busy}
                onChange={(e) => { setNotice(null); setPolicy({ ...policy, minNoticeHours: e.target.checked ? 24 : null }); }} />
              {t("cxl.rescheduleNotice")}
            </label>
            <input type="number" min={0} max={168} step={1} aria-label={t("cxl.rescheduleNoticeValue")}
              disabled={busy || policy.minNoticeHours == null} value={policy.minNoticeHours == null || Number.isNaN(policy.minNoticeHours) ? "" : policy.minNoticeHours}
              onChange={(e) => { setNotice(null); setPolicy({ ...policy, minNoticeHours: e.target.value === "" ? NaN : Number(e.target.value) }); }}
              className={input} />
          </div>
          <p className="mt-1 text-xs text-slate-500">{t("cxl.rescheduleNoticeNote")}</p>
          <label className="mt-3 flex items-center gap-2">
            <input type="checkbox" checked={!!policy.keepPromoWindow} disabled={busy}
              onChange={(e) => { setNotice(null); setPolicy({ ...policy, keepPromoWindow: e.target.checked }); }} />
            {t("cxl.reschedulePromoWindow")}
          </label>
          <p className="mt-1 text-xs text-slate-500">{t("cxl.reschedulePromoWindowNote")}</p>
          <label className="mt-3 flex flex-wrap items-center gap-2">
            {t("cxl.rescheduleFeeAmount")}
            <input type="number" min={0} max={1000} step={0.01} className={input} disabled={busy}
              value={Number.isNaN(policy.feeCents ?? 0) ? "" : (policy.feeCents ?? 0) / 100}
              onChange={(e) => { setNotice(null); setPolicy({ ...policy, feeCents: e.target.value === "" ? NaN : Math.round(Number(e.target.value) * 100), freeChanges: policy.freeChanges ?? 0 }); }} />
          </label>
          <label className="mt-2 flex flex-wrap items-center gap-2">
            {t("cxl.rescheduleFeeFree")}
            <input type="number" min={0} max={20} step={1} className={input} disabled={busy || !policy.feeCents}
              value={Number.isNaN(policy.freeChanges ?? 0) ? "" : policy.freeChanges ?? 0}
              onChange={(e) => { setNotice(null); setPolicy({ ...policy, feeCents: policy.feeCents ?? 0, freeChanges: e.target.value === "" ? NaN : Number(e.target.value) }); }} />
          </label>
          <p className="mt-1 text-xs text-slate-500">{t("cxl.rescheduleFeeNote")}</p>
          <button type="button" disabled={busy} onClick={() => { setNotice(null); setPolicy({ ...policy, maxCustomerChanges: 2, maxPostponementDays: 30 }); }}
            className="mt-3 mr-3 text-xs font-medium text-brand-700 underline">
            {t("cxl.rescheduleRecommended")}
          </button>
          <button type="button" disabled={busy || !dirty || invalid} onClick={() => void save()}
            className="mt-3 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
            {t("cxl.rescheduleSave")}
          </button>
          {invalid && <p className="mt-2 text-xs font-medium text-red-700">{t("cxl.rescheduleInvalid")}</p>}
        </>
      )}
      {error && <p className="mt-2 text-xs font-medium text-red-700">{error}</p>}
      {notice && <p className="mt-2 text-xs text-emerald-700">{notice}</p>}
      <RescheduleObservations key={venueId} venueId={venueId} />
    </section>
  );
}
