"use client";

import { readJson } from "@/lib/read-response";
import { useEffect, useState } from "react";
import type { GameWithdrawalPreference } from "@/lib/game-withdrawal-cutoff";
import { useUnsaved } from "./unsaved";
import { useStaffT } from "./StaffLanguage";
import { useAnnounce } from "./useAnnounce";
import { useStaffRole } from "./useStaffRole";

export function GameWithdrawalCutoffEditor({ venueId }: { venueId: number }) {
  const t = useStaffT();
  const [policy, setPolicy] = useState<GameWithdrawalPreference | null>(null);
  const [saved, setSaved] = useState<GameWithdrawalPreference | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useAnnounce(error);
  useAnnounce(notice);

  // A manager's setting: the desk is not shown it, and nothing is asked of the server for them (the route refuses the desk).
  const manager = useStaffRole()?.role === "manager";
  useEffect(() => {
    if (!manager) return;
    let live = true;
    setPolicy(null);
    setSaved(null);
    setError(null);
    setNotice(null);
    void fetch("/api/admin/game-withdrawal-cutoff?venueId=" + venueId, { cache: "no-store" })
      .then(async res => {
        const data = await readJson(res);
        if (!res.ok || !data.policy) throw new Error(t.err(data, t("cxl.gameCutoff.loadError")));
        if (live) {
          setPolicy(data.policy as GameWithdrawalPreference);
          setSaved(data.policy as GameWithdrawalPreference);
        }
      })
      .catch(err => { if (live) setError(err instanceof Error ? err.message : t("cxl.gameCutoff.loadError")); });
    return () => { live = false; };
  }, [venueId, t, manager]);

  const valid = !!policy && (policy.cutoffMinutes === null ||
    (Number.isInteger(policy.cutoffMinutes) && policy.cutoffMinutes >= 15 && policy.cutoffMinutes <= 10080));
  const dirty = !!policy && !!saved && policy.cutoffMinutes !== saved.cutoffMinutes;
  // Not yet saved: asked about before a change of tab, venue or page throws it away (./unsaved.tsx).
  useUnsaved(dirty);

  async function save() {
    if (!policy || !valid || !dirty || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/game-withdrawal-cutoff", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, cutoffMinutes: policy.cutoffMinutes }),
      });
      const data = await readJson(res);
      if (!res.ok || !data.policy) throw new Error(t.err(data, t("cxl.gameCutoff.saveError")));
      setPolicy(data.policy as GameWithdrawalPreference);
      setSaved(data.policy as GameWithdrawalPreference);
      setNotice(t("c.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cxl.gameCutoff.saveError"));
    } finally {
      setBusy(false);
    }
  }

  if (!manager) return null;
  return (
    <section className="mt-4 border-t border-slate-200 pt-4" aria-label={t("cxl.gameCutoff.title")}>
      <h3 className="font-semibold">{t("cxl.gameCutoff.title")}</h3>
      <p className="mt-1 text-xs text-slate-500">{t("cxl.gameCutoff.intro")}</p>
      <p className="mt-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900" role="status">{t("cxl.gameCutoff.inactive")}</p>
      {policy && <>
        <label className="mt-3 flex items-center gap-2">
          <input type="checkbox" checked={policy.cutoffMinutes !== null} disabled={busy}
            onChange={e => { setNotice(null); setPolicy({ cutoffMinutes: e.target.checked ? 120 : null }); }} />
          {t("cxl.gameCutoff.enable")}
        </label>
        <label className="mt-3 flex flex-wrap items-center gap-2">
          {t("cxl.gameCutoff.minutes")}
          <input type="number" min={15} max={10080} step={1} disabled={busy || policy.cutoffMinutes === null}
            value={policy.cutoffMinutes === null || Number.isNaN(policy.cutoffMinutes) ? "" : policy.cutoffMinutes}
            onChange={e => { setNotice(null); setPolicy({ cutoffMinutes: e.target.value === "" ? NaN : Number(e.target.value) }); }}
            className="w-24 rounded-md border border-slate-300 px-2 py-1 text-sm" />
        </label>
        <button type="button" disabled={busy || !valid || !dirty} onClick={() => void save()}
          className="mt-3 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{t("cxl.gameCutoff.save")}</button>
      </>}
      {error && <p className="mt-2 text-xs font-medium text-red-700">{error}</p>}
      {notice && <p className="mt-2 text-xs font-medium text-emerald-700">{notice}</p>}
    </section>
  );
}
