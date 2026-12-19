"use client";

import { useCallback, useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import { formatMinute, parseClock } from "@/lib/interval";
import { peakLightsOn } from "@/lib/pricing";
import { sportLabel } from "@/lib/i18n";
import type { Court, CourtHoursChange, CourtPeakLights, CourtRateChange } from "@/lib/types";
import type { DayHours, HoursChange, WeekHours } from "@/lib/week-hours";
import { ClockField } from "@/components/ClockField";
import { CourtWeekHours } from "./BookingPolicyEditor";
import { guardLeave, useDraft } from "./unsaved";
import { useStaffT } from "./StaffLanguage";
import { StaffDateWords } from "./StaffDateWords";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { announce } from "@/components/ui/Announcer";
import { longDate, money as moneyText } from "@/lib/region";
import { HelpTip } from "./guide/HelpTip";
import { todayLocal } from "./shared";
import { batchRefusal } from "./batch-refusal";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

/**
 * Opening hours, and a court's rates and own hours, from a later date (ADR
 * 0027): set now, applied by the date booked, listed while they wait, changed
 * or withdrawn until their date comes. Saving the venue's hours or the rates
 * table as before changes them from today.
 */

interface Stranded {
  code: string;
  date: string;
  startMin: number;
  endMin: number;
  court: string;
}

const input = "rounded-md border border-slate-200 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none";
const tomorrow = () => {
  const d = new Date(`${todayLocal()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** What the server refused, with every booking it would have left outside the hours. */
function Refused({ error, stranded }: { error: string; stranded: Stranded[] }) {
  const t = useStaffT();
  return (
    <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800" role="alert">
      <p className="font-medium">{error}</p>
      {stranded.length > 0 && (
        <>
          <p className="mt-1">{t("r9b.stranded")}</p>
          <ul className="mt-1 list-disc pl-5">
            {stranded.map((b) => (
              <li key={b.code}>
                {t("r9b.strandedRow", { date: b.date, from: formatMinute(b.startMin, t.locale), to: formatMinute(b.endMin, t.locale), court: b.court, code: b.code })}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** The bookings a refusal lists as in the way, on one line, for a screen that shows refusals as a sentence. */
export function strandedText(data: unknown, t: ReturnType<typeof useStaffT>): string {
  const list = (data as { stranded?: unknown } | null)?.stranded;
  if (!Array.isArray(list) || list.length === 0) return "";
  return ` ${t("r9b.stranded")} ${(list as Stranded[])
    .map((b) => t("r9b.strandedRow", { date: b.date, from: formatMinute(b.startMin, t.locale), to: formatMinute(b.endMin, t.locale), court: b.court, code: b.code }))
    .join("; ")}`;
}

/** Send a change; the refusal (and the bookings in the way) or null. */
async function send(url: string, method: string, body?: unknown): Promise<{ body: unknown; stranded: Stranded[] } | null> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await readJson(res);
  if (res.ok) return null;
  return { body: data, stranded: Array.isArray(data?.stranded) ? data.stranded : [] };
}

function useDayNames(): string[] {
  const t = useStaffT();
  return [t("vn.sunday"), t("vn.monday"), t("vn.tuesday"), t("vn.wednesday"), t("vn.thursday"), t("vn.friday"), t("vn.saturday")];
}

/** 08:00–23:00, Friday 16:00–02:00, Sunday closed. */
function useHoursText(): (h: { openMin: number; closeMin: number; weekHours: WeekHours | null }) => string {
  const t = useStaffT();
  const days = useDayNames();
  return (h) =>
    [
      `${formatMinute(h.openMin, t.locale)}–${formatMinute(h.closeMin, t.locale)}`,
      ...(h.weekHours ?? [])
        .map((d, i) => (d === null ? null : d === "closed" ? `${days[i]}: ${t("vn.closedEveryWeek")}` : `${days[i]}: ${formatMinute(d.open, t.locale)}–${formatMinute(d.close, t.locale)}`))
        .filter((x): x is string => x !== null),
    ].join(" · ");
}

/** The venue's hours from a later date: its own form, and the changes waiting to apply. */
export function HoursFromDate({ venueId, current }: { venueId: number; current: { openMin: number; closeMin: number; weekHours: WeekHours | null } }) {
  const t = useStaffT();
  const [confirmDialog, ask] = useConfirm();
  const days = useDayNames();
  const hoursText = useHoursText();
  const blank = () => ({ id: null as number | null, from: tomorrow(), openMin: current.openMin, closeMin: current.closeMin, weekHours: current.weekHours });
  const [changes, setChanges] = useState<HoursChange[] | null>(null);
  // What is typed beside what was read or last saved: unsaved, it is asked about before it is thrown away (./unsaved.tsx).
  const [form, setForm, takeForm] = useDraft(blank);
  const [refused, setRefused] = useState<{ error: string; stranded: Stranded[] } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // What an action did is said as well as shown (docs/development/design-system.md#announcing).
  useEffect(() => {
    if (notice) announce(notice);
  }, [notice]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/venues/${venueId}/hours-changes`, { cache: "no-store" });
    const data = await readJson(res);
    if (res.ok) setChanges(data.changes);
  }, [venueId]);
  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    setBusy(true);
    setNotice(null);
    const body = { from: form.from, openMin: form.openMin, closeMin: form.closeMin, weekHours: form.weekHours };
    const out = await send(`/api/admin/venues/${venueId}/hours-changes${form.id ? `/${form.id}` : ""}`, form.id ? "PATCH" : "POST", body);
    setBusy(false);
    setRefused(out ? { error: t.err(out.body as never), stranded: out.stranded } : null);
    if (!out) {
      setNotice(t("r9b.saved", { date: form.from }));
      takeForm(blank());
      await load();
    }
  }

  async function withdraw(c: HoursChange) {
    if (!(await ask({ title: t("r9b.withdrawTitle", { date: longDate(c.from, t.locale) }), body: t("r9b.withdrawBody"), confirmLabel: t("r9b.withdraw"), cancelLabel: t("c.neverMind") }))) return;
    const out = await send(`/api/admin/venues/${venueId}/hours-changes/${c.id}`, "DELETE");
    setRefused(out ? { error: t.err(out.body as never), stranded: out.stranded } : null);
    if (!out) {
      setNotice(t("r9b.withdrawn"));
      await load();
    }
  }

  const setDay = (day: number, value: DayHours) => {
    const week = [...(form.weekHours ?? Array(7).fill(null))] as WeekHours;
    week[day] = value;
    setForm({ ...form, weekHours: week.every((x) => x === null) ? null : week });
  };

  return (
    <details className="w-full rounded-lg border border-slate-200 p-3 text-xs text-slate-600" open={!!changes?.length}>
      <summary className="cursor-pointer font-medium text-slate-700">{t("r9b.hours.title")}</summary>
      <p className="mt-1 text-slate-500">{t("r9b.hours.intro")}</p>
      {changes && (
        <div className="mt-2">
          <p className="font-semibold text-slate-700">{t("r9b.upcoming")}</p>
          {changes.length === 0 ? (
            <p className="text-slate-500">{t("r9b.none")}</p>
          ) : (
            <ul className="mt-1 space-y-1">
              {changes.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{t("r9b.fromDate", { date: c.from })}</span>
                  <span>{hoursText(c)}</span>
                  <button type="button" onClick={() => takeForm({ id: c.id, from: c.from, openMin: c.openMin, closeMin: c.closeMin, weekHours: c.weekHours })} className="font-medium text-brand-700 underline">
                    {t("r9b.edit")}
                  </button>
                  <button type="button" onClick={() => withdraw(c)} className="font-medium text-red-700 underline">
                    {t("r9b.withdraw")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="flex flex-col font-medium text-fg-muted">
          {t("r9b.from")}
          <input type="date" min={tomorrow()} value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} className={`mt-1 ${input}`} />
          <StaffDateWords value={form.from} />
        </label>
        <label className="flex flex-col font-medium text-fg-muted">
          {t("vn.opens")}
          <ClockField label={t("r9b.opensFrom")} value={form.openMin} onChange={(m) => setForm({ ...form, openMin: m })} className={`mt-1 w-28 ${input}`} />
        </label>
        <label className="flex flex-col font-medium text-fg-muted">
          {t("vn.closes")}
          <ClockField label={t("r9b.closesFrom")} value={form.closeMin} after={form.openMin} onChange={(m) => setForm({ ...form, closeMin: m })} className={`mt-1 w-28 ${input}`} />
        </label>
      </div>
      <div className="mt-2 grid gap-1 sm:grid-cols-2">
        {[1, 2, 3, 4, 5, 6, 0].map((day) => {
          const d = form.weekHours?.[day] ?? null;
          return (
            <div key={day} className="flex flex-wrap items-center gap-1.5">
              <span className="w-24 font-medium">{days[day]}</span>
              <select
                aria-label={t("r9b.dayHours", { day: days[day] })}
                value={d === null ? "usual" : d === "closed" ? "closed" : "own"}
                onChange={(e) => setDay(day, e.target.value === "usual" ? null : e.target.value === "closed" ? "closed" : { open: form.openMin, close: form.closeMin })}
                className={input}
              >
                <option value="usual">{t("vn.usualHours")}</option>
                <option value="own">{t("vn.ownHours")}</option>
                <option value="closed">{t("vn.closedEveryWeek")}</option>
              </select>
              {d !== null && d !== "closed" && (
                <>
                  <ClockField label={t("r9b.dayOpens", { day: days[day] })} value={d.open} onChange={(m) => setDay(day, { open: m, close: Math.max(d.close, m + 1) })} className={input} />
                  {t("vn.to")}
                  <ClockField label={t("r9b.dayCloses", { day: days[day] })} value={d.close} after={d.open} onChange={(m) => setDay(day, { open: d.open, close: m })} className={input} />
                </>
              )}
            </div>
          );
        })}
      </div>
      {refused && <div className="mt-2"><Refused {...refused} /></div>}
      {notice && <p className="mt-2 text-emerald-700">{notice}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" disabled={busy || !form.from} onClick={save} className="rounded-md bg-brand-600 px-3 py-1.5 font-semibold text-white hover:bg-brand-700 disabled:opacity-30">
          {form.id ? t("r9b.saveChange") : t("r9b.save")}
        </button>
        {form.id && (
          <button type="button" onClick={() => takeForm(blank())} className="rounded-md border border-slate-200 px-3 py-1.5 font-medium">
            {t("c.cancel")}
          </button>
        )}
      </div>
      {confirmDialog}
    </details>
  );
}

interface CourtListing {
  courtId: number;
  court: string;
  rates: CourtRateChange[];
  hours: CourtHoursChange[];
}

type CourtForm = {
  id: number | null;
  kind: "rates" | "hours";
  courtId: number;
  from: string;
  offPeak: string;
  peak: string;
  memberOffPeak: string;
  memberPeak: string;
  /** Other activities' own rates, blank for the court's. */
  activities: Record<string, { off: string; peak: string }>;
  weekHours: string;
  /** The same rates for every court of this one's sport (a new change only). */
  allSport: boolean;
  /** Its own peak hours and lights fee from then too (migration 0403); unticked, they stay as they are. */
  peakLights: boolean;
  weekdayFrom: string;
  weekdayUntil: string;
  weekendFrom: string;
  weekendUntil: string;
  lightsFee: string;
  lightsFrom: string;
};

const text = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
const clock = (m: number | undefined | null) => (m === undefined || m === null ? "" : `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);

/** The peak hours and lights fields of the form, from what a set carries or what is in force then. */
const peakLightsFields = (p: CourtPeakLights) => ({
  weekdayFrom: clock(p.ownPeak?.weekday?.from),
  weekdayUntil: clock(p.ownPeak?.weekday?.until),
  weekendFrom: clock(p.ownPeak?.weekend?.from),
  weekendUntil: clock(p.ownPeak?.weekend?.until),
  lightsFee: p.lights ? String(p.lights.perHour) : "",
  lightsFrom: clock(p.lights?.fromMin),
});

/** The form's peak hours and lights as the server takes them; undefined where a time or fee cannot be read. */
function readPeakLightsForm(f: CourtForm): CourtPeakLights | undefined {
  const pair = (from: string, until: string): { from: number; until: number } | null | undefined => {
    if (from.trim() === "" && until.trim() === "") return null;
    const a = parseClock(from);
    const b = parseClock(until);
    return a === null || b === null ? undefined : { from: a, until: b };
  };
  const weekday = pair(f.weekdayFrom, f.weekdayUntil);
  const weekend = pair(f.weekendFrom, f.weekendUntil);
  if (weekday === undefined || weekend === undefined) return undefined;
  let lights: { perHour: number; fromMin: number } | null = null;
  if (f.lightsFee.trim() !== "" || f.lightsFrom.trim() !== "") {
    const from = parseClock(f.lightsFrom);
    const fee = Number(f.lightsFee);
    if (from === null || !Number.isFinite(fee) || fee <= 0) return undefined;
    lights = { perHour: fee, fromMin: from };
  }
  return { ownPeak: weekday || weekend ? { weekday, weekend } : null, lights };
}

interface PreviewDay {
  date: string;
  kind: "weekday" | "weekend";
  closed: boolean;
  bands: { start: number; end: number; before: number; after: number; lights: number }[];
}

/** A court's rates, or its own hours, from a later date: the form, and every court's changes waiting to apply. */
export function CourtChangesFromDate({ venueId, courts }: { venueId: number; courts: Court[] }) {
  const t = useStaffT();
  const [confirmDialog, ask] = useConfirm();
  const days = useDayNames();
  const formFor = (court: Court, kind: CourtForm["kind"] = "rates"): CourtForm => ({
    id: null,
    kind,
    courtId: court.id,
    from: tomorrow(),
    offPeak: text(court.offPeakRate),
    peak: text(court.peakRate),
    memberOffPeak: text(court.memberOffPeakRate),
    memberPeak: text(court.memberPeakRate),
    activities: Object.fromEntries(court.activities.filter((a) => a.sport !== court.sport).map((a) => [a.sport, { off: text(a.offPeakRate), peak: text(a.peakRate) }])),
    weekHours: "",
    allSport: false,
    peakLights: false,
    ...peakLightsFields(peakLightsOn(court, tomorrow())),
  });
  const [listing, setListing] = useState<CourtListing[] | null>(null);
  // The prices previewed, for the form as it was then: shown only while the form is unchanged.
  const [previewed, setPreview] = useState<{ form: string; days: PreviewDay[] } | null>(null);
  // What is typed beside the court's own values or the change opened: unsaved, it is asked about before it is lost (./unsaved.tsx).
  const [form, setForm, takeForm] = useDraft<CourtForm>(() => formFor(courts[0]));
  const [refused, setRefused] = useState<{ error: string; stranded: Stranded[] } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // What an action did is said as well as shown (docs/development/design-system.md#announcing).
  useEffect(() => {
    if (notice) announce(notice);
  }, [notice]);
  const [busy, setBusy] = useState(false);
  const court = courts.find((c) => c.id === form.courtId) ?? courts[0];
  // The other courts of its sport, for the same rates on all of them at once (all or none).
  const others = courts.filter((c) => c.sport === court.sport && c.id !== court.id);
  const together = form.kind === "rates" && form.id === null && form.allSport && others.length > 0;
  const preview = previewed && previewed.form === JSON.stringify(form) ? previewed.days : null;

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/venues/${venueId}/court-changes`, { cache: "no-store" });
    const data = await readJson(res);
    if (res.ok) setListing(data.courts);
  }, [venueId]);
  useEffect(() => {
    void load();
  }, [load]);

  const money = (v: string) => (v.trim() === "" ? null : Number(v));
  /** The set of rates as the server takes it; null (said why) where the peak hours or lights cannot be read. */
  const ratesBody = () => {
    const peakLights = form.peakLights ? readPeakLightsForm(form) : null;
    if (peakLights === undefined) {
      setRefused({ error: t("lt.ct.badTime") + " " + t("lt.ct.badLights"), stranded: [] });
      return null;
    }
    return {
      kind: "rates",
      from: form.from,
      offPeakRate: Number(form.offPeak),
      peakRate: Number(form.peak),
      memberOffPeakRate: money(form.memberOffPeak),
      memberPeakRate: money(form.memberPeak),
      activities: Object.entries(form.activities).map(([sport, r]) => ({ sport, offPeakRate: money(r.off), peakRate: money(r.peak) })),
      ...(peakLights ? { peakLights } : {}),
    };
  };

  /** What an hour would cost from then, beside the price without this change (nothing saved). */
  async function showPreview() {
    setNotice(null);
    const rates = ratesBody();
    if (!rates) return;
    setBusy(true);
    const res = await fetch(`/api/admin/courts/${form.courtId}/changes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...rates, preview: true, ...(form.id ? { id: form.id } : {}) }),
    });
    const data = await readJson(res);
    setBusy(false);
    if (!res.ok) {
      setPreview(null);
      setRefused({ error: t.err(data, t("r9b.previewFailed")), stranded: [] });
      return;
    }
    setRefused(null);
    setPreview({ form: JSON.stringify(form), days: Array.isArray(data?.days) ? (data.days as PreviewDay[]) : [] });
  }

  async function save() {
    let body: unknown;
    if (form.kind === "rates") {
      const rates = ratesBody();
      if (!rates) return;
      body = { ...rates, ...(together ? { alsoCourtIds: others.map((c) => c.id) } : {}) };
    } else body = { kind: "hours", from: form.from, weekHours: form.weekHours.trim() === "" ? null : JSON.parse(form.weekHours) };
    setBusy(true);
    setNotice(null);
    const out = await send(`/api/admin/courts/${form.courtId}/changes${form.id ? `/${form.id}` : ""}`, form.id ? "PATCH" : "POST", body);
    setBusy(false);
    setRefused(out ? { error: batchRefusal(t, out.body), stranded: out.stranded } : null);
    if (!out) {
      setNotice(together ? t.plural("r9b.savedForCourts", others.length + 1, { date: form.from }) : t("r9b.saved", { date: form.from }));
      takeForm(formFor(court, form.kind));
      setPreview(null);
      await load();
    }
  }

  async function withdraw(courtId: number, id: number, from: string) {
    if (!(await ask({ title: t("r9b.withdrawTitle", { date: longDate(from, t.locale) }), body: t("r9b.withdrawBody"), confirmLabel: t("r9b.withdraw"), cancelLabel: t("c.neverMind") }))) return;
    const out = await send(`/api/admin/courts/${courtId}/changes/${id}`, "DELETE");
    setRefused(out ? { error: t.err(out.body as never), stranded: out.stranded } : null);
    if (!out) {
      setNotice(t("r9b.withdrawn"));
      await load();
    }
  }

  const ratesText = (r: CourtRateChange) =>
    [
      t("r9b.ratesLine", { off: r.offPeakRate, peak: r.peakRate }),
      ...(r.memberOffPeakRate !== null || r.memberPeakRate !== null ? [t("r9b.memberLine", { off: r.memberOffPeakRate ?? "—", peak: r.memberPeakRate ?? "—" })] : []),
      ...r.activities.filter((a) => a.offPeakRate !== null).map((a) => `${sportLabel(t.customer, a.sport)}: ${t("r9b.ratesLine", { off: a.offPeakRate!, peak: a.peakRate! })}`),
      ...(r.peakLights ? [peakLightsText(r.peakLights)] : []),
    ].join(" · ");
  const windowText = (w: { from: number; until: number } | null | undefined) =>
    w ? `${formatMinute(w.from, t.locale)}–${formatMinute(w.until, t.locale)}` : t("r9b.venues");
  const peakLightsText = (p: CourtPeakLights) =>
    t("r9b.peakLightsLine", {
      weekday: windowText(p.ownPeak?.weekday),
      weekend: windowText(p.ownPeak?.weekend),
      lights: p.lights ? t("r9b.lightsLine", { fee: moneyText(p.lights.perHour), time: formatMinute(p.lights.fromMin, t.locale) }) : t("lt.ct.none"),
    });
  const ownHoursText = (h: CourtHoursChange) =>
    h.weekHours === null
      ? t("r9b.hoursVenue")
      : h.weekHours
          .map((d, i) => (d === null ? null : d === "closed" ? `${days[i]}: ${t("vn.closedEveryWeek")}` : `${days[i]}: ${formatMinute(d.open, t.locale)}–${formatMinute(d.close, t.locale)}`))
          .filter((x): x is string => x !== null)
          .join(" · ");

  const rateField = (label: string, value: string, set: (v: string) => void) => (
    <label className="flex flex-col font-medium text-fg-muted">
      {label}
      <input type="number" step={0.01} min={0} value={value} onChange={(e) => set(e.target.value)} placeholder="—" className={`mt-1 w-24 ${input}`} />
    </label>
  );

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-600 shadow-sm">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-900">{t("r9b.rates.title")}</h3>
        <HelpTip place="courts.dated" venueId={venueId} />
      </div>
      <p className="mt-1 text-sm text-slate-500">{t("r9b.rates.intro")}</p>
      {listing && (
        <div className="mt-2">
          <p className="font-semibold text-slate-700">{t("r9b.upcoming")}</p>
          {listing.length === 0 ? (
            <p className="text-slate-500">{t("r9b.none")}</p>
          ) : (
            <ul className="mt-1 space-y-1">
              {listing.flatMap((l) => [
                ...l.rates.map((r) => (
                  <li key={`r${r.id}`} className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{l.court}</span>
                    <span>{t("r9b.fromDate", { date: r.from })}</span>
                    <span>{ratesText(r)}</span>
                    <button
                      type="button"
                      onClick={() => guardLeave(() => {
                        const c = courts.find((x) => x.id === l.courtId) ?? court;
                        takeForm({
                          ...formFor(c),
                          id: r.id,
                          from: r.from,
                          offPeak: text(r.offPeakRate),
                          peak: text(r.peakRate),
                          memberOffPeak: text(r.memberOffPeakRate),
                          memberPeak: text(r.memberPeakRate),
                          activities: {
                            ...formFor(c).activities,
                            ...Object.fromEntries(r.activities.map((a) => [a.sport, { off: text(a.offPeakRate), peak: text(a.peakRate) }])),
                          },
                          peakLights: !!r.peakLights,
                          ...peakLightsFields(r.peakLights ?? peakLightsOn(c, r.from)),
                        });
                        setPreview(null);
                      })}
                      className="font-medium text-brand-700 underline"
                    >
                      {t("r9b.edit")}
                    </button>
                    <button type="button" onClick={() => withdraw(l.courtId, r.id, r.from)} className="font-medium text-red-700 underline">
                      {t("r9b.withdraw")}
                    </button>
                  </li>
                )),
                ...l.hours.map((h) => (
                  <li key={`h${h.id}`} className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{l.court}</span>
                    <span>{t("r9b.fromDate", { date: h.from })}</span>
                    <span>{t("r9b.kindHours")}: {ownHoursText(h)}</span>
                    <button
                      type="button"
                      onClick={() => guardLeave(() => {
                        const c = courts.find((x) => x.id === l.courtId) ?? court;
                        takeForm({ ...formFor(c, "hours"), id: h.id, from: h.from, weekHours: h.weekHours ? JSON.stringify(h.weekHours) : "" });
                      })}
                      className="font-medium text-brand-700 underline"
                    >
                      {t("r9b.edit")}
                    </button>
                    <button type="button" onClick={() => withdraw(l.courtId, h.id, h.from)} className="font-medium text-red-700 underline">
                      {t("r9b.withdraw")}
                    </button>
                  </li>
                )),
              ])}
            </ul>
          )}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="flex flex-col font-medium text-fg-muted">
          {t("ct.col.court")}
          <select
            value={form.courtId}
            disabled={form.id !== null}
            onChange={(e) => {
              const next = courts.find((c) => c.id === Number(e.target.value)) ?? court;
              // Another court's form replaces this one: asked first while it holds edits (B271).
              guardLeave(() => {
                setPreview(null);
                takeForm(formFor(next, form.kind));
              });
            }}
            className={`mt-1 ${input}`}
          >
            {courts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col font-medium text-fg-muted">
          {t("r9b.kind")}
          <select value={form.kind} disabled={form.id !== null} onChange={(e) => {
              const kind = e.target.value as CourtForm["kind"];
              guardLeave(() => {
                setPreview(null);
                takeForm(formFor(court, kind));
              });
            }} className={`mt-1 ${input}`}>
            <option value="rates">{t("r9b.kindRates")}</option>
            <option value="hours">{t("r9b.kindHours")}</option>
          </select>
        </label>
        <label className="flex flex-col font-medium text-fg-muted">
          {t("r9b.from")}
          <input
            type="date"
            min={tomorrow()}
            value={form.from}
            onChange={(e) => {
              setPreview(null);
              setForm({ ...form, from: e.target.value, ...(form.peakLights ? {} : peakLightsFields(peakLightsOn(court, e.target.value))) });
            }}
            className={`mt-1 ${input}`}
          />
          <StaffDateWords value={form.from} />
        </label>
        {form.kind === "rates" && (
          <>
            {rateField(t("ct.col.offPeak"), form.offPeak, (v) => setForm({ ...form, offPeak: v }))}
            {rateField(t("ct.col.peak"), form.peak, (v) => setForm({ ...form, peak: v }))}
            {rateField(t("ct.col.memberOffPeak"), form.memberOffPeak, (v) => setForm({ ...form, memberOffPeak: v }))}
            {rateField(t("ct.col.memberPeak"), form.memberPeak, (v) => setForm({ ...form, memberPeak: v }))}
          </>
        )}
      </div>
      {form.kind === "rates" && form.id === null && others.length > 0 && (
        <label className="mt-2 flex items-center gap-1.5 font-medium text-slate-600" title={t("r9b.allSportHint")}>
          <input type="checkbox" checked={form.allSport} onChange={(e) => setForm({ ...form, allSport: e.target.checked })} />
          {t("r9b.allSport", { n: others.length + 1, sport: sportLabel(t.customer, court.sport) })}
        </label>
      )}
      {form.kind === "rates" && Object.keys(form.activities).length > 0 && (
        <div className="mt-2 flex flex-wrap items-end gap-3">
          {Object.entries(form.activities).map(([sport, r]) => (
            <fieldset key={sport} className="flex flex-wrap items-end gap-1 rounded-md border border-slate-200 p-2">
              <legend className="px-1">{t("r9b.activityRates", { activity: sportLabel(t.customer, sport) })}</legend>
              {rateField(t("r9b.offPeak"), r.off, (v) => setForm({ ...form, activities: { ...form.activities, [sport]: { ...r, off: v } } }))}
              {rateField(t("r9b.peak"), r.peak, (v) => setForm({ ...form, activities: { ...form.activities, [sport]: { ...r, peak: v } } }))}
            </fieldset>
          ))}
        </div>
      )}
      {form.kind === "rates" && (
        <fieldset className="mt-2 rounded-md border border-slate-200 p-2" data-testid="dated-peak-lights">
          <legend className="px-1">
            <label className="flex items-center gap-1.5 font-medium text-slate-600">
              <input type="checkbox" checked={form.peakLights} onChange={(e) => setForm({ ...form, peakLights: e.target.checked })} />
              {t("r9b.peakLights")}
            </label>
          </legend>
          {!form.peakLights ? (
            <p className="text-slate-500">{t("r9b.peakLightsHint")}</p>
          ) : (
            <div className="flex flex-wrap items-end gap-3">
              {(
                [
                  ["weekdayFrom", "weekdayUntil", t("lt.ct.weekday")],
                  ["weekendFrom", "weekendUntil", t("lt.ct.weekend")],
                ] as const
              ).map(([a, b, label]) => (
                <span key={a} className="flex flex-col font-medium text-slate-500">
                  {label}
                  <span className="mt-1 flex items-center gap-1">
                    <input value={form[a]} onChange={(e) => setForm({ ...form, [a]: e.target.value })} aria-label={`${label}: ${t("r9b.from")}`} placeholder={t("lt.ct.venues")} inputMode="numeric" className={`w-16 ${input}`} />–
                    <input value={form[b]} onChange={(e) => setForm({ ...form, [b]: e.target.value })} aria-label={`${label}: ${t("r9b.until")}`} inputMode="numeric" className={`w-16 ${input}`} />
                  </span>
                </span>
              ))}
              <span className="flex flex-col font-medium text-slate-500">
                {t("lt.ct.lights")}
                <span className="mt-1 flex items-center gap-1">
                  <input value={form.lightsFee} onChange={(e) => setForm({ ...form, lightsFee: e.target.value })} aria-label={t("lt.ct.lights")} placeholder={t("lt.ct.none")} inputMode="decimal" className={`w-16 ${input}`} />
                  {t("lt.ct.perHourFrom")}
                  <input value={form.lightsFrom} onChange={(e) => setForm({ ...form, lightsFrom: e.target.value })} aria-label={`${t("lt.ct.lights")}: ${t("r9b.from")}`} placeholder="19:00" inputMode="numeric" className={`w-16 ${input}`} />
                </span>
              </span>
            </div>
          )}
        </fieldset>
      )}
      {form.kind === "rates" && form.from && <p className="mt-2 font-medium text-slate-700">{t("r9b.effective", { date: longDate(form.from, t.locale) })}</p>}
      {form.kind === "rates" && preview && (
        <ScrollRegion label={t("r9b.previewTitle", { date: longDate(form.from, t.locale) })} className="mt-2" data-testid="dated-rates-preview">
          <p className="font-semibold text-slate-700">{t("r9b.previewTitle", { date: longDate(form.from, t.locale) })}</p>
          {preview.map((d) => (
            <div key={d.date} className="mt-1">
              <p className="font-medium text-slate-600">
                {d.closed ? t("r9b.previewClosed", { date: longDate(d.date, t.locale) }) : t(d.kind === "weekend" ? "r9b.previewWeekend" : "r9b.previewWeekday", { date: longDate(d.date, t.locale) })}
              </p>
              {!d.closed && (
                <table className="text-xs">
                  <tbody>
                    {d.bands.map((b) => (
                      <tr key={b.start} className={b.before !== b.after ? "font-semibold text-slate-900" : ""}>
                        <td className="pr-3">
                          {formatMinute(b.start, t.locale)}–{formatMinute(b.end, t.locale)}
                        </td>
                        <td className="pr-2 text-right">{moneyText(b.before)}</td>
                        <td className="pr-2">→</td>
                        <td className="pr-2 text-right">{moneyText(b.after)}</td>
                        <td className="text-slate-500">{b.lights > 0 ? t("r9b.previewLights", { amount: moneyText(b.lights) }) : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ))}
        </ScrollRegion>
      )}
      {form.kind === "hours" && <CourtWeekHours value={form.weekHours} onChange={(weekHours) => setForm({ ...form, weekHours })} />}
      {refused && <div className="mt-2"><Refused {...refused} /></div>}
      {notice && <p className="mt-2 text-emerald-700">{notice}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" disabled={busy || !form.from} onClick={save} className="rounded-md bg-brand-600 px-3 py-1.5 font-semibold text-white hover:bg-brand-700 disabled:opacity-30">
          {form.id ? t("r9b.saveChange") : t("r9b.save")}
        </button>
        {form.kind === "rates" && (
          <button type="button" disabled={busy || !form.from} onClick={() => void showPreview()} className="rounded-md border border-brand-300 px-3 py-1.5 font-medium text-brand-700 hover:bg-brand-50 disabled:opacity-30">
            {t("r9b.preview")}
          </button>
        )}
        {form.id && (
          <button type="button" onClick={() => { takeForm(formFor(court, form.kind)); setPreview(null); }} className="rounded-md border border-slate-200 px-3 py-1.5 font-medium">
            {t("c.cancel")}
          </button>
        )}
      </div>
      {confirmDialog}
    </section>
  );
}
