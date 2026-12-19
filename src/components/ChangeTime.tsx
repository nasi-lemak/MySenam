"use client";

import { readJson } from "@/lib/read-response";
import { withBookingPhone } from "@/lib/booking-phone";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import type { RescheduleOption } from "@/lib/store";
import type { RescheduleAllowance } from "@/lib/reschedule-policy";
import { addDays, todayISO } from "@/lib/time";
import { formatMinute } from "@/lib/interval";
import type { Booking } from "@/lib/types";
import { MAX_ADVANCE_DAYS } from "@/lib/types";
import { money, shortDate } from "@/lib/region";
import type { MovePreview } from "@/lib/game-moves";
import type { DifferenceChoice, MoveMoney } from "@/lib/move-money";
import { DateWords } from "@/components/DateWords";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { announce } from "@/components/ui/Announcer";

/** What a change does to the price, said before it is confirmed (lib/move-money.ts): the price now and at the new time, and where the difference goes. */
function moneyLines(t: ReturnType<typeof useT>, m: MoveMoney): string[] {
  const p = (x: number) => money(x.toFixed(2));
  const vars = { old: p(m.oldPrice), new: p(m.newPrice), amount: p(Math.abs(m.difference)) };
  const lines: string[] = [];
  if (m.settles === "none") lines.push(t("mv67.same", { price: p(m.newPrice) }));
  else if (m.settles === "price") lines.push(t(m.difference > 0 ? "mv67.pay" : "mv67.less", vars));
  else if (m.settles === "refund" && m.refund)
    lines.push(t(m.refund.how === "online" ? "mv67.refundOnline" : m.refund.how === "credit" ? "mv67.refundCredit" : "mv67.refundCounter", { ...vars, amount: p(m.refund.amount) }));
  else if (m.settles === "kept") lines.push(m.difference < 0 ? t("mv67.kept", vars) : m.difference > 0 ? t("mv67.keptDearer", vars) : t("mv67.same", { price: p(m.newPrice) }));
  else if (m.settles === "pass") lines.push(t("mv67.pass"));
  else if (m.settles === "account") lines.push(t("mv67.account", { amount: p(m.account ?? 0) }));
  if (m.lastMinuteLost) lines.push(t("mv67.lastMinuteLost"));
  if (m.rescheduleFee) lines.push(t("resched.feeSeparate", { amount: p(m.rescheduleFee) }));
  return lines;
}

/**
 * Pick a new day and start time for a booking: only times free for its
 * whole length are offered. The same control for a customer (their own
 * booking, by code and phone), for staff (any booking, any court), and for
 * an open game's host. With `preview`, a chosen time is shown first for what
 * it would do (an open game's players, what is owed back, whether they are
 * asked), and a venue's change of a game with players asks for its reason.
 */
