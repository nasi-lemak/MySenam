"use client";

import { useState } from "react";
import { readJson } from "@/lib/read-response";
import { withBookingPhone, bookingJsonHeaders } from "@/lib/booking-phone";
import { useT } from "@/components/Language";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { translateError } from "@/lib/i18n";
import { formatMinute } from "@/lib/interval";
import { shortDate } from "@/lib/region";
import type { Makeup, MakeupSession } from "@/lib/class-makeups";

/** Where a make-up is reached from: the signed-in account, or the missed booking's code and number (My Booking). */
export type MakeupSource = { account: true } | { code: string; phone: string };

/**
 * One make-up for an absence told in advance (lib/class-makeups.ts; docs/features/programmes.md#make-ups): until when it may be used,
 * or that it was used or has expired; while it may be, *Choose a session* lists the same class's other sessions with a free place before
 * its last day, and one tap (asked first) takes a place there at no price. Nothing is paid or refunded.
 */
export function MakeupChooser({ makeup, source, who, onDone }: { makeup: Makeup; source: MakeupSource; who: string; onDone?: (message: string) => void }) {
  const t = useT();
  const [state, setState] = useState<Makeup>(makeup);
  const [sessions, setSessions] = useState<MakeupSession[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDialog, ask] = useConfirm();
  const byCode = "code" in source;
  const date = (d: string) => shortDate(d, t.locale, true);

  async function choose() {
    setOpen(true);
    setError(null);
    setSessions(null);
    try {
      // By code, the phone goes in its header, never the address (lib/booking-phone.ts, B152).
      const res = byCode
        ? await fetch(`/api/bookings/makeups?code=${encodeURIComponent(source.code)}`, withBookingPhone(source.phone))
        : await fetch(`/api/my/makeups?id=${state.id}`, { cache: "no-store" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("mk.failed"));
      if (data.makeup) setState(data.makeup as Makeup);
      setSessions((data.sessions as MakeupSession[]) ?? []);
    } catch (err) {
      setSessions([]);
      setError(err instanceof Error ? err.message : t("mk.failed"));
    }
  }

  async function take(s: MakeupSession) {
    // Asked in the page's own dialog: what it costs (nothing) and that it uses the make-up.
    if (!(await ask({ title: t("mk.confirmTitle", { who, date: date(s.date) }), body: t("mk.confirm"), confirmLabel: t("mk.take"), cancelLabel: t("dlg.notNow") }))) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(byCode ? "/api/bookings/makeups" : "/api/my/makeups", {
        method: "POST",
        headers: bookingJsonHeaders(),
        body: JSON.stringify(byCode ? { code: source.code, phone: source.phone, classId: s.classId } : { makeupId: state.id, classId: s.classId }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("mk.failed"));
      setState(data.makeup as Makeup);
      setOpen(false);
      onDone?.(t("mk.done", { who, date: date(s.date) }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("mk.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50/70 p-2 text-xs text-slate-700" data-testid="makeup">
      {state.status === "used" ? (
        <p className="font-medium text-slate-700">{t("mk.used", { date: state.used ? date(state.used.date) : "" })}</p>
      ) : state.status === "expired" ? (
        <p className="font-medium text-slate-500">{t("mk.expired", { date: date(state.expiresOn) })}</p>
      ) : (
        <>
          <p className="font-medium text-sky-900">{t("mk.available", { date: date(state.expiresOn) })}</p>
          {!open && (
            <button type="button" onClick={() => void choose()} className="mt-1 rounded-md border border-sky-400 px-2.5 py-1 text-xs font-semibold text-sky-800 hover:bg-sky-100">
              {t("mk.choose")}
            </button>
          )}
          {open && sessions === null && <p className="mt-1 text-slate-500">{t("mk.loading")}</p>}
          {open && sessions !== null && sessions.length === 0 && !error && <p className="mt-1 text-slate-600">{t("mk.none")}</p>}
          {open && sessions !== null && sessions.length > 0 && (
            <ul className="mt-2 space-y-1.5">
              {sessions.map((s) => (
                <li key={s.classId} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white px-2 py-1.5">
                  <span>
                    {date(s.date)} · {formatMinute(s.startMin, t.locale)} – {formatMinute(s.endMin, t.locale)} · {s.where}{" "}
                    <span className="text-slate-500">({t("mk.placesLeft", { n: s.placesLeft })})</span>
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void take(s)}
                    className="rounded-md bg-sky-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                  >
                    {t("mk.take")}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {open && (
            <button type="button" onClick={() => setOpen(false)} className="mt-1 text-xs text-slate-500 underline">
              {t("mk.close")}
            </button>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="mt-1 font-medium text-red-700">
          {error}
        </p>
      )}
      {confirmDialog}
    </div>
  );
}
