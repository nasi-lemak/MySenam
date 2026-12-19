"use client";

import { useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import type { GamePaymentWindow } from "@/lib/game-payment-window";
import { useUnsaved } from "./unsaved";
import { useStaffT } from "./StaffLanguage";
import { useAnnounce } from "./useAnnounce";
import { useStaffRole } from "./useStaffRole";

export function GamePaymentWindowEditor({ venueId }: { venueId: number }) {
  const t = useStaffT();
  const [policy, setPolicy] = useState<GamePaymentWindow | null>(null);
  const [saved, setSaved] = useState<GamePaymentWindow | null>(null);
  const [ready, setReady] = useState(false);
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
    setReady(false);
    setError(null);
    setNotice(null);
    void fetch("/api/admin/game-payment-window?venueId=" + venueId, { cache: "no-store" })
      .then(async res => {
        const data = await readJson(res);
        if (!res.ok || !data.policy) throw new Error(t.err(data, t("cxl.gameWindow.loadError")));
        if (live) {
          setPolicy(data.policy as GamePaymentWindow);
          setSaved(data.policy as GamePaymentWindow);
          setReady(data.ready === true);
        }
      }).catch(err => { if (live) setError(err instanceof Error ? err.message : t("cxl.gameWindow.loadError")); });
    return () => { live = false; };
  }, [venueId, t, manager]);

  const valid = !!policy && (policy.minutes === null || (Number.isInteger(policy.minutes) && policy.minutes >= 5 && policy.minutes <= 1440));
  const dirty = !!policy && !!saved && policy.minutes !== saved.minutes;
  // Not yet saved: asked about before a change of tab, venue or page throws it away (./unsaved.tsx).
  useUnsaved(dirty);

  async function save() {
    if (!policy || !dirty || !valid || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/game-payment-window", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, minutes: policy.minutes }),
      });
      const data = await readJson(res);
      if (!res.ok || !data.policy) throw new Error(t.err(data, t("cxl.gameWindow.saveError")));
      setPolicy(data.policy as GamePaymentWindow);
      setSaved(data.policy as GamePaymentWindow);
      setReady(data.ready === true);
      setNotice(t("c.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cxl.gameWindow.saveError"));
    } finally {
      setBusy(false);
    }
  }

  if (!manager) return null;
  return (
    <section className="mt-4 border-t border-slate-200 pt-4" aria-label={t("cxl.gameWindow.title")}>
      <h3 className="font-semibold">{t("cxl.gameWindow.title")}</h3>
      <p className="mt-1 text-xs text-slate-500">{t("cxl.gameWindow.intro")}</p>
      {!ready && <p className="mt-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900" role="status">{t("cxl.gameWindow.notReady")}</p>}
      {policy && (
        <>
          <label className="mt-3 flex items-center gap-2">
            <input type="checkbox" checked={policy.minutes !== null} disabled={busy}
              onChange={e => { setNotice(null); setPolicy({ minutes: e.target.checked ? 30 : null }); }} />
            {t("cxl.gameWindow.enable")}
          </label>
          <label className="mt-3 flex flex-wrap items-center gap-2">
            {t("cxl.gameWindow.minutes")}
            <input type="number" min={5} max={1440} step={1} className="w-24 rounded-md border border-slate-300 px-2 py-1 text-sm"
              disabled={busy || policy.minutes === null}
              value={policy.minutes === null || Number.isNaN(policy.minutes) ? "" : policy.minutes}
              onChange={e => { setNotice(null); setPolicy({ minutes: e.target.value === "" ? NaN : Number(e.target.value) }); }} />
          </label>
          <p className="mt-1 text-xs text-slate-500">{t("cxl.gameWindow.scope")}</p>
          <button type="button" disabled={busy || !dirty || !valid} onClick={() => void save()}
            className="mt-3 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{t("cxl.gameWindow.save")}</button>
        </>
      )}
      {error && <p className="mt-2 text-xs font-medium text-red-700">{error}</p>}
      {notice && <p className="mt-2 text-xs font-medium text-emerald-700">{notice}</p>}
    </section>
  );
}