export function ChangeTime({
  booking,
  optionsUrl,
  optionsPhone,
  submit,
  preview,
  quote,
  staff = false,
  lastDate,
  onDone,
  onClose,
}: {
  booking: Booking;
  optionsUrl: (date: string) => string;
  /** A customer's booking found by its code: its phone, sent with the options' request in its header, never the address (lib/booking-phone.ts). */
  optionsPhone?: string;
  /** `extra.difference`: staff moving a paid booking cheaper, give the difference back or keep it (lib/move-money.ts). */
  submit: (option: RescheduleOption, date: string, reason?: string, extra?: { difference?: DifferenceChoice }) => Promise<Response>;
  /** What moving there would do, changing nothing (lib/game-moves.ts, previewMove). */
  preview?: (option: RescheduleOption, date: string) => Promise<Response>;
  /** Without `preview`: the price now and at the new time, changing nothing, shown before the customer confirms (the answer's `preview.money`). */
  quote?: (option: RescheduleOption, date: string) => Promise<Response>;
  staff?: boolean;
  /** The last day it may move to: the venue's window for this customer, up to 90 days. */
  lastDate?: string;
  onDone: (booking: Booking, message: string, data?: { money?: MoveMoney }) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [date, setDate] = useState(booking.date < todayISO() ? todayISO() : booking.date);
  const [options, setOptions] = useState<RescheduleOption[] | null>(null);
  const [allowance, setAllowance] = useState<RescheduleAllowance | null>(null);
  const [deadlinePassed, setDeadlinePassed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Synchronous guards also stop two events before React has rendered disabled buttons.
  const choosing = useRef(false);
  const committing = useRef(false);
  // The time chosen, and what moving there would do, before anything changes.
  const [checking, setChecking] = useState<{ option: RescheduleOption; date: string; preview: MovePreview } | null>(null);
  const [reason, setReason] = useState("");
  // A time chosen where the price is quoted first (a customer's own booking, not an open game): what it would do to the price.
  const [quoted, setQuoted] = useState<{ option: RescheduleOption; date: string; money: MoveMoney } | null>(null);
  // Staff moving a paid booking to a cheaper time: the difference given back (the default offered) or kept.
  const [difference, setDifference] = useState<DifferenceChoice>("refund");
  // A customer's list opens near the time they booked (B310): the times more than two hours earlier are folded behind
  // *Earlier times*, so the list does not start at the venue's opening, a long way above it. Folded again for each day.
  const [earlierOpen, setEarlierOpen] = useState(false);
  const [confirmDialog, ask] = useConfirm();
  const length = booking.endMin - booking.startMin;
  // A customer who has paid may not move to a dearer time; staff may.
  const paidLimit = !staff && booking.paymentStatus === "paid";

  useEffect(() => {
    let live = true;
    setOptions(null);
    setError(null);
    setEarlierOpen(false);
    fetch(optionsUrl(date), optionsPhone === undefined ? { cache: "no-store" } : withBookingPhone(optionsPhone))
      .then(async (res) => {
        const data = await readJson(res);
        if (live) {
          setAllowance(staff ? null : (data.allowance as RescheduleAllowance | undefined) ?? null);
          setDeadlinePassed(!staff && !res.ok && (data.code === "RESCHEDULE_CUTOFF" || data.code === "RESCHEDULE_STARTED"));
        }
        if (!res.ok) throw new Error(translateError(t, data) || "Could not load times");
        if (live) setOptions(data.options as RescheduleOption[]);
      })
      .catch((err) => live && setError(err instanceof Error ? err.message : "Could not load times"));
    return () => {
      live = false;
    };
  }, [date, optionsUrl, optionsPhone, staff, t]);

  const when = (o: RescheduleOption, day = date) => `${shortDate(day, t.locale, true)}, ${formatMinute(o.startMin, t.locale)}–${formatMinute(o.startMin + length, t.locale)}`;

  async function choose(o: RescheduleOption) {
    if (choosing.current || committing.current) return;
    choosing.current = true;
    const selectedDate = date;
    setBusy(true);
    try {
      if (preview) {
        setError(null);
        try {
          const res = await preview(o, selectedDate);
          const data = await readJson(res);
          if (!res.ok) throw new Error(translateError(t, data) || "Could not change it");
          const seen = data.preview as MovePreview;
          setDifference(seen.money?.settles === "kept" ? "keep" : "refund");
          setChecking({ option: o, date: selectedDate, preview: seen });
        } catch (err) {
          setError(err instanceof Error ? err.message : "Could not change it");
        }
        return;
      }
      if (quote) {
        setError(null);
        try {
          const res = await quote(o, selectedDate);
          const data = await readJson(res);
          if (!res.ok) throw new Error(translateError(t, data) || "Could not change it");
          setQuoted({ option: o, date: selectedDate, money: (data.preview as { money: MoveMoney }).money });
        } catch (err) {
          setError(err instanceof Error ? err.message : "Could not change it");
        }
        return;
      }
      // Neither previewed nor quoted: asked in the page's own dialog, with what the court time comes to at the new time.
      const yes = await ask({
        title: t("resched.confirm", { code: booking.code, when: when(o, selectedDate) }),
        body:
          o.difference > 0
            ? t("move.dearer", { amount: money(o.difference.toFixed(2)) })
            : o.difference < 0
              ? t("move.cheaper", { amount: money(Math.abs(o.difference).toFixed(2)) })
              : undefined,
        confirmLabel: t("move.confirm"),
        cancelLabel: t("dlg.notNow"),
      });
      if (!yes) return;
      await commit(o, selectedDate);
    } finally {
      choosing.current = false;
      setBusy(false);
    }
  }

  async function commit(o: RescheduleOption, selectedDate: string, why?: string, extra?: { difference?: DifferenceChoice }) {
    if (committing.current) return;
    committing.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = extra ? await submit(o, selectedDate, why, extra) : await submit(o, selectedDate, why);
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || "Could not change it");
      setChecking(null);
      setQuoted(null);
      const m = data.money as MoveMoney | undefined;
      onDone(
        (data.booking as Booking | undefined) ?? booking,
        data.outcome === "proposal"
          ? t("move.proposed")
          : m?.settles === "refund" && m.refund
            ? t("mv67.doneBack", { when: when(o, selectedDate), amount: money(m.refund.amount.toFixed(2)) })
            : t("resched.done", { when: when(o, selectedDate) }),
        m ? { money: m } : undefined
      );
    } catch (err) {
      // The move's outcome is the caller's to say (`onDone`); a refusal is said here, where it is shown.
      const message = err instanceof Error ? err.message : "Could not change it";
      setError(message);
      announce(message);
    } finally {
      committing.current = false;
      setBusy(false);
    }
  }

  const shown = (options ?? []).filter((o) => !paidLimit || o.difference <= 0);
  // Folded only where some times are near or after the one booked: with none, every time is shown.
  const nearFrom = booking.startMin - 120;
  const before = shown.filter((o) => o.startMin < nearFrom);
  const earlier = staff || earlierOpen || before.length === shown.length ? [] : before;
  const listed = earlier.length > 0 ? shown.filter((o) => o.startMin >= nearFrom) : shown;
  const bookingWindowEnd = lastDate ?? addDays(todayISO(), MAX_ADVANCE_DAYS);
  const latest = !staff && allowance?.latestDate && allowance.latestDate < bookingWindowEnd ? allowance.latestDate : bookingWindowEnd;
  const exhausted = !staff && (deadlinePassed || allowance?.remainingChanges === 0 || latest < todayISO() || !!allowance?.feeDueCents);
  const allowanceNotice = !staff && allowance && (allowance.remainingChanges !== null || allowance.latestDate !== null || allowance.noticeHours !== undefined || allowance.feeDueCents !== undefined) ? (
    <div className="mt-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700" data-testid="reschedule-allowance" aria-live="polite">
      {allowance.remainingChanges !== null && (
        <p className="font-medium">{t("resched.remaining", { n: allowance.remainingChanges, total: allowance.maxCustomerChanges ?? 0 })}</p>
      )}
      {allowance.latestDate && <p>{t("resched.latest", { date: allowance.latestDate })}</p>}
      {allowance.noticeHours !== undefined && <p>{t("resched.notice", { n: allowance.noticeHours })}</p>}
      {!!allowance.feeDueCents && <p>{t("resched.feeCounter", { amount: money(allowance.feeDueCents / 100) })}</p>}
      {exhausted && <p className="mt-1">{t("resched.askVenue")}</p>}
    </div>
  ) : null;
  if (checking) {
    const p = checking.preview;
    const span = (x: { date: string; startMin: number; endMin: number; courtName: string }) =>
      `${x.date}, ${formatMinute(x.startMin, t.locale)}–${formatMinute(x.endMin, t.locale)}, ${x.courtName}`;
    const pendingCount = p.pending.invited + p.pending.requested + p.pending.waitlisted + p.pending.offered;
    const needsReason = p.outcome === "venue";
    return (
      <div className="rounded-xl border border-brand-200 bg-brand-50/60 px-4 py-3" data-testid="move-preview">
        <p className="text-sm font-semibold">{t("move.previewTitle")}</p>
        {allowanceNotice}
        <p className="mt-1 text-sm">{t("move.fromTo", { from: span(p.from), to: span(p.to) })}</p>
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-slate-700">
          {p.priceChange > 0 && <li>{t("move.dearer", { amount: money(p.priceChange.toFixed(2)) })}</li>}
          {p.priceChange < 0 && <li>{t("move.cheaper", { amount: money(Math.abs(p.priceChange).toFixed(2)) })}</li>}
          {/* A lesson the venue moves keeps the price agreed: what the new time comes to is shown, never charged (lib/lesson-venue-moves.ts). */}
          {p.keepsAgreedPrice && (
            <li data-testid="keeps-price">
              {p.unchargedDifference > 0
                ? t("clsb.move.keepsPrice", { amount: money(p.unchargedDifference.toFixed(2)) })
                : p.unchargedDifference < 0
                  ? t("clsb.move.keepsPriceLess", { amount: money(Math.abs(p.unchargedDifference).toFixed(2)) })
                  : t("clsb.move.keepsPriceSame")}
            </li>
          )}
          {p.keepsAgreedPrice && <li>{t("clsb.move.adjustHint")}</li>}
          {p.keepsAgreedPrice && <li>{t("clsb.move.told")}</li>}
          {p.money && !p.keepsAgreedPrice && moneyLines(t, p.money).map((line) => <li key={line} data-testid="move-money">{line}</li>)}
          {p.players.length > 0 && <li>{t("move.players", { names: p.players.map((x) => x.name).join(", ") })}</li>}
          {pendingCount > 0 && <li>{t("move.pending", { n: pendingCount })}</li>}
          {p.clashes > 0 && <li>{t("move.clashes", { n: p.clashes })}</li>}
          {p.sharesPaid > 0 && <li>{t("move.shares", { amount: money(p.sharesPaid.toFixed(2)) })}</li>}
          <li>
            {p.outcome === "move"
              ? t("move.now")
              : p.outcome === "proposal"
                ? t("move.propose", {
                    until: p.expiresAt
                      ? new Date(p.expiresAt).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
                      : "",
                  })
                : t("move.venue")}
          </li>
        </ul>
        {p.money?.canKeep && (
          <fieldset className="mt-2 text-xs text-slate-700" data-testid="move-difference">
            <legend className="font-medium">{t("mv67.choose")}</legend>
            <label className="mr-4 inline-flex items-center gap-1">
              <input type="radio" name="difference" checked={difference === "refund"} onChange={() => setDifference("refund")} />
              {t("mv67.choiceRefund")}
            </label>
            <label className="inline-flex items-center gap-1">
              <input type="radio" name="difference" checked={difference === "keep"} onChange={() => setDifference("keep")} />
              {t("mv67.choiceKeep")}
            </label>
          </fieldset>
        )}
        {needsReason && (
          <label className="mt-2 block text-xs font-medium text-slate-700">
            {t("move.reason")}
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
              className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
              data-testid="move-reason"
            />
          </label>
        )}
        {error && <p className="mt-2 text-xs font-medium text-red-700">{error}</p>}
        <div className="mt-3 flex gap-2">
          <button
            disabled={busy || (needsReason && reason.trim().length < 3)}
            onClick={() => void commit(checking.option, checking.date, needsReason ? reason.trim() : undefined, p.money?.canKeep ? { difference } : undefined)}
            className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {t("move.confirm")}
          </button>
          <button disabled={busy} onClick={() => setChecking(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium">
            {t("move.back")}
          </button>
        </div>
      </div>
    );
  }
  if (quoted) {
    return (
      <div className="rounded-xl border border-brand-200 bg-brand-50/60 px-4 py-3" data-testid="move-quote">
        <p className="text-sm font-semibold">{t("mv67.title")}</p>
        {allowanceNotice}
        <p className="mt-1 text-sm">{t("resched.confirm", { code: booking.code, when: when(quoted.option, quoted.date) })}</p>
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-slate-700">
          {moneyLines(t, quoted.money).map((line) => (
            <li key={line} data-testid="move-money">{line}</li>
          ))}
        </ul>
        {error && <p className="mt-2 text-xs font-medium text-red-700">{error}</p>}
        <div className="mt-3 flex gap-2">
          <button
            disabled={busy}
            onClick={() => void commit(quoted.option, quoted.date)}
            className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {t("mv67.confirm")}
          </button>
          <button disabled={busy} onClick={() => setQuoted(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium">
            {t("mv67.back")}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-brand-200 bg-brand-50/60 px-4 py-3">
      <p className="text-sm font-semibold">{t("resched.title")}</p>
      <p className="mt-0.5 text-xs text-slate-600">{t("resched.intro")}</p>
      {allowanceNotice}
      {paidLimit && <p className="mt-1 text-xs text-slate-600">{t("resched.paidNote")}</p>}
      <label className="mt-3 block text-xs font-medium text-slate-700">
        {t("resched.day")}{" "}
        <input
          type="date"
          value={date}
          min={todayISO()}
          max={latest}
          disabled={busy || exhausted}
          onChange={(e) => !choosing.current && !committing.current && e.target.value && setDate(e.target.value)}
          className="ml-1 rounded-md border border-slate-300 px-2 py-1 text-sm"
        />
        <DateWords value={date} />
      </label>
      <div className="mt-3 flex flex-wrap gap-2">
        {options === null && !error && <p className="text-xs text-slate-500">{t("resched.loading")}</p>}
        {options !== null && shown.length === 0 && <p className="text-xs text-slate-600">{t("resched.none")}</p>}
        {earlier.length > 0 && (
          <button type="button" onClick={() => setEarlierOpen(true)} aria-expanded={false}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-brand-500" data-testid="resched-earlier">
            {t("resched.earlier", { n: earlier.length })}
          </button>
        )}
        {listed.map((o) => (
          <button
            key={`${o.startMin}-${o.courtId}`}
            disabled={busy || exhausted}
            onClick={() => choose(o)}
            className="rounded-lg border border-brand-300 bg-white px-3 py-1.5 text-left text-xs font-semibold text-brand-700 hover:bg-brand-100 disabled:opacity-50"
          >
            {formatMinute(o.startMin, t.locale)}–{formatMinute(o.startMin + length, t.locale)}
            <span className="block font-normal text-slate-500">
              {o.courtId !== booking.courtId || staff ? `${o.courtName} · ` : ""}{money(o.price.toFixed(2))}
              {o.difference !== 0 && ` (${o.difference > 0 ? "+" : "−"}${money(Math.abs(o.difference).toFixed(2))})`}
            </span>
          </button>
        ))}
      </div>
      {error && <p className="mt-2 text-xs font-medium text-red-700">{error}</p>}
      <button disabled={busy} onClick={onClose} className="mt-3 text-xs font-medium text-slate-500 hover:text-slate-700">
        {t("resched.close")}
      </button>
      {confirmDialog}
    </div>
  );
}
