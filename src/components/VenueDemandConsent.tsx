"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@/components/Language";
import "@/lib/phrases/games";

export function VenueDemandConsent({ id, on }: { id: string; on: boolean }) {
  const router = useRouter();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [done, setDone] = useState(false);
  async function change() {
    setBusy(true);
    setError(false);
    try {
      const res = await fetch("/api/my/play-intents", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "demand", id, on: !on }) });
      if (!res.ok) throw new Error();
      setDone(true);
      router.refresh();
    } catch { setError(true); } finally { setBusy(false); }
  }
  return <div className="space-y-2 rounded-lg border border-slate-200 p-3">
    <p className="text-sm text-slate-600">{t("fillDemand.explain")}</p>
    <button type="button" disabled={busy || done} onClick={() => void change()} className="min-h-11 rounded-lg border border-brand-600 px-3 text-sm font-semibold text-brand-700 disabled:opacity-60">
      {t(on ? "fillDemand.stop" : "fillDemand.enable")}
    </button>
    {on && <p className="text-sm">{t("fillDemand.on")}</p>}
    {done && <p role="status" className="text-sm">{t("intent.updated")}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{t("fillDemand.error")}</p>}
  </div>;
}
