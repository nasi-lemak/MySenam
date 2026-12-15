"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@/components/Language";
import type { PlayIntent } from "@/lib/play-intent";
import "@/lib/phrases/games";

export function PlayIntentAction({ intent, removeId }: { intent?: PlayIntent; removeId?: string }) {
  const router = useRouter();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState(false);
  async function submit() {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch("/api/my/play-intents", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(removeId ? { action: "remove", id: removeId } : { ...intent, action: "save", consent: true }),
      });
      if (!response.ok) throw new Error();
      setDone(true);
      router.refresh();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return <div className="space-y-2">
    {!removeId && <p className="text-sm text-slate-600">{t("intent.saveExplain")}</p>}
    <button type="button" disabled={busy || done} onClick={() => void submit()}
      className="min-h-11 rounded-lg border border-brand-600 px-3 text-sm font-semibold text-brand-700 disabled:opacity-60">
      {t(done ? (removeId ? "intent.removed" : "intent.saved") : (removeId ? "intent.remove" : "intent.save"))}
    </button>
    {done && <p role="status" className="text-sm">{t(removeId ? "intent.removed" : "intent.saved")}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{t("intent.error")}</p>}
  </div>;
}
