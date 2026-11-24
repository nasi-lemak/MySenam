"use client";

import { useCallback, useState } from "react";
import Dialog from "@/components/Dialog";
import { SessionMessageBox, type SessionMessageKey } from "@/components/SessionMessageBox";
import type { NotReached } from "@/lib/session-messages";
import { useStaffT } from "./StaffLanguage";

/** The box's words in the staff's language (the `smsg.s.` phrases), the send and the read, and who was not reached, to phone. */
function useStaffBox(kind: "class" | "lesson", id: number) {
  const t = useStaffT();
  const say = useCallback((key: SessionMessageKey, vars?: Record<string, string | number>) => t(`smsg.s.${key}`, vars), [t]);
  const load = useCallback(() => fetch(`/api/admin/session-messages?kind=${kind}&id=${id}`, { cache: "no-store" }), [kind, id]);
  const send = useCallback(
    (text: string) => fetch("/api/admin/session-messages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, id, text }) }),
    [kind, id]
  );
  const people = useCallback(
    (list: NotReached[]) => (
      <div className="mt-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900" data-testid="not-reached">
        <p className="font-semibold">{t("smsg.s.notReachedTitle")}</p>
        <ul className="mt-1 space-y-0.5">
          {list.map((p) => (
            <li key={p.bookingId}>
              <a href={`tel:${p.phone}`} className="underline">
                {p.forName ? t("smsg.s.notReachedFor", { name: p.name, forName: p.forName, phone: p.phone }) : t("smsg.s.notReachedLine", { name: p.name, phone: p.phone })}
              </a>
            </li>
          ))}
        </ul>
      </div>
    ),
    [t]
  );
  return { t, say, load, send, people };
}

/**
 * A message to everyone booked on a class session, on its roster (lib/session-messages.ts): the manager or the front desk. Opens on
 * request: the messages already sent, who was not reached, and the box while the window is open.
 */
export function SessionMessagesSection({ kind, id }: { kind: "class" | "lesson"; id: number }) {
  const { t, say, load, send, people } = useStaffBox(kind, id);
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3 border-t border-slate-200 pt-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-brand-500">
        {t("smsg.s.button")}
      </button>
      {open && (
        <div className="mt-2">
          <SessionMessageBox load={load} send={send} say={say} errorText={(data, fallback) => t.err(data, fallback)} people={people} />
        </div>
      )}
    </div>
  );
}

/** The same for a lesson, from its row in the bookings list: a button that opens it in a dialog. */
export function SessionMessageButton({ kind, id, className = "" }: { kind: "class" | "lesson"; id: number; className?: string }) {
  const { t, say, load, send, people } = useStaffBox(kind, id);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className || "rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-brand-500"}>
        {t("smsg.s.button")}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4">
          <Dialog labelledBy={`session-message-${kind}-${id}`} onClose={() => setOpen(false)} className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
            <p id={`session-message-${kind}-${id}`} className="sr-only">
              {t("smsg.s.title")}
            </p>
            <SessionMessageBox load={load} send={send} say={say} errorText={(data, fallback) => t.err(data, fallback)} people={people} />
            <button type="button" onClick={() => setOpen(false)} className="mt-4 w-full rounded-lg border border-slate-300 py-2 text-sm font-semibold text-slate-700">
              {t("smsg.s.close")}
            </button>
          </Dialog>
        </div>
      )}
    </>
  );
}
