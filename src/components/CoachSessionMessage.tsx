"use client";

import { useCallback, useState } from "react";
import { useT } from "@/components/Language";
import { SessionMessageBox, type SessionMessageKey } from "@/components/SessionMessageBox";
import { translateError } from "@/lib/i18n";
import "@/lib/phrases/classes";

/**
 * A coach's message to everyone booked on a session of theirs, at their private link (lib/session-messages.ts): a lesson of
 * theirs, or a class they are the instructor of. The messages sent and the counts of who it reached; never a recipient's address,
 * number or name. The venue's staff see who was not reached and phone them.
 */
export default function CoachSessionMessage({ token, kind, id }: { token: string; kind: "lesson" | "class"; id: number }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const say = useCallback((key: SessionMessageKey, vars?: Record<string, string | number>) => t(`smsg.c.${key}`, vars), [t]);
  const load = useCallback(() => fetch(`/api/coach/${token}/session-messages?kind=${kind}&id=${id}`, { cache: "no-store" }), [token, kind, id]);
  const send = useCallback(
    (text: string) =>
      fetch(`/api/coach/${token}/session-messages`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, id, text }) }),
    [token, kind, id]
  );
  return (
    <div className="mt-2 w-full">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="rounded-md border border-brand-300 px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50">
        {t("smsg.c.button")}
      </button>
      {open && (
        <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <SessionMessageBox load={load} send={send} say={say} errorText={(data, fallback) => translateError(t, data) || fallback} note={t("smsg.c.coachNote")} />
        </div>
      )}
    </div>
  );
}
