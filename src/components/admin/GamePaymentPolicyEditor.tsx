"use client";

import { useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import type { GamePaymentPolicy } from "@/lib/game-payment-policy";
import { useUnsaved } from "./unsaved";
import { useStaffT } from "./StaffLanguage";
import { useAnnounce } from "./useAnnounce";
import { useStaffRole } from "./useStaffRole";

export function GamePaymentPolicyEditor({ venueId }: { venueId: number }) {
  const t = useStaffT();
  const [policy, setPolicy] = useState<GamePaymentPolicy | null>(null);
  const [saved, setSaved] = useState<GamePaymentPolicy | null>(null);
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
    void fetch("/api/admin/game-payment-policy?venueId=" + venueId, { cache: "no-store" })
      .then(async res => {
        const data = await readJson(res);
        if (!res.ok || !data.policy) throw new Error(t.err(data, t("cxl.gamePayment.loadError")));
        if (live) {
          setPolicy(data.policy as GamePaymentPolicy);
          setSaved(data.policy as GamePaymentPolicy);
        }
      }).catch(err => { if (live) setError(err instanceof Error ? err.message : t("cxl.gamePayment.loadError")); });
    return () => { live = false; };
  }, [venueId, t, manager]);

  const valid = !!policy && Number.isInteger(policy.minHostDepositPercent) && policy.minHostDepositPercent >= 0 && policy.minHostDepositPercent <= 99;
  const dirty = !!policy && !!saved && (policy.allowPaidGames !== saved.allowPaidGames || policy.requireOnlinePayments !== saved.requireOnlinePayments || policy.minHostDepositPercent !== saved.minHostDepositPercent);
  // Not yet saved: asked about before a change of tab, venue or page throws it away (./unsaved.tsx).
  useUnsaved(dirty);

  async function save() {
    if (!policy || !dirty || !valid || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/game-payment-policy", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, ...policy }),
      });
      const data = await readJson(res);
      if (!res.ok || !data.policy) throw new Error(t.err(data, t("cxl.gamePayment.saveError")));
      setPolicy(data.policy as GamePaymentPolicy);
      setSaved(data.policy as GamePaymentPolicy);
      setNotice(t("c.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cxl.gamePayment.saveError"));
    } finally {
      setBusy(false);
    }
  }

  if (!manager) return null;
  return (
    <section className="mt-4 border-t border-slate-200 pt-4" aria-label={t("cxl.gamePayment.title")}>
      <h3 className="font-semibold">{t("cxl.gamePayment.title")}</h3>
      <p className="mt-1 text-xs text-slate-500">{t("cxl.gamePayment.intro")}</p>
      {policy && (
        <>
          <label className="mt-3 flex items-center gap-2">
            <input type="checkbox" checked={policy.allowPaidGames} disabled={busy}
              onChange={e => { setNotice(null); setPolicy({ ...policy, allowPaidGames: e.target.checked }); }} />
            {t("cxl.gamePayment.allow")}
          </label>
          <label className="mt-3 flex items-center gap-2">
            <input type="checkbox" checked={policy.requireOnlinePayments} disabled={busy || !policy.allowPaidGames}
              onChange={e => { setNotice(null); setPolicy({ ...policy, requireOnlinePayments: e.target.checked }); }} />
            {t("cxl.gamePayment.online")}
          </label>
          <label className="mt-3 flex flex-wrap items-center gap-2">
            {t("cxl.gamePayment.deposit")}
            <input type="number" min={0} max={99} step={1} className="w-20 rounded-md border border-slate-300 px-2 py-1 text-sm"
              value={Number.isNaN(policy.minHostDepositPercent) ? "" : policy.minHostDepositPercent}
              disabled={busy || !policy.allowPaidGames}
              onChange={e => { setNotice(null); setPolicy({ ...policy, minHostDepositPercent: e.target.value === "" ? NaN : Number(e.target.value) }); }} />
          </label>
          <p className="mt-1 text-xs text-slate-500">{t("cxl.gamePayment.note")}</p>
          <button type="button" disabled={busy || !dirty || !valid} onClick={() => void save()}
            className="mt-3 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
            {t("cxl.gamePayment.save")}
          </button>
        </>
      )}
      {error && <p className="mt-2 text-xs font-medium text-red-700">{error}</p>}
      {notice && <p className="mt-2 text-xs text-emerald-700">{notice}</p>}
    </section>
  );
}
