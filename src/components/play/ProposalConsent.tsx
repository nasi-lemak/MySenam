"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@/components/Language";
import "@/lib/phrases/games";

/**
 * On one saved request: let compatible players propose a session (lib/session-proposals.ts). Its own yes, apart from
 * venues' demand; turning it off is never refused and withdraws what it allowed.
 */
export function ProposalConsent({ id, on, people }: { id: string; on: boolean; people: number }) {
  const router = useRouter();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [done, setDone] = useState(false);
  if (people !== 1) return <p className="text-sm text-slate-600">{t("intent.pairParty")}</p>;
  async function change() {
    setBusy(true);
    setError(false);
    try {
      const res = await fetch("/api/my/play-intents", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "proposals", id, on: !on }) });
      if (!res.ok) throw new Error();
      setDone(true);
      router.refresh();
    } catch { setError(true); } finally { setBusy(false); }
  }
  return <div className="space-y-2 rounded-lg border border-slate-200 p-3" data-testid="proposal-consent">
    <p className="text-sm text-slate-600">{t("intent.pairExplain")}</p>
    <button type="button" disabled={busy || done} onClick={() => void change()} className="min-h-11 rounded-lg border border-brand-600 px-3 text-left text-sm font-semibold text-brand-700 disabled:opacity-60">
      {t(on ? "intent.pairOff" : "intent.pairOn")}
    </button>
    {on && <p className="text-sm">{t("intent.pairIsOn")}</p>}
    {done && <p role="status" className="text-sm">{t("intent.updated")}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{t("intent.pairError")}</p>}
  </div>;
}
