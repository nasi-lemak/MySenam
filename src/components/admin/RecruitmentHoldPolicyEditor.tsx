"use client";

import { useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import { DEFAULT_RECRUITMENT_HOLD_POLICY, RECRUITMENT_HOLD_LIMITS, readRecruitmentHoldPolicy } from "@/lib/recruitment-hold-policy";
import { useStaffT } from "./StaffLanguage";
import { useAnnounce } from "./useAnnounce";
import "@/lib/phrases/account";

/** Closed by default, so an inactive future feature adds no requests to the ordinary payment dashboard. */
export function RecruitmentHoldPolicySection({ venueId, ready = false, recovery = false }: { venueId: number; ready?: boolean; recovery?: boolean }) {
  const t = useStaffT();
  const [opened, setOpened] = useState(false);
  return (
    <details className="mt-4 rounded-xl border border-slate-200 bg-white p-4 text-sm"
      onToggle={e => { if (e.currentTarget.open) setOpened(true); }}>
      <summary className="cursor-pointer font-semibold">{t(ready || recovery ? "hold.recruitLiveTitle" : "hold.recruitTitle")}</summary>
      {opened && <RecruitmentHoldPolicyEditor venueId={venueId} recovery={recovery} />}
    </details>
  );
}

/** Deliberately not a live hold switch. This gathers a venue's proposed limits for a separate rollout review. */
export function RecruitmentHoldPolicyEditor({ venueId, recovery = false }: { venueId: number; recovery?: boolean }) {
  const t = useStaffT();
  const l = RECRUITMENT_HOLD_LIMITS;
  const [loadedVenue, setLoadedVenue] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  const [proposed, setProposed] = useState(false);
  const [minutes, setMinutes] = useState("60");
  const [active, setActive] = useState("1");
  const [resale, setResale] = useState("120");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(false);
  const [error, setError] = useState(false);
  useAnnounce(error ? t("hold.recruitError") : null);
  useAnnounce(notice ? t(ready ? "hold.recruitLiveSaved" : "hold.recruitSaved") : null);

  useEffect(() => {
    let cancelled = false;
    setLoadedVenue(null);
    setReady(false);
    setNotice(false);
    setBusy(false);
    setError(false);
    void (async () => {
      try {
        const res = await fetch(`/api/admin/recruitment-hold-policy?venueId=${venueId}`, { cache: "no-store" });
        const data = await readJson(res);
        const policy = data.policy && readRecruitmentHoldPolicy(data.policy);
        if (!res.ok || !policy || typeof data.ready !== "boolean") throw new Error();
        if (cancelled) return;
        setReady(data.ready);
        setProposed(policy.minutes !== null);
        setMinutes(String(policy.minutes ?? 60));
        setActive(String(policy.maxActive));
        setResale(String(policy.resaleMinutes));
        setLoadedVenue(venueId);
      } catch {
        if (!cancelled) setError(true);
      }
    })();
    return () => { cancelled = true; };
  }, [venueId]);

  // Opting out must remain possible even if a hidden numeric field had an invalid draft.
  const planned = proposed ? readRecruitmentHoldPolicy({
    minutes: Number(minutes), maxActive: Number(active), resaleMinutes: Number(resale),
  }) : { ...DEFAULT_RECRUITMENT_HOLD_POLICY };
  async function save() {
    if (loadedVenue !== venueId || !planned || busy) return;
    setBusy(true);
    setNotice(false);
    setError(false);
    try {
      const res = await fetch("/api/admin/recruitment-hold-policy", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, ...planned }),
      });
      const data = await readJson(res);
      if (!res.ok || !data.policy || typeof data.ready !== "boolean") throw new Error();
      setReady(data.ready);
      if (!proposed) {
        setMinutes("60");
        setActive(String(DEFAULT_RECRUITMENT_HOLD_POLICY.maxActive));
        setResale(String(DEFAULT_RECRUITMENT_HOLD_POLICY.resaleMinutes));
      }
      setNotice(true);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  const readyToEdit = loadedVenue === venueId;
  return (
    <section aria-label={t(ready ? "hold.recruitLiveTitle" : "hold.recruitTitle")} className="mt-3 text-sm">
      {!ready && <p className="mt-1 font-medium text-amber-700">{t(recovery ? "recruit.admissionsPaused" : "hold.recruitInactive")}</p>}
      <p className="mt-1 text-slate-600">{t(ready || recovery ? "hold.recruitLiveExplain" : "hold.recruitExplain")}</p>
      {readyToEdit && (
        <>
          <label className="mt-3 block">
            <input type="checkbox" checked={proposed} disabled={busy} onChange={e => { setProposed(e.target.checked); setNotice(false); }} />
            {" "}{t(ready ? "hold.recruitLivePlan" : "hold.recruitPlan")}
          </label>
          {proposed && (
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <label className="block">
                {t("hold.recruitDuration")}
                <input type="number" min={l.minMinutes} max={l.maxMinutes} step={1} value={minutes} disabled={busy}
                  onChange={e => { setMinutes(e.target.value); setNotice(false); }}
                  className="mt-1 block w-full rounded-md border border-slate-300 p-2" />
              </label>
              <label className="block">
                {t("hold.recruitMaxActive")}
                <input type="number" min={l.minActive} max={l.maxActive} step={1} value={active} disabled={busy}
                  onChange={e => { setActive(e.target.value); setNotice(false); }}
                  className="mt-1 block w-full rounded-md border border-slate-300 p-2" />
              </label>
              <label className="block">
                {t("hold.recruitResale")}
                <input type="number" min={l.minResaleMinutes} max={l.maxResaleMinutes} step={1} value={resale} disabled={busy}
                  onChange={e => { setResale(e.target.value); setNotice(false); }}
                  className="mt-1 block w-full rounded-md border border-slate-300 p-2" />
              </label>
            </div>
          )}
          <p className="mt-2 text-xs text-slate-600">{t(ready ? "hold.recruitLiveRules" : "hold.recruitRules")}</p>
          <button type="button" disabled={!planned || busy} onClick={() => void save()}
            className="mt-3 rounded-md border border-slate-300 px-3 py-2 font-semibold disabled:opacity-50">
            {t("hold.recruitSave")}
          </button>
        </>
      )}
      {error && <p role="alert" className="mt-2 text-red-700">{t("hold.recruitError")}</p>}
      {notice && <p role="status" className="mt-2 text-emerald-700">{t(ready ? "hold.recruitLiveSaved" : "hold.recruitSaved")}</p>}
    </section>
  );
}
