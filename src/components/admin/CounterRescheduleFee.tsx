"use client";

import { useState } from "react";
import { readJson } from "@/lib/read-response";
import type { Booking, CounterMethod } from "@/lib/types";
import type { RescheduleOption } from "@/lib/store";
import type { MoveMoney } from "@/lib/move-money";
import type { RescheduleCounterQuote } from "@/lib/reschedule-policy";
import { formatMinute } from "@/lib/interval";
import { money } from "@/lib/region";
import { todayISO, addDays } from "@/lib/time";
import { useStaffT } from "./StaffLanguage";
import { useAnnounce } from "./useAnnounce";
import { StaffDateWords } from "./StaffDateWords";

type Source = { expectedCents: number; expectedDate: string; expectedStart: number; expectedCourtId: number; expectedChanges: number };
const endpoint = "/api/admin/reschedule-counter-fee";
const methods = ["cash", "qr", "transfer", "card"] as const;
const methodPhrases = { cash: "cxl.rescheduleFeeCash", qr: "cxl.rescheduleFeeQr", transfer: "cxl.rescheduleFeeTransfer", card: "cxl.rescheduleFeeCard" } as const;

export function CounterRescheduleFee({ booking, onDone }: { booking: Booking; onDone: (notice: string) => void }) {
  const t = useStaffT();
  const [date, setDate] = useState(booking.date < todayISO() ? todayISO() : booking.date);
  const [source, setSource] = useState<Source | null>(null);
  const [options, setOptions] = useState<RescheduleOption[]>([]);
  const [selected, setSelected] = useState("");
  const [quote, setQuote] = useState<MoveMoney | null>(null);
  const [expectedMoney, setExpectedMoney] = useState<RescheduleCounterQuote | null>(null);
  // How the fee was taken (X1-2): asked each time, never assumed.
  const [via, setVia] = useState<CounterMethod | "">("");
  const [received, setReceived] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useAnnounce(error);
  const option = options.find((o) => selected === o.courtId + ":" + o.startMin);
  function reset() { setQuote(null); setExpectedMoney(null); setReceived(false); setError(null); }
  async function load() {
    reset(); setSource(null); setOptions([]); setSelected(""); setBusy(true);
    try {
      const url = endpoint + "?code=" + encodeURIComponent(booking.code);
      const status = await fetch(url, { cache: "no-store" });
      const info = await readJson(status);
      if (!status.ok) throw new Error(t.err(info, t("cxl.rescheduleFeeError")));
      if (!info.source.expectedCents) { setSource(info.source); return; }
      const res = await fetch(url + "&date=" + date, { cache: "no-store" });
      const body = await readJson(res);
      if (!res.ok) throw new Error(t.err(body, t("cxl.rescheduleFeeError")));
      setSource(body.source); setOptions(body.options);
    } catch (err) { setError(err instanceof Error ? err.message : t("cxl.rescheduleFeeError")); }
    finally { setBusy(false); }
  }
  async function send(preview: boolean) {
    if (!option || !source || (!preview && (!quote || !received || !expectedMoney || !via))) return;
    setBusy(true); setError(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: booking.code, date, start: option.startMin, courtId: option.courtId, ...source, preview, ...(preview ? {} : { via, received: true, expectedMoney }) }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(t.err(body, t("cxl.rescheduleFeeError")));
      if (preview) { setQuote(body.preview.money); setExpectedMoney(body.expectedMoney); setReceived(false); }
      else onDone(t("cxl.rescheduleFeeDone", { number: body.money.rescheduleFeeReceipt?.number ?? "" }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cxl.rescheduleFeeError"));
      setQuote(null); setExpectedMoney(null); setReceived(false);
    } finally { setBusy(false); }
  }
  const input = "rounded-md border border-slate-300 px-2 py-1 text-sm";
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
      <h3 className="font-semibold">{t("cxl.rescheduleFeePanel")}</h3>
      <p className="mt-1 text-xs text-slate-500">{t("cxl.rescheduleFeeNote")}</p>
      <label className="mt-2 flex flex-wrap items-center gap-2">
        {t("cxl.rescheduleFeeDate")}
        <input type="date" min={todayISO()} max={addDays(todayISO(), 90)} value={date} disabled={busy} className={input}
          onChange={(e) => { if (e.target.value) { setDate(e.target.value); setSource(null); setOptions([]); setSelected(""); reset(); } }} />
        <StaffDateWords value={date} />
      </label>
      <button type="button" className="mt-2 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium" disabled={busy} onClick={() => void load()}>{t("cxl.rescheduleFeeLoad")}</button>
      {source && source.expectedCents === 0 && <p className="mt-2">{t("cxl.rescheduleFeeNoDue")}</p>}
      {source && source.expectedCents > 0 && (
        <>
          <p className="mt-2 font-medium">{t.customer("resched.feeSeparate", { amount: money(source.expectedCents / 100) })}</p>
          <label className="mt-2 flex flex-wrap items-center gap-2">
            {t("cxl.rescheduleFeeTime")}
            <select value={selected} disabled={busy} className={input} onChange={(e) => { setSelected(e.target.value); reset(); }}>
              <option value="">{t.customer(options.length === 0 ? "resched.none" : "resched.day")}</option>
              {options.map((o) => <option key={o.courtId + ":" + o.startMin} value={o.courtId + ":" + o.startMin}>{formatMinute(o.startMin, t.locale)} · {o.courtName} · {money(o.price)}</option>)}
            </select>
          </label>
          <button type="button" className="mt-2 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium" disabled={busy || !option} onClick={() => void send(true)}>{t("cxl.rescheduleFeePreview")}</button>
          {quote && (
            <div className="mt-3 rounded-lg border border-slate-200 p-2">
              <p>{t("cxl.rescheduleFeePrice", { amount: money(quote.newPrice) })}</p>
              <p>{t("cxl.rescheduleFeeDiff", { amount: money(quote.difference) })}</p>
              {quote.refund && <p>{t.customer(quote.refund.how === "online" ? "mv67.refundOnline" : quote.refund.how === "credit" ? "mv67.refundCredit" : "mv67.refundCounter", { amount: money(quote.refund.amount), old: money(quote.oldPrice), new: money(quote.newPrice) })}</p>}
              <p className="font-semibold">{t.customer("resched.feeSeparate", { amount: money(quote.rescheduleFee ?? source.expectedCents / 100) })}</p>
              <label className="mt-2 flex flex-wrap items-center gap-2">{t("cxl.rescheduleFeeMethod")}
                <select value={via} disabled={busy} className={input} onChange={(e) => { setVia(e.target.value as CounterMethod | ""); setReceived(false); }}><option value="">{t("p8b.via.choose")}</option>{methods.map((m) => <option key={m} value={m}>{t(methodPhrases[m])}</option>)}</select>
              </label>
              <label className="mt-2 flex gap-2"><input type="checkbox" checked={received} disabled={busy} onChange={(e) => setReceived(e.target.checked)} />{t("cxl.rescheduleFeePaid")}</label>
              <button type="button" className="mt-2 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50" disabled={busy || !received || !via} onClick={() => void send(false)}>{t("cxl.rescheduleFeeConfirm")}</button>
            </div>
          )}
        </>
      )}
      {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
    </div>
  );
}
