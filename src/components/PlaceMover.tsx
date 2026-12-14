"use client";

import { useState } from "react";
import { readJson } from "@/lib/read-response";
import { withBookingPhone, bookingJsonHeaders } from "@/lib/booking-phone";
import { useT } from "@/components/Language";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { translateError } from "@/lib/i18n";
import { formatMinute } from "@/lib/interval";
import { shortDate } from "@/lib/region";
import type { PlaceMoveSession, PlaceMoveState } from "@/lib/class-place-moves";

/**
 * Moving a class place to another session of the same class instead of cancelling it, on the can't-come card
 * (lib/class-place-moves.ts; docs/features/programmes.md#moving-your-own-place-to-another-session): before the cutoff, where the class
 * lets customers. Where this place may be moved, *Move to another session* lists the same class's other sessions at the same price with a
 * place free, and one tap (asked first) moves it there; nothing is paid or refunded, and it is done once. Where it may not (a pass entry,
 * a term, moved already...), it says why. By the account (`bookingId`) or by code and number (My Booking).
 */
export function PlaceMover({
  move,
  source,
  onDone,
}: {
  move: NonNullable<PlaceMoveState>;
  source: { bookingId: number } | { code: string; phone: string };
  onDone?: (message: string) => void;
}) {
  const t = useT();
  const [sessions, setSessions] = useState<PlaceMoveSession[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDialog, ask] = useConfirm();
  const byCode = "code" in source;
  const url = byCode ? "/api/bookings/move-place" : "/api/my/bookings/move-place";
  const date = (d: string) => shortDate(d, t.locale, true);

  if (!move.open)
    return (
      <p className="mt-2 text-slate-500" data-testid="place-move-not">
        {translateError(t, { error: move.error, code: move.code })}
      </p>
    );

  async function choose() {
    setOpen(true);
    setError(null);
    setSessions(null);
    try {
      // By code, the phone goes in its header, never the address (lib/booking-phone.ts, B152).
      const res = byCode
        ? await fetch(`${url}?code=${encodeURIComponent(source.code)}`, withBookingPhone(source.phone))
        : await fetch(`${url}?bookingId=${source.bookingId}`, { cache: "no-store" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("pmv.failed"));
      setSessions((data.sessions as PlaceMoveSession[]) ?? []);
    } catch (err) {
      setSessions([]);
      setError(err instanceof Error ? err.message : t("pmv.failed"));
    }
  }

  async function take(s: PlaceMoveSession) {
    if (!(await ask({ title: t("pmv.confirmTitle", { date: date(s.date) }), body: t("pmv.confirm"), confirmLabel: t("pmv.take"), cancelLabel: t("dlg.notNow") }))) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: bookingJsonHeaders(),
        body: JSON.stringify({ ...source, classId: s.classId }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("pmv.failed"));
      setOpen(false);
      onDone?.(t("pmv.done", { date: date(s.date) }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("pmv.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 border-t border-amber-200 pt-2" data-testid="place-move">
      <p>{t("pmv.offer")}</p>
      {!open && (
        <button type="button" onClick={() => void choose()} className="mt-1 rounded-md border border-sky-400 px-2.5 py-1 text-xs font-semibold text-sky-800 hover:bg-sky-100">
          {t("pmv.move")}
        </button>
      )}
      {open && sessions === null && <p className="mt-1 text-slate-500">{t("pmv.loading")}</p>}
      {open && sessions !== null && sessions.length === 0 && !error && <p className="mt-1 text-slate-600">{t("pmv.none")}</p>}
      {open && sessions !== null && sessions.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {sessions.map((s) => (
            <li key={s.classId} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white px-2 py-1.5">
              <span>
                {date(s.date)} · {formatMinute(s.startMin, t.locale)} – {formatMinute(s.endMin, t.locale)} · {s.where}{" "}
                <span className="text-slate-500">({t("pmv.placesLeft", { n: s.placesLeft })})</span>
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void take(s)}
                className="rounded-md bg-sky-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
              >
                {t("pmv.take")}
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <button type="button" onClick={() => setOpen(false)} className="mt-1 text-xs text-slate-500 underline">
          {t("pmv.close")}
        </button>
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
