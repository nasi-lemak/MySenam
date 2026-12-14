"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@/components/Language";
import type { Phrase } from "@/lib/i18n";

type Action = { action: "consent"; id: string; on: boolean } |
  { action: "accept"; id: string } | { action: "link"; id: string; gameId: number };

export function PlayMatchAction({ command, label }: { command: Action; label: Phrase }) {
  const router = useRouter();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState(false);
  async function submit() {
    setBusy(true);
    setError(false);
    try {
      const res = await fetch("/api/my/play-matches", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command),
      });
      if (!res.ok) throw new Error();
      setDone(true);
      router.refresh();
    } catch {
      setError(true);
    } finally { setBusy(false); }
  }
  return <div className="space-y-1">
    <button type="button" disabled={busy || done} onClick={() => void submit()}
      className="min-h-11 rounded-lg border border-brand-600 px-3 text-sm font-semibold text-brand-700 disabled:opacity-60">
      {t(label)}
    </button>
    {done && <p role="status" className="text-sm">{t("pmatch.updated")}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{t("pmatch.error")}</p>}
  </div>;
}
