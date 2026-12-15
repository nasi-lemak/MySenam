"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "@/components/Language";
import { proposalAction } from "./session-actions";
import "@/lib/phrases/games";

/** "Suggest this session to Aina L.": proposes the session shown, found again on the server by the same rules. */
export function ProposeButton({ intentId, userId, name }: { intentId: string; userId: number; name: string }) {
  const router = useRouter();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<"idle" | "done" | "limit" | "gone" | "error">("idle");
  async function propose() {
    setBusy(true);
    try {
      const r = await proposalAction({ action: "propose", intentId, userId });
      setState(r.ok ? "done" : r.status === 429 ? "limit" : r.status === 404 || r.status === 409 ? "gone" : "error");
      if (r.ok) router.refresh();
    } catch { setState("error"); } finally { setBusy(false); }
  }
  return <div className="space-y-1">
    <button type="button" disabled={busy || state === "done"} onClick={() => void propose()}
      className="min-h-11 rounded-lg bg-brand-600 px-3 text-left text-sm font-semibold text-white disabled:opacity-60">
      {t("session.propose", { name })}
    </button>
    {state === "done" && <p role="status" className="text-sm">{t("session.proposed", { name })}</p>}
    {state === "limit" && <p role="alert" className="text-sm text-red-700">{t("session.limit")}</p>}
    {state === "gone" && <p role="alert" className="text-sm text-red-700">{t("session.gone")}</p>}
    {state === "error" && <p role="alert" className="text-sm text-red-700">{t("session.error")}</p>}
  </div>;
}
