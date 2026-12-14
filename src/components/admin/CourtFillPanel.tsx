"use client";

import { useState } from "react";
import { sportLabel } from "@/lib/i18n";
import { courtSports } from "@/lib/court-activities";
import { addDays, todayISO } from "@/lib/time";
import { formatMinute } from "@/lib/interval";
import { money, shortDate } from "@/lib/region";
import type { FillReport, FillSlot } from "@/lib/court-fill";
import type { ManagedVenue } from "./shared";
import { useStaffT } from "./StaffLanguage";
import { StaffDateWords } from "./StaffDateWords";
import { useAnnounce } from "./useAnnounce";
import { readJson } from "@/lib/read-response";
import { buttonClass } from "@/components/ui/Button";

type Offer = { date: string; sport: string; startMin: number; code: string; used: number; limit: number | null; status: string; percent: number; confirmedBookings: number; bookingValue: number; discountGiven: number };
type Data = FillReport & { offers: Offer[] };
const field = "min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
// Staff density (docs/development/design-system.md#buttons): 32 px with a mouse, 44 px to a finger.
const button = buttonClass({ variant: "secondary", size: "sm" });
const quiet = buttonClass({ variant: "quiet", size: "sm" });

export function CourtFillPanel({ venues }: { venues: ManagedVenue[] }) {
  const t = useStaffT();
  const listed = venues.filter(v => v.access === "public" && v.publishedAt && !v.suspendedAt && !v.closedMarkedAt);
  const [venueId, setVenueId] = useState(listed[0]?.id ?? 0);
  const venue = listed.find(v => v.id === venueId);
  const sports = [...new Set((venue?.courts ?? []).filter(c => !c.classesOnly).flatMap(courtSports))];
  const [sport, setSport] = useState(sports[0] ?? "");
  const today = todayISO(venue?.timeZone);
  const [date, setDate] = useState(today);
  const [data, setData] = useState<Data | null>(null);
  const [selected, setSelected] = useState<FillSlot | null>(null);
  const [percent, setPercent] = useState("10");
  const [confirmed, setConfirmed] = useState(false);
  const [social, setSocial] = useState<FillSlot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const time = (m: number) => formatMinute(m, t.locale) + "–" + formatMinute(m + 60, t.locale);
  const clear = () => { setData(null); setSelected(null); setSocial(null); setConfirmed(false); setError(null); setCreated(null); };
  // The outcome, refused or the offer made, is shown in a line below and said here once (docs/development/design-system.md#announcing).
  const createdLine = created ? t("fill.created", { code: created }) : null;
  useAnnounce(error);
  useAnnounce(createdLine);
  // What a refused answer said (thrown below), or the panel's own line where the request never reached the app.
  const refusal = (e: unknown) => (e instanceof Error && !(e instanceof TypeError) && e.message ? e.message : t("fill.error"));

  async function load() {
    const res = await fetch("/api/admin/court-fill?" + new URLSearchParams({ venueId: String(venueId), sport, date }), { cache: "no-store" });
    const body = await readJson(res);
    if (!res.ok) throw new Error(t.err(body, t("fill.error")));
    setData(body as Data);
  }
  async function scan() {
    clear();
    setBusy(true);
    try { await load(); } catch (e) { setError(refusal(e)); } finally { setBusy(false); }
  }
  async function approve() {
    if (!selected || !confirmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/court-fill", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, sport, date, startMin: selected.startMin, percent: Number(percent), expectedTotal: selected.total, confirmed: true }) });
      const made = await readJson(res);
      if (!res.ok) throw new Error(t.err(made, t("fill.error")));
      setCreated(made.code);
      setSelected(null);
      setConfirmed(false);
      await load();
    } catch (e) { setError(refusal(e)); } finally { setBusy(false); }
  }

  if (listed.length === 0) return null;
  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4" data-testid="court-fill">
    <div>
      <h2 className="text-xl font-bold">{t("fill.title")}</h2>
      <p className="text-sm text-slate-600">{t("fill.intro")}</p>
    </div>
    <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); void scan(); }}>
      <label className="flex flex-col gap-1 text-sm">{t("fill.venue")}
        <select className={field} value={venueId} disabled={busy} onChange={e => {
          const id = Number(e.target.value);
          const next = listed.find(v => v.id === id);
          setVenueId(id);
          setSport((next?.courts ?? []).filter(c => !c.classesOnly).flatMap(courtSports)[0] ?? "");
          setDate(todayISO(next?.timeZone)); clear();
        }}>{listed.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
      </label>
      <label className="flex flex-col gap-1 text-sm">{t("fill.sport")}
        <select className={field} value={sport} disabled={busy} onChange={e => { setSport(e.target.value); clear(); }}>
          {sports.map(s => <option key={s} value={s}>{sportLabel(t.customer, s)}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">{t("fill.date")}
        <input required type="date" className={field} value={date} min={today} max={addDays(today, 6)} disabled={busy} onChange={e => { setDate(e.target.value); clear(); }} />
        <StaffDateWords value={date} />
      </label>
      <button type="submit" disabled={busy || !sport || !venue} className={button}>{t("fill.scan")}</button>
    </form>
    {busy && <p role="status" className="text-sm">{t("fill.loading")}</p>}
    {error && <p className="text-sm text-red-700">{error}</p>}
    {createdLine && <p className="text-sm font-semibold text-brand-700">{createdLine}</p>}
    {data && <>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-slate-200 p-3">
          <p className="text-sm text-slate-600">{t("fill.hours")}</p>
          <p className="text-2xl font-bold tabular-nums">{t("fill.hoursValue", { free: data.freeCourtHours, open: data.openCourtHours })}</p>
          <p className="text-xs text-slate-600">{t(data.bookable ? "fill.hoursNote" : "fill.notBookable")}</p>
        </div>
        <div className="rounded-lg border border-slate-200 p-3">
          <p className="text-sm text-slate-600">{t("fill.demand", { area: data.area })}</p>
          <p className="text-2xl font-bold tabular-nums">{data.demand ?? "—"}</p>
          <p className="text-xs text-slate-600">{t(data.demand ? "fill.demandNote" : "fill.suppressed")}</p>
        </div>
      </div>
      <h3 className="font-semibold">{t("fill.slots")}</h3>
      {data.slots.length === 0 ? <p className="text-sm">{t("fill.empty")}</p> : <ul className="divide-y divide-slate-200">
        {data.slots.map(s => <li key={s.startMin} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div>
            <p className="font-semibold">{time(s.startMin)} · {t("fill.courtsFree", { n: s.freeCourts })}</p>
            <p className="text-sm text-slate-600">{s.total !== null && s.courtName ? t("fill.from", { price: money(s.total), court: s.courtName }) + " · " : ""}{t(s.offPeak ? "fill.offPeak" : "fill.peak")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!s.offer && s.offPeak && s.total !== null && <button disabled={busy} type="button" className={button} aria-expanded={selected?.startMin === s.startMin} onClick={() => { setSelected(s); setConfirmed(false); setSocial(null); setPercent("10"); }}>{t("fill.prepareOffer")}</button>}
            {s.offer && <span className="text-sm font-semibold">{s.offer.code}</span>}
            <button disabled={busy} type="button" className={quiet} aria-expanded={social?.startMin === s.startMin} onClick={() => { setSocial(s); setSelected(null); setConfirmed(false); }}>{t("fill.prepareSocial")}</button>
          </div>
          {/* The review opens under the hour it is for, where the manager is looking, not past the end of the list. */}
          {selected?.startMin === s.startMin && <div className="mt-2 w-full space-y-3 rounded-lg border border-brand-200 p-4">
            <h3 className="font-semibold">{t("fill.reviewOffer")}</h3>
            <p className="text-sm">{venue?.name} · {sportLabel(t.customer, sport)} · {shortDate(date, t.locale, true)} · {time(selected.startMin)}</p>
            <label className="flex flex-col gap-1 text-sm">{t("fill.discount")}
              <input autoFocus type="number" min={5} max={30} step={1} className={field} value={percent} disabled={busy} onChange={e => { setPercent(e.target.value); setConfirmed(false); }} />
            </label>
            {selected.total !== null && Number.isInteger(Number(percent)) && Number(percent) >= 5 && Number(percent) <= 30 && <p className="text-sm">{t("fill.preview", { price: money(selected.total * (1 - Number(percent) / 100)) })}</p>}
            <p className="text-sm text-slate-600">{t("fill.offerScope")}</p>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)}/>{t("fill.confirm")}</label>
            <button type="button" disabled={busy || !confirmed || !Number.isInteger(Number(percent)) || Number(percent) < 5 || Number(percent) > 30} onClick={() => void approve()} className={buttonClass({ variant: "primary", size: "sm" })}>{t("fill.approve")}</button>
          </div>}
          {social?.startMin === s.startMin && <div className="mt-2 w-full space-y-2 rounded-lg border border-slate-200 p-4">
            <h3 className="font-semibold">{t("fill.socialDraft")}</h3>
            <textarea autoFocus aria-label={t("fill.socialDraft")} readOnly rows={4} className={field + " w-full"} value={t("fill.socialText", { sport: sportLabel(t.customer, sport), venue: venue?.name ?? "", date: shortDate(date, t.locale, true), time: time(s.startMin) })}/>
            <p className="text-sm text-slate-600">{t("fill.socialNote")}</p>
          </div>}
        </li>)}
      </ul>}
      <h3 className="font-semibold">{t("fill.history")}</h3>
      <p className="text-xs text-slate-600">{t("fill.historyNote")}</p>
      {data.offers.length === 0 ? <p className="text-sm">{t("fill.noOffers")}</p> : <ul className="divide-y divide-slate-200">
        {data.offers.map(o => <li key={o.code} className="space-y-1 py-3">
          <p className="font-semibold">{o.code} · {o.percent}% · {sportLabel(t.customer, o.sport)}</p>
          <p className="text-sm">{shortDate(o.date, t.locale, true)} · {time(o.startMin)} · {t("fill.uses", { n: o.used, max: o.limit ?? 1 })}{o.status === "void" ? " · " + t("fill.withdrawn") : ""}</p>
          <p className="text-sm text-slate-600">{t("fill.observed", { n: o.confirmedBookings, value: money(o.bookingValue), discount: money(o.discountGiven) })}</p>
        </li>)}
      </ul>}
      <a href={`/admin?tab=venues&venue=${venueId}#venue-marketing`} className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline">{t("fill.marketing")}</a>
      <p className="text-xs text-slate-600">{t("fill.marketingNote")}</p>
    </>}
  </section>;
}
