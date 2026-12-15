"use client";

import { readJson } from "@/lib/read-response";
import { useState } from "react";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { intlTag, longDate } from "@/lib/region";
import { todayISO } from "@/lib/time";
import { ClockField } from "@/components/ClockField";
import { DateWords } from "@/components/DateWords";
import { Button } from "@/components/ui/Button";
import { FormError, invalidProps } from "@/components/ui/FormError";
import { announce } from "@/components/ui/Announcer";
import "@/lib/phrases/classes";

interface Stretch {
  weekday: number;
  from: number;
  until: number;
}

interface TimeOff {
  id: number;
  from: string;
  until: string;
  reason: string | null;
}

const MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0];

/** A row of the hours being edited: its own key for as long as it is on screen, and no day until one is chosen. */
interface Row {
  key: number;
  weekday: number | null;
  from: number;
  until: number;
}

/** The week in order, Monday first: how the rows are laid out when they arrive and once they are saved, never while editing. */
const inWeekOrder = (hours: Stretch[]): Stretch[] =>
  [...hours].sort((a, b) => MONDAY_FIRST.indexOf(a.weekday) - MONDAY_FIRST.indexOf(b.weekday) || a.from - b.from);

let nextKey = 0;
const asRows = (hours: Stretch[]): Row[] => inWeekOrder(hours).map((h) => ({ ...h, key: ++nextKey }));

const HOURS_ERROR = "coach-hours-error";

/**
 * A coach's own week and time off, at their private link (lib/coach-schedule.ts):
 * the hours students can book them, and the days they are away. A row stays where it is while it is edited (its day
 * changed, its times typed); a new one is added at the bottom with no day chosen; the week is put in order once saved.
 */
export default function CoachSelfService({ token, hours: initial, timeOff: initialOff }: { token: string; hours: Stretch[]; timeOff: TimeOff[] }) {
  const t = useT();
  const [rows, setRows] = useState<Row[]>(() => asRows(initial));
  const [off, setOff] = useState<TimeOff[]>(initialOff);
  const [form, setForm] = useState({ from: "", until: "", reason: "" });
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hoursError, setHoursError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const day = (weekday: number) =>
    new Date(Date.UTC(2026, 0, 4 + weekday)).toLocaleDateString(intlTag(t.locale), { weekday: "long", timeZone: "UTC" });
  const change = (key: number, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  async function saveHours() {
    setError(null);
    setHoursError(null);
    setNotice(null);
    if (rows.some((r) => r.weekday === null)) return setHoursError(t("coachpage.dayNeeded"));
    setSaving(true);
    try {
      const res = await fetch(`/api/coach/${token}/hours`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hours: rows.map(({ weekday, from, until }) => ({ weekday, from, until })) }),
      });
      const data = await readJson(res).catch(() => ({}));
      if (!res.ok) return setHoursError(translateError(t, data) || data.error);
      setRows(asRows(data.coach.hours));
      setNotice(t("coachpage.saved"));
      announce(t("coachpage.saved"));
    } finally {
      setSaving(false);
    }
  }

  async function addOff(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/coach/${token}/time-off`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await readJson(res).catch(() => ({}));
    if (!res.ok) return setError(translateError(t, data) || data.error);
    setOff(data.timeOff);
    setForm({ from: "", until: "", reason: "" });
    setNotice(data.clashes > 0 ? t.plural("coachpage.offClash", data.clashes) : t("coachpage.saved"));
  }

  async function removeOff(id: number) {
    const res = await fetch(`/api/coach/${token}/time-off?id=${id}`, { method: "DELETE" });
    if (res.ok) setOff(off.filter((o) => o.id !== id));
  }

  const select = "rounded-md border border-slate-300 px-1.5 py-1 text-sm";
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
        <h2 className="font-semibold">{t("coachpage.hoursTitle")}</h2>
        <p className="mt-1 text-xs text-slate-600">{t("coachpage.hoursBody")}</p>
        {/* In the order they are in: a row never moves while it is being edited (FAM-17). */}
        <ul className="mt-3 space-y-1.5">
          {rows.map((h) => (
            <li key={h.key} className="flex flex-wrap items-center gap-1.5">
              <select
                aria-label={t("coachpage.pickDay")}
                value={h.weekday ?? ""}
                onChange={(e) => change(h.key, { weekday: e.target.value === "" ? null : Number(e.target.value) })}
                className={select}
                {...(h.weekday === null ? invalidProps(HOURS_ERROR, hoursError) : {})}
              >
                {h.weekday === null && <option value="">{t("coachpage.pickDay")}</option>}
                {MONDAY_FIRST.map((d) => (
                  <option key={d} value={d}>
                    {day(d)}
                  </option>
                ))}
              </select>
              <ClockField label={t("coachpage.from")} value={h.from} onChange={(m) => change(h.key, { from: m })} className={select} />
              –
              <ClockField label={t("coachpage.until")} value={h.until} after={h.from} onChange={(m) => change(h.key, { until: m })} className={select} />
              <Button variant="link" size="sm" onClick={() => setRows((all) => all.filter((r) => r.key !== h.key))} className="text-xs text-danger">
                {t("coachpage.remove")}
              </Button>
            </li>
          ))}
        </ul>
        <FormError id={HOURS_ERROR} message={hoursError} className="mt-2" />
        <div className="mt-3 flex gap-2">
          <Button variant="secondary" onClick={() => setRows((all) => [...all, { key: ++nextKey, weekday: null, from: 17 * 60, until: 21 * 60 }])}>
            + {t("coachpage.addHours")}
          </Button>
          <Button variant="primary" busy={saving} onClick={() => void saveHours()}>
            {t("coachpage.save")}
          </Button>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
        <h2 className="font-semibold">{t("coachpage.offTitle")}</h2>
        <p className="mt-1 text-xs text-slate-600">{t("coachpage.offBody")}</p>
        {off.length > 0 && (
          <ul className="mt-2 space-y-1">
            {off.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{o.from === o.until ? longDate(o.from, t.locale) : `${longDate(o.from, t.locale)} – ${longDate(o.until, t.locale)}`}</span>
                {o.reason && <span className="text-slate-500">{o.reason}</span>}
                <button type="button" onClick={() => void removeOff(o.id)} className="text-xs text-red-600 underline">
                  {t("coachpage.remove")}
                </button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={addOff} className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-xs text-slate-600">
            {t("coachpage.offFrom")}
            <input type="date" required min={todayISO()} value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} className={`mt-1 block ${select}`} />
            <DateWords value={form.from} />
          </label>
          <label className="text-xs text-slate-600">
            {t("coachpage.offUntil")}
            <input type="date" min={form.from || todayISO()} value={form.until} onChange={(e) => setForm({ ...form, until: e.target.value })} className={`mt-1 block ${select}`} />
            <DateWords value={form.until} />
          </label>
          <label className="text-xs text-slate-600">
            {t("coachpage.offReason")}
            <input value={form.reason} maxLength={120} onChange={(e) => setForm({ ...form, reason: e.target.value })} className={`mt-1 block w-44 ${select}`} />
          </label>
          <button type="submit" className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white">
            {t("coachpage.offAdd")}
          </button>
        </form>
      </section>
      {notice && <p className="text-sm font-medium text-emerald-700">{notice}</p>}
      {error && <p className="text-sm font-medium text-red-700">{error}</p>}
    </div>
  );
}
