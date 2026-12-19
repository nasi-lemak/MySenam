"use client";

import { readJson } from "@/lib/read-response";
import { announce } from "@/components/ui/Announcer";
import { newAttemptKey } from "@/lib/attempt-key";
import { useManagedPeople, useStartingWho, WhoTakesPart, whoBody } from "@/components/WhoTakesPart";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { signedInUser } from "@/components/signed-in";
import { useT } from "@/components/Language";
import PayOnline from "@/components/PayOnline";
import BookingTermsNotice from "@/components/BookingTermsNotice";
import WaiverTick from "@/components/WaiverTick";
import BookingAs, { accountGives } from "@/components/BookingAs";
import { accountDetour } from "@/lib/phone-detour";
import { sportLabel, translateError } from "@/lib/i18n";
import { StoppedBooking, isStoppedAnswer, type StoppedAnswer } from "@/components/StoppedBooking";
import { localTimeOf, money, roundMoney, shortDate } from "@/lib/region";
import { formatMinute } from "@/lib/interval";
import { lengthsUpTo } from "@/lib/booking-rules";
import { MAX_RECUR_WEEKS, type Booking, type PublicPolicy, type Sport, type StartOption } from "@/lib/types";
import type { LinkChannel } from "@/lib/booking-source";
import "@/lib/phrases/venue";

/**
 * A day, a free time with the coach, a length, and who is coming: then a
 * lesson booked. With no coach named (`coach.id` null), at a venue that
 * assigns the coach (lib/lesson-coaches.ts): the times any of its coaches of
 * the sport is free, and the coach given is shown on the confirmation.
 */
