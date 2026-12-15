"use client";

import { useRef, useState } from "react";
import type { StoppedAttemptReview, StoppedAttemptWorklist } from "@/lib/booking-attempts";
import { readJson } from "@/lib/read-response";
import { money, shortDate } from "@/lib/region";
import { formatMinute } from "@/lib/interval";
import { useStaffT } from "./StaffLanguage";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { announce } from "@/components/ui/Announcer";

export function StoppedAttempts({ data, refresh }: { data: StoppedAttemptWorklist; refresh: () => Promise<void> }) {
  const t = useStaffT();
  const [dialog, ask] = useConfirm();
  const [busy, setBusy] = useState<number | null>(null);
  const lock = useRef(false);
  const [error, setError] = useState<string | null>(null);

  async function reconcile(row: StoppedAttemptReview) {
    if (lock.current) return;
    lock.current = true;
    setBusy(row.bookingId);
    setError(null);
    try {
      const yes = await ask({ title: t("attemptReview.confirm"), body: t("attemptReview.ack"), confirmLabel: t("attemptReview.done"), cancelLabel: t("c.neverMind") });
      if (!yes) return;
      const res = await fetch("/api/admin/attention", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reconcileAttempt", bookingId: row.bookingId, revision: row.revision, acknowledged: true }),
      });
      const out = await readJson(res);
      if (!res.ok) {
        setError(res.status === 409 || res.status === 404 ? t("attemptReview.changed") : t.err(out, t("att.saveFailed")));
      } else announce(t("c.saved"));
      await refresh();
    } catch {
      setError(t("att.saveFailed"));
    } finally {
      lock.current = false;
      setBusy(null);
    }
  }

  return (
    <div id="attention-stopped-attempts" className="mb-3 space-y-2 rounded-lg border border-amber-200 bg-white px-3 py-3 text-sm">
      <h3 className="font-semibold text-slate-900">{t("attemptReview.title")}</h3>
      <p className="text-xs text-slate-700">{t("attemptReview.help")}</p>
      {error && <p role="alert" className="text-red-800">{error}</p>}
      {data.items.map(row => (
        <details key={row.bookingId} className="rounded-md border border-slate-200 p-2">
          <summary className="cursor-pointer font-medium text-slate-900">{row.venue} · {row.bookings.map(b => b.code).join(", ")}</summary>
          <p className="mt-2 text-slate-800">{t.say(row.reason)}</p>
          {row.missing === null ? <p>{t("attemptReview.unknownPlan")}</p> : row.missing.length > 0 && <p>{t("attemptReview.missing", { dates: row.missing.map(d => shortDate(d, t.locale, true)).join(", ") })}</p>}
          <ul className="my-2 space-y-1">
            {row.bookings.map(b => (
              <li key={b.id} className="rounded bg-slate-50 p-2 text-xs text-slate-800">
                <p className="font-semibold">{b.code} · {shortDate(b.date, t.locale, true)} · {formatMinute(b.startMin)}–{formatMinute(b.endMin)}</p>
                <p>{t(b.status === "cancelled" ? "bk.status.cancelled" : "bk.status.confirmed")} · {t("attemptReview.recorded", { total: money(b.total), shares: money(b.sharesPaid) })} · {t(b.paymentStatus === "paid" ? "bk.paidShort" : "bk.unpaidShort")}</p>
                {b.paidVia && <p>{t("attemptReview.method", { method: t.known(`c.via.${b.paidVia}`) ?? b.paidVia })}</p>}
                {b.onlinePaid && <p>{t("attemptReview.onlinePaid")}</p>}
                {b.account && <p>{t("attemptReview.account")}</p>}
                {b.paymentStarted && <p className="font-medium text-amber-900">{t("attemptReview.online")}</p>}
                {b.holdUntil && <p>{t("attemptReview.hold")}</p>}
              </li>
            ))}
          </ul>
          <button type="button" disabled={busy !== null} onClick={() => void reconcile(row)} className="rounded-md border border-slate-300 px-3 py-1.5 font-semibold text-slate-800 disabled:opacity-50">{t("attemptReview.done")}</button>
        </details>
      ))}
      {data.more && <p className="text-xs text-slate-600">{t("attemptReview.more")}</p>}
      {dialog}
    </div>
  );
}
