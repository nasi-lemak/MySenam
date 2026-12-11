"use client";

import { useCallback, useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import { shortDate } from "@/lib/region";
import { formatMinute } from "@/lib/interval";
import { dayOfWeek } from "@/lib/time";
import { COUNTER_METHODS, type CounterMethod } from "@/lib/types";
import type { SeriesEnding } from "@/lib/series-renewal";
import type { StaffPhrase } from "@/lib/staff-i18n";
import { useStaffT } from "./StaffLanguage";
import { useAskText } from "@/components/ui/ConfirmDialog";
import { announce } from "@/components/ui/Announcer";

const DAY: Record<number, StaffPhrase> = { 0: "rep.day.0", 1: "rep.day.1", 2: "rep.day.2", 3: "rep.day.3", 4: "rep.day.4", 5: "rep.day.5", 6: "rep.day.6" };

/**
 * Weekly bookings whose last week is this week or next, not renewed or cancelled (lib/series-renewal.ts `seriesEnding`), each
 * renewed at the counter in one step: `POST /api/bookings` with the series, the weeks and, where it is paid there and then, how. The
 * counter's own rules hold as for any booking it makes: a series a customer account booked is renewed as that account's own
 * (no manager needed), a walk-in's weekly booking is a manager's assisted booking where the venue allows it (asked for a reason
 * here), and paying now is the counter's choice. Nothing shows when none end.
 */
export function SeriesEndingPanel({ onDone }: { onDone?: (notice: string) => void }) {
  const t = useStaffT();
  const [series, setSeries] = useState<SeriesEnding[]>([]);
  const [renewing, setRenewing] = useState<{ s: SeriesEnding; weeks: number; via: CounterMethod | "" } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [askDialog, askText] = useAskText();

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/bookings/series-ending", { cache: "no-store" });
      const data = await readJson(res);
      if (res.ok && Array.isArray(data.series)) setSeries(data.series as SeriesEnding[]);
    } catch {
      // The day's list works without it.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (series.length === 0 && !notice) return null;

  async function renew(override?: { policy: string; reason: string }) {
    if (!renewing) return;
    const { s, weeks, via } = renewing;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          renews: s.seriesCode,
          phone: s.phone,
          weeks,
          ...(via ? { paidAtCounter: via } : {}),
          ...(override ? { overridePolicies: [override.policy], overrideReason: override.reason } : {}),
        }),
      });
      const data = await readJson(res);
      // A policy this venue lets its managers go past (a weekly booking without the customer's own account): asked why, sent again.
      if (!res.ok && !override && data.overridable === true && typeof data.policy === "string") {
        const reason = await askText({
          title: t("rnw.overrideTitle"),
          body: (
            <>
              <p>{t.err(data)}</p>
              <p className="mt-2">{t("rnw.overrideBody")}</p>
            </>
          ),
          label: t("rnw.overrideWhy"),
          multiline: true,
          confirmLabel: t("rnw.overrideGo"),
          cancelLabel: t("c.cancel"),
        });
        if (reason === null) return;
        return await renew({ policy: data.policy, reason });
      }
      if (!res.ok) throw new Error(t.err(data, t("rnw.failed")));
      const skipped = Array.isArray(data.skipped) ? (data.skipped as { date: string }[]).map((x) => shortDate(x.date, t.locale)) : [];
      const said = [
        t("rnw.done", { name: s.name, n: Array.isArray(data.bookings) ? data.bookings.length : 1, total: weeks }),
        ...(skipped.length > 0 ? [t("rnw.skipped", { dates: skipped.join(", ") })] : []),
      ].join(" ");
      setNotice(said);
      announce(said);
      setRenewing(null);
      onDone?.(said);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("rnw.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-brand-200 bg-brand-50/50 px-4 py-3 text-sm" data-testid="series-ending">
      {askDialog}
      <p className="font-semibold text-brand-900">{t("rnw.title")}</p>
      <p className="mt-0.5 text-xs text-slate-600">{t("rnw.help")}</p>
      {notice && <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800">{notice}</p>}
      {error && (
        <p role="alert" className="mt-2 text-xs font-medium text-red-700">
          {error}
        </p>
      )}
      <ul className="mt-2 space-y-2">
        {series.map((s) => (
          <li key={s.seriesCode} className="rounded-lg bg-white px-3 py-2 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {t("rnw.line", {
                  name: s.name,
                  phone: s.phone,
                  court: s.courtName,
                  venue: s.venueName,
                  day: t(DAY[dayOfWeek(s.lastDate)]),
                  time: `${formatMinute(s.startMin)}–${formatMinute(s.endMin)}`,
                  date: shortDate(s.lastDate, t.locale),
                })}{" "}
                <span className={`text-xs ${s.told ? "text-slate-500" : "text-amber-800"}`}>· {t(s.told ? "rnw.told" : "rnw.notTold")}</span>
              </span>
              {s.renewFrom && <span className="text-xs text-slate-500">{t("rnw.from", { date: shortDate(s.renewFrom, t.locale) })}</span>}
              {!s.renewFrom && renewing?.s.seriesCode !== s.seriesCode && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setRenewing({ s, weeks: s.weeks, via: "" });
                  }}
                  className="rounded-lg border border-brand-300 bg-white px-3 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50"
                >
                  {t("rnw.renew")}
                </button>
              )}
            </div>
            {renewing?.s.seriesCode === s.seriesCode && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <label className="flex items-center gap-1">
                  {t("rnw.weeks")}
                  <input
                    type="number"
                    min={1}
                    max={26}
                    value={renewing.weeks}
                    onChange={(e) => setRenewing({ ...renewing, weeks: Math.max(1, Math.round(Number(e.target.value) || 1)) })}
                    className="w-16 rounded-md border border-slate-300 px-2 py-1"
                  />
                </label>
                <select
                  aria-label={t("rnw.notPaid")}
                  value={renewing.via}
                  onChange={(e) => setRenewing({ ...renewing, via: e.target.value as CounterMethod | "" })}
                  className="rounded-md border border-slate-300 px-2 py-1"
                >
                  <option value="">{t("rnw.notPaid")}</option>
                  {COUNTER_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {t("rnw.paidBy", { how: t(`c.via.${m}`) })}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void renew()}
                  className="rounded-lg bg-brand-600 px-3 py-1 font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  {t("rnw.confirm", { n: renewing.weeks })}
                </button>
                <button type="button" onClick={() => setRenewing(null)} className="px-2 py-1 text-slate-500 hover:text-slate-700">
                  {t("c.cancel")}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