export default function CoachBooking({
  venueId,
  venueName,
  coach,
  dates,
  payOnline,
  timeZone,
  source = null,
}: {
  venueId: number;
  /** For the waiver's wording. */
  venueName: string;
  /** `rate`: the named coach's fee an hour; `rates`: at a venue that assigns the coach, the fees an hour of its coaches, by sport. */
  coach: { id: number | null; name: string; sports: Sport[]; rate?: number | null; rates?: Partial<Record<Sport, { min: number; max: number } | null>> };
  dates: string[];
  payOnline: boolean;
  timeZone: string;
  /** Where the visitor came from, as the venue page's link said (lib/booking-source.ts): sent with the booking, checked there. */
  source?: { via: LinkChannel | null; tag: string | null } | null;
}) {
  const t = useT();
  const [sport, setSport] = useState<Sport>(coach.sports[0]);
  // The venue assigns the coach: who it gave, once booked.
  const assigns = coach.id === null;
  const [given, setGiven] = useState<string | null>(null);
  const [date, setDate] = useState(dates[0]);
  // Where a lesson can start that day, and the longest from each; the sport's lengths here.
  const [starts, setStarts] = useState<StartOption[] | null>(null);
  const [policy, setPolicy] = useState<PublicPolicy | null>(null);
  const [start, setStart] = useState<number | null>(null);
  const [length, setLength] = useState(60);
  const [who, setWho] = useState({ name: "", phone: "", email: "" });
  const [error, setError] = useState<string | null>(null);
  // A request with this key that stopped after booking (B150): its bookings and how they stand.
  const [stopped, setStopped] = useState<{ answer: StoppedAnswer; link: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [booked, setBooked] = useState<Booking | null>(null);
  // Every lesson booked, one or several weeks of them, and how long they are held unpaid.
  const [all, setAll] = useState<Booking[]>([]);
  const [holdUntil, setHoldUntil] = useState<string | null>(null);
  const [depositPercent, setDepositPercent] = useState<number | null>(null);
  // Weekly lessons, for a signed-in customer, like a weekly court.
  const [signedIn, setSignedIn] = useState(false);
  const [weeks, setWeeks] = useState(1);
  const [series, setSeries] = useState<{ count: number; skipped: { date: string; reason: string }[] } | null>(null);
  // A lesson for somebody the adult manages: the coach teaches them, the adult is told and pays (lib/participant-bookings.ts).
  const people = useManagedPeople(signedIn);
  const { forIds, meToo, choose: chooseWho } = useStartingWho(people);
  // Paying from the account's stored credit, as the court booking form does (lib/store.ts payBookingFromWallet):
  // what it holds here, whether to use it, and why it could not be, once booked.
  const [balance, setBalance] = useState<number | null>(null);
  const [payFromWallet, setPayFromWallet] = useState(false);
  // The venue's waiver, which a lesson asks for as a court booking does (lib/waivers.ts; the server refuses without it).
  const [agreeWaiver, setAgreeWaiver] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  // Whether the account gives a name and a phone, to book as (components/BookingAs.tsx); null while asked.
  const [known, setKnown] = useState<boolean | null>(null);

  useEffect(() => {
    void signedInUser()
      .then((user) => {
        setKnown(accountGives(user));
        if (user) {
          setWho({ name: user.name, phone: user.phone, email: user.email });
          setSignedIn(true);
          return fetch(`/api/my/wallet?venueId=${venueId}`, { cache: "no-store" });
        }
      })
      .then((res) => (res && res.ok ? readJson(res) : null))
      .then((wallet: { balance?: number } | null) => {
        if (wallet && typeof wallet.balance === "number") setBalance(wallet.balance);
      })
      .catch(() => setKnown((k) => k ?? false));
  }, [venueId]);

  useEffect(() => {
    setStarts(null);
    setStart(null);
    void fetch(assigns ? `/api/coaching/slots?venueId=${venueId}&date=${date}&sport=${sport}` : `/api/coaching/slots?coachId=${coach.id}&date=${date}&sport=${sport}`, { cache: "no-store" })
      .then((r) => readJson(r))
      .then((d: { starts?: StartOption[]; policy?: PublicPolicy }) => {
        setPolicy(d.policy ?? null);
        setStarts(d.starts ?? []);
      });
  }, [assigns, venueId, coach.id, date, sport]);

  // Lengths the courts allow that fit from the chosen start, the coach free throughout.
  const option = starts?.find((s) => s.minute === start);
  const lengths = option && policy ? lengthsUpTo(policy, option.maxLength) : [];
  const ready = start !== null && lengths.includes(length);

  // The court's part of the price for this time, as the booking would get it (app/api/quote: the court any lesson would be given),
  // so the whole price is said before *Book*, not first on the confirmation (audit FAM-14).
  // undefined while it is asked; null where it could not be priced (the time just went).
  const [courtPrice, setCourtPrice] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    setCourtPrice(undefined);
    if (!ready) return;
    let live = true;
    void fetch(`/api/quote?venueId=${venueId}&sport=${sport}&date=${date}&start=${start}&minutes=${length}`, { cache: "no-store" })
      .then((r) => readJson(r))
      .then((d: { total?: number }) => {
        if (live) setCourtPrice(typeof d.total === "number" ? d.total : null);
      })
      .catch(() => live && setCourtPrice(null));
    return () => {
      live = false;
    };
  }, [ready, venueId, sport, date, start, length]);
  // The coach's fee for this length (lib/coaching.ts attachCoach: the rate an hour for the minutes): known for a named coach,
  // a range where the venue gives whichever of its coaches is free.
  const feeAt = (rate: number) => roundMoney((rate * length) / 60);
  const rates = assigns ? (coach.rates?.[sport] ?? null) : typeof coach.rate === "number" ? { min: coach.rate, max: coach.rate } : null;
  const priceLine =
    courtPrice === null || courtPrice === undefined || !rates
      ? null
      : rates.min === rates.max
        ? t("coach.price", { total: money(roundMoney(feeAt(rates.min) + courtPrice)), coach: money(feeAt(rates.min)), court: money(courtPrice) })
        : t("coach.priceRange", { court: money(courtPrice), coach: `${money(feeAt(rates.min))}–${money(feeAt(rates.max))}` });

  // One key for this choice of lesson, sent with every try of it (lib/booking-attempts.ts): a lost answer and the lesson sent
  // again finds the one already booked.
  const attemptKey = useRef<string>(newAttemptKey());
  useEffect(() => {
    attemptKey.current = newAttemptKey();
  }, [sport, date, start, length, weeks]);

  async function book(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStopped(null);
    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attemptKey: attemptKey.current,
          venueId,
          sport,
          date,
          start,
          minutes: length,
          ...(assigns ? { assignCoach: true } : { coachId: coach.id }),
          ...who,
          ...whoBody(forIds, meToo),
          weeks,
          skipConflicts: weeks > 1,
          ...(payFromWallet ? { payFromWallet: true } : {}),
          agreeWaiver,
          ...(source?.via ? { via: source.via } : {}),
          ...(source?.tag ? { tag: source.tag } : {}),
        }),
      });
      const data = await readJson(res);
      // A number or the games played still to be said: off to say it, and back here.
      if (!res.ok && accountDetour(data)) return;
      if (!res.ok && isStoppedAnswer(data?.stopped)) {
        setStopped({ answer: data.stopped, link: typeof data.link === "string" ? data.link : null });
        return;
      }
      if (!res.ok) throw new Error(translateError(t, data) || t("pay.failed"));
      setWalletError(payFromWallet && data.walletError ? t("rg7.lesson.creditNotUsed") : null);
      setGiven(data.lessonCoach?.name ?? null);
      setBooked(data.booking);
      // The confirmation's first line, said as it appears (a refusal is an alert).
      announce(t("coach.booked", { code: data.booking.code }));
      setAll(data.bookings ?? [data.booking]);
      setHoldUntil(data.holdUntil ?? null);
      setDepositPercent(data.depositPercent ?? null);
      if (weeks > 1) setSeries({ count: data.bookings?.length ?? 1, skipped: data.skipped ?? [] });
    } catch (err) {
      // No answer (offline, a dropped connection): not "Failed to fetch", and whether it booked is not known; the same key
      // goes with the next try (audit DSC-07, DSC-08).
      setError(err instanceof TypeError ? `${t("form.notReached")} ${t("form.notReachedCheck")}` : err instanceof Error ? err.message : t("pay.failed"));
    } finally {
      setBusy(false);
    }
  }

  // A weekly run is paid for in one go, like weekly courts.
  const total = Math.round(all.reduce((sum, b) => sum + b.totalPrice, 0) * 100) / 100;
  const unpaid = all.filter((b) => b.paymentStatus === "unpaid" && b.totalPrice > 0);
  const unpaidTotal = Math.round(unpaid.reduce((sum, b) => sum + b.totalPrice, 0) * 100) / 100;

  if (booked)
    return (
      <div className="mt-4 space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
        <p className="font-semibold">{t("coach.booked", { code: booked.code })}</p>
        {series && (
          <p>
            {t("coach.weeksBooked", { n: series.count })}
            {series.skipped.map((s) => (
              <span key={s.date} className="block text-amber-800">
                {t("coach.weekSkipped", { date: shortDate(s.date, t.locale, true), reason: s.reason })}
              </span>
            ))}
          </p>
        )}
        {/* Whom it is for, and the day written out (audit FAM-14). */}
        {(booked.participantName || booked.name) && (
          <p className="font-medium" data-testid="lesson-for">
            {t("guard.forLine", { name: booked.participantName || booked.name })}
          </p>
        )}
        <p>
          {shortDate(booked.date, t.locale, true)} · {formatMinute(booked.startMin, t.locale)}–{formatMinute(booked.endMin, t.locale)} ·{" "}
          {assigns ? t("co6.yourCoach", { name: given ?? "" }) : t("coach.with", { name: coach.name })} ·{" "}
          {money(booked.totalPrice)}
          {all.length > 1 && <> · {t("done.total")} {money(total)}</>}
        </p>
        {payFromWallet && !walletError && unpaid.length === 0 && <p>{t("rg7.lesson.paidFromCredit")}</p>}
        {walletError && <p className="font-medium text-amber-800">{walletError}</p>}
        {holdUntil && unpaid.length > 0 && (
          <p className="font-medium text-amber-800">{t("hold.body", { time: localTimeOf(holdUntil, timeZone, t.locale) })}</p>
        )}
        {payOnline && unpaid.length > 0 && (
          <PayOnline codes={unpaid.map((b) => b.code)} phone={booked.phone} amount={unpaidTotal} held={!!holdUntil} depositPercent={depositPercent} />
        )}
        <Link href="/my-booking" className="inline-block font-medium text-brand-800 underline">
          {t("nav.myBooking")}
        </Link>
      </div>
    );

  const input = "mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm";
  const pill = (on: boolean) =>
    `rounded-lg border px-3 py-1.5 text-sm font-medium ${on ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 text-slate-700 hover:border-brand-500"}`;
  return (
    <form onSubmit={book} className="mt-4 space-y-4">
      {coach.sports.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {coach.sports.map((s) => (
            <button type="button" key={s} onClick={() => setSport(s)} className={pill(s === sport)}>
              {sportLabel(t, s)}
            </button>
          ))}
        </div>
      )}
      <label className="block text-sm font-medium text-slate-700">
        {t("coach.pickDay")}
        <select value={date} onChange={(e) => setDate(e.target.value)} className={input}>
          {dates.map((d) => (
            <option key={d} value={d}>
              {shortDate(d, t.locale, true)}
            </option>
          ))}
        </select>
      </label>
      <div>
        <p className="text-sm font-medium text-slate-700">{t("coach.pickTime")}</p>
        {starts === null ? (
          <p className="mt-1 text-sm text-slate-500">…</p>
        ) : starts.length === 0 ? (
          <p className="mt-1 text-sm text-slate-500">{assigns ? t("co6.noneFree") : t("coach.none", { name: coach.name })}</p>
        ) : (
          <div className="mt-1 flex flex-wrap gap-2">
            {starts.map((s) => (
              <button
                type="button"
                key={s.minute}
                onClick={() => {
                  setStart(s.minute);
                  // The courts' usual length where it fits, else the longest that does.
                  const fits = policy ? lengthsUpTo(policy, s.maxLength) : [];
                  if (!fits.includes(length)) setLength(policy && fits.includes(policy.defaultLength) ? policy.defaultLength : (fits[fits.length - 1] ?? length));
                }}
                className={pill(s.minute === start)}
              >
                {formatMinute(s.minute, t.locale)}
              </button>
            ))}
          </div>
        )}
      </div>
      {start !== null && (
        <div>
          <p className="text-sm font-medium text-slate-700">{t("coach.length")}</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {lengths.map((len) => (
              <button type="button" key={len} onClick={() => setLength(len)} className={pill(len === length)}>
                {t("coach.minutes", { n: len })}
              </button>
            ))}
          </div>
        </div>
      )}
      {ready && (
        <>
          <BookingAs t={t} known={known} name={who.name} phone={who.phone} email={who.email} className="space-y-4">
            <label className="block text-sm font-medium text-slate-700">
              {t("form.name")}
              <input required minLength={2} autoComplete="name" value={who.name} onChange={(e) => setWho({ ...who, name: e.target.value })} className={input} />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              {t("form.phone")}
              <input required type="tel" inputMode="tel" autoComplete="tel" value={who.phone} onChange={(e) => setWho({ ...who, phone: e.target.value })} placeholder={t("auth.phonePlaceholder")} className={input} />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              {t("form.emailOptional")}
              <input type="email" autoComplete="email" value={who.email} onChange={(e) => setWho({ ...who, email: e.target.value })} className={input} />
            </label>
          </BookingAs>
          {signedIn ? (
            <label className="block text-sm font-medium text-slate-700">
              {t("form.repeat")}
              <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} className={input}>
                <option value={1}>{t("form.justOnce")}</option>
                {Array.from({ length: MAX_RECUR_WEEKS - 1 }, (_, i) => i + 2).map((w) => (
                  <option key={w} value={w}>
                    {t("form.weekly", { n: w })}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="text-xs text-slate-500">{t("err.SERIES_NEEDS_ACCOUNT")}</p>
          )}
          <WhoTakesPart
            t={t}
            people={people}
            ids={forIds}
            meToo={meToo}
            onChange={chooseWho}
          />
          {balance !== null && balance > 0 && (
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input type="checkbox" checked={payFromWallet} onChange={(e) => setPayFromWallet(e.target.checked)} className="accent-brand-600" />
              {t("form.payFromCredit", { amount: balance })}
            </label>
          )}
          <BookingTermsNotice venueId={venueId} sport={sport} />
          <WaiverTick venueId={venueId} venueName={venueName} checked={agreeWaiver} onChange={setAgreeWaiver} self={meToo || forIds.length === 0} people={forIds} />
          <p className="text-xs text-slate-500">{t("coach.terms")}</p>
          {/* The price before the button: the coach's fee and the court's (audit FAM-14). */}
          {priceLine ? (
            <p className="text-sm font-semibold text-slate-900" data-testid="lesson-price">
              {priceLine}
              {weeks > 1 ? ` · ${t("coach.eachWeek")}` : ""}
            </p>
          ) : rates && courtPrice === undefined ? (
            <p className="text-sm text-slate-500">{t("coach.priceLoading")}</p>
          ) : null}
          {stopped && <StoppedBooking t={t} stopped={stopped.answer} link={stopped.link} />}
          {error && (
            <p role="alert" className="text-sm font-medium text-red-700">
              {error}
            </p>
          )}
          <button disabled={busy} className="w-full rounded-lg bg-accent py-2.5 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50">
            {assigns
              ? t("co6.confirm", { length: t("coach.minutes", { n: length }), time: formatMinute(start!, t.locale) })
              : t("coach.confirm", { length: t("coach.minutes", { n: length }), name: coach.name, time: formatMinute(start!, t.locale) })}
          </button>
        </>
      )}
    </form>
  );
}
