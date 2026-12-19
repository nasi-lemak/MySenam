"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { isSiteBusy, readJson } from "@/lib/read-response";
import { newAttemptKey } from "@/lib/attempt-key";
import { startLengths } from "@/lib/booking-rules";
import { placesPerBooking } from "@/lib/court-activities";
import { priceWithConcession } from "@/lib/pricing";
import { formatMinute } from "@/lib/interval";
import { lengthLabel } from "@/lib/length-label";
import { longDate, money } from "@/lib/region";
import { sportLabel } from "@/lib/i18n";
import { todayISO } from "@/lib/time";
import type { CounterMethod, CourtAvailability } from "@/lib/types";
import { CounterLookup, CounterPayButtons, handOverDetails } from "@/components/CounterDesk";
import WaiverTick from "@/components/WaiverTick";
import { Button, buttonClass, STAFF_TAP } from "@/components/ui/Button";
import { FormError } from "@/components/ui/FormError";
import type { StaffT } from "@/lib/staff-i18n";
import { useStaffT } from "./StaffLanguage";
import type { DayVenue } from "./BookingsTab";
import { useDashboardVenue } from "./place";

/**
 * The staff booking sheet (audit OPS-9; docs/features/venue-operations.md#a-walk-in-from-the-day-list): a walk-in or a
 * caller booked from the day list without leaving the dashboard. Staff pick a court and one of its free times on the
 * day shown, take the number (the venue's own customer on it offered, as at the counter) and the name, and book paid
 * by the method pressed or unpaid, checked in now where asked.
 *
 * It books through the counter's own request (POST /api/bookings, as `components/BookingBoard.tsx` sends it at the
 * counter, with an attempt key per choice: lib/booking-attempts.ts), so who may book, the price, the venue's policies
 * and paying as it is booked are the counter's exactly; nothing is decided here. What the counter form does beyond
 * one court booked by time for the person in front of the desk (a weekly booking, people taking part, several courts,
 * extras, codes, passes, concessions, a member's guest, a manager's override, lanes sold by the game) stays on the
 * venue's booking page, which *Full booking form* opens at the court, time and length picked, the name, number and email
 * typed carried to it in this tab only, never in its address (components/CounterDesk.tsx `handOverDetails`).
 *
 * Opened from a free cell on the court schedule (`at`, components/admin/ScheduleTab.tsx), that court and time are chosen
 * first; a time no longer free is said, with the next free one chosen, and a court this sheet cannot book is said, with
 * the full form at that court and time.
 */

/** What the server says the booking would cost (/api/quote), as the counter form reads it. */
interface Quote {
  total: number;
  court: number;
  fees: number;
  lights?: number;
  allowed: boolean;
  error?: string;
  code?: string;
  vars?: Record<string, string | number>;
}

/** A booking made from the sheet: its code and day, how it was paid, and whether a check-in asked for went. */
export interface WalkInBooked {
  code: string;
  date: string;
  court: string;
  start: number;
  via: CounterMethod | null;
  checkedIn: boolean;
  /** Why a check-in asked for did not go, in the staff member's language. */
  notIn: string | null;
}

/** What a booking from the sheet is said as, where it was opened from (the day list, *Today*, the court schedule). */
export function bookedWords(t: StaffT, b: WalkInBooked): string {
  const time = formatMinute(b.start, t.locale);
  return [
    b.via ? t("wi.bookedPaid", { code: b.code, court: b.court, time, via: t(`c.via.${b.via}`) }) : t("wi.bookedUnpaid", { code: b.code, court: b.court, time }),
    ...(b.checkedIn ? [t("wi.checkedIn")] : []),
    ...(b.notIn ? [t("wi.notIn", { reason: b.notIn })] : []),
  ].join(" ");
}

/** A free cell of the court schedule the sheet was opened from: its court and activity, and the cell's start and end. */
export interface WalkInAt {
  courtId: number;
  courtName: string;
  sport: string;
  start: number;
  end: number;
}

/** The first free start at or after the one asked for, else the soonest. */
function startFrom(starts: { minute: number }[], minute: number): number | null {
  return (starts.find((s) => s.minute >= minute) ?? starts[0])?.minute ?? null;
}

/** Booked from this sheet: courts sold by the game or given a lane on arrival are booked on the full form. */
function bookableHere(a: CourtAvailability): boolean {
  return !a.policy.gameMinutes && !a.policy.laneOnArrival;
}

export function WalkInSheet({
  venues,
  date,
  at,
  onBooked,
  onClose,
}: {
  /** The venues to book at; the court schedule gives only its own, the one its cell is at. */
  venues: DayVenue[];
  /** The day the list shows: the sheet books on it. */
  date: string;
  /** Opened from a free cell on the court schedule: its court and time chosen first. */
  at?: WalkInAt;
  onBooked: (b: WalkInBooked) => void;
  onClose: () => void;
}) {
  const t = useStaffT();
  const ids = useId();
  const errorId = `${ids}-error`;
  // The dashboard's one venue (./place.tsx, B260): the one the day list and every other screen are on, and a venue
  // chosen here is theirs too.
  const [venueId, setVenueId] = useDashboardVenue(venues);
  const venue = venues.find((v) => v.id === venueId);

  // What is free on the day, as the venue's own page reads it for its staff (GET /api/availability).
  const [rows, setRows] = useState<CourtAvailability[] | null>(null);
  const [zone, setZone] = useState<string | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setRows(null);
    setLoadError(null);
    fetch(`/api/availability?venueId=${venueId}&date=${date}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const data = await readJson(res);
        if (!live) return;
        if (!res.ok || !Array.isArray(data?.availability))
          throw new Error(t.err(data, t("wi.loadFailed")));
        setRows(data.availability as CourtAvailability[]);
        setZone(typeof data.timeZone === "string" ? data.timeZone : undefined);
      })
      .catch(
        (err) =>
          live &&
          setLoadError(err instanceof Error ? err.message : t("wi.loadFailed")),
      );
    return () => {
      live = false;
    };
  }, [venueId, date, t]);

  const offered = useMemo(
    () => (rows ?? []).filter((a) => bookableHere(a) && a.starts.length > 0),
    [rows],
  );
  const elsewhere = (rows ?? []).some((a) => !bookableHere(a));
  const manySports = new Set(offered.map((a) => a.court.sport)).size > 1;

  // The court, start and length picked: the first court with a free time, at its soonest, its usual length; or the
  // schedule's cell, where the sheet was opened from one (`at`, used for the first choice only).
  const [courtId, setCourtId] = useState<number | null>(at?.courtId ?? null);
  const wanted = useRef<WalkInAt | null>(at ?? null);
  // The cell's time was no longer free when the sheet read the day: the next free one was chosen instead.
  const [atMoved, setAtMoved] = useState(false);
  const [start, setStart] = useState<number | null>(null);
  const [length, setLength] = useState<number | null>(null);
  const row = offered.find((a) => a.court.id === courtId) ?? null;
  const option = row?.starts.find((s) => s.minute === start) ?? null;
  const lengths = row && option ? startLengths(row.policy, option) : [];
  useEffect(() => {
    if (offered.length === 0) return;
    if (!offered.some((a) => a.court.id === courtId))
      setCourtId(offered[0].court.id);
  }, [offered, courtId]);
  useEffect(() => {
    if (!row) return;
    if (start === null || !row.starts.some((s) => s.minute === start)) {
      const cell = wanted.current;
      wanted.current = null;
      if (cell && cell.courtId === row.court.id) {
        const chosen = startFrom(row.starts, cell.start);
        setAtMoved(chosen === null || chosen < cell.start || chosen >= cell.end);
        setStart(chosen);
      } else setStart(row.starts[0]?.minute ?? null);
    }
  }, [row, start]);
  // The schedule's court is not one this sheet books that day (sold by the game, a lane on arrival, or nothing free).
  const atNotHere = at !== undefined && rows !== null && !offered.some((a) => a.court.id === at.courtId);
  useEffect(() => {
    if (!row || !option) return;
    const fit = startLengths(row.policy, option);
    if (length === null || !fit.includes(length))
      setLength(
        fit.includes(row.policy.defaultLength)
          ? row.policy.defaultLength
          : (fit[0] ?? null),
      );
  }, [row, option, length]);

  // How many, where the court is priced or filled by the place (as the counter form counts them).
  const most = row ? placesPerBooking(row.court) : 1;
  const counted = most > 1;
  const [players, setPlayers] = useState<number | null>(null);
  const places = counted
    ? Math.min(players ?? (row && row.court.capacity > 1 ? 1 : 2), most)
    : undefined;

  // The price, as the server will charge it (GET /api/quote), with no concession, code or extras.
  const [quote, setQuote] = useState<Quote | null>(null);
  const end = start !== null && length !== null ? start + length : null;
  useEffect(() => {
    setQuote(null);
    if (!row || start === null || end === null) return;
    let live = true;
    const timer = setTimeout(() => {
      fetch(
        `/api/quote?courtId=${row.court.id}&sport=${row.court.sport}&date=${date}&start=${start}&end=${end}${places !== undefined ? `&players=${places}` : ""}`,
        { cache: "no-store" },
      )
        .then((res) => readJson(res))
        .then(
          (data) =>
            live && typeof data?.total === "number" && setQuote(data as Quote),
        )
        .catch(() => {});
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [row, date, start, end, places]);
  const total = quote
    ? priceWithConcession(
        { court: quote.court, fees: quote.fees, lights: quote.lights ?? 0 },
        0,
      )
    : null;
  const quoteRefused =
    quote !== null && !quote.allowed ? t.err(quote, t("wi.failed")) : null;

  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [agreeWaiver, setAgreeWaiver] = useState(false);
  const isToday = date === todayISO(zone);
  const [checkInNow, setCheckInNow] = useState(false);

  // One key per choice, sent with every try of it (lib/booking-attempts.ts): a lost answer tried again finds the
  // booking already made. Another court, day, start or length is a new attempt, as on the counter form.
  const attemptKey = useRef<string>(newAttemptKey());
  useEffect(() => {
    attemptKey.current = newAttemptKey();
  }, [courtId, start, length, date]);
  // The price the server answered with when it differed from the one shown: pressing again books at it.
  const [acceptedTotal, setAcceptedTotal] = useState<number | null>(null);
  useEffect(
    () => setAcceptedTotal(null),
    [courtId, start, length, date, places],
  );

  const [error, setError] = useState<string | null>(null);
  const [notReached, setNotReached] = useState(false);
  const [sending, setSending] = useState<CounterMethod | "unpaid" | null>(null);
  const lastVia = useRef<CounterMethod | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  async function send(via: CounterMethod | null) {
    if (!row || start === null || end === null || total === null) return;
    if (formRef.current && !formRef.current.reportValidity()) return;
    lastVia.current = via;
    setError(null);
    setNotReached(false);
    setSending(via ?? "unpaid");
    try {
      let res: Response;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the answer's shape is read field by field below
      let data: any;
      try {
        // The counter's own request (components/BookingBoard.tsx `send` at the counter), for one court by time.
        res = await fetch("/api/bookings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            attemptKey: attemptKey.current,
            courtId: row.court.id,
            sport: row.court.sport,
            date,
            start,
            end,
            name,
            phone,
            email,
            weeks: 1,
            skipConflicts: true,
            expectedTotal: acceptedTotal ?? Math.round(total * 100),
            payFromWallet: false,
            addons: [],
            marketing: false,
            ...(places !== undefined ? { players: places } : {}),
            ...(agreeWaiver ? { agreeWaiver: true } : {}),
            // Paid as it is booked, by the method pressed: never one assumed.
            ...(via ? { paidAtCounter: via } : {}),
          }),
        });
        data = await readJson(res);
      } catch {
        setNotReached(true);
        return;
      }
      if (!res.ok && isSiteBusy(data)) {
        setNotReached(true);
        return;
      }
      if (!res.ok && data?.code === "ATTEMPT_KEY_TAKEN")
        attemptKey.current = newAttemptKey();
      if (
        !res.ok &&
        data?.code === "PRICE_CHANGED" &&
        typeof data?.vars?.cents === "number"
      )
        setAcceptedTotal(data.vars.cents);
      if (!res.ok || typeof data?.booking?.code !== "string") {
        setError(t.err(data, t("wi.failed")));
        return;
      }
      const code: string = data.booking.code;
      // Checked in as it is booked where asked: the desk's own check-in, refused as any is.
      let notIn: string | null = null;
      const askedIn = checkInNow && isToday;
      if (askedIn) {
        try {
          const inRes = await fetch("/api/admin/check-in", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code }),
          });
          if (!inRes.ok)
            notIn = t.err(await readJson(inRes), t("bk.checkInFailed"));
        } catch {
          notIn = t("bk.checkInFailed");
        }
      }
      onBooked({
        code,
        date: typeof data.booking.date === "string" ? data.booking.date : date,
        court: row.court.name,
        start,
        via,
        checkedIn: askedIn && notIn === null,
        notIn,
      });
    } finally {
      setSending(null);
    }
  }

  // The full form at the choice made here (court, day, start, length, how many): nothing about the person is in the address.
  const fullForm =
    row && start !== null
      ? `/venue/${venueId}?court=${row.court.id}&date=${date}&start=${start}${length !== null ? `&minutes=${length}` : ""}${places !== undefined && places > 1 ? `&places=${places}` : ""}&sport=${encodeURIComponent(row.court.sport)}&desk=1`
      : `/venue/${venueId}?date=${date}&desk=1`;
  const atForm = at ? `/venue/${venueId}?court=${at.courtId}&date=${date}&start=${at.start}&sport=${encodeURIComponent(at.sport)}&desk=1` : fullForm;
  /** Leaving for the full form: what was typed about the customer goes with it, in this tab only (CounterDesk.tsx `handOverDetails`). */
  const handOver = () => handOverDetails(venueId, { name, phone, email });
  const field =
    `mt-1 min-h-8 ${STAFF_TAP} rounded-md border border-slate-300 px-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none`;
  const label = "flex flex-col text-xs font-medium text-slate-600";
  const blocked = sending !== null || total === null || quoteRefused !== null;

  return (
    <form
      ref={formRef}
      data-testid="walk-in-sheet"
      className="rounded-xl border border-brand-200 bg-white p-4 shadow-sm"
      // Enter (or a phone's Go) in a field books nothing: booking, paid or unpaid, is a button pressed on purpose.
      onSubmit={(e) => e.preventDefault()}
    >
      <h2 className="flex flex-wrap items-baseline gap-x-2 text-base font-semibold text-slate-900">
        {t("wi.title")}
        <span className="text-sm font-normal text-slate-600">
          {longDate(date, t.locale)}
        </span>
      </h2>

      <div className="mt-3 flex flex-wrap items-end gap-3">
        {venues.length > 1 && (
          <label className={label} htmlFor={`${ids}-venue`}>
            <span id={`${ids}-venue-name`}>{t("wi.venue")}</span>
            <select
              id={`${ids}-venue`}
              aria-labelledby={`${ids}-venue-name`}
              value={venueId}
              onChange={(e) => setVenueId(Number(e.target.value))}
              className={field}
            >
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {offered.length > 0 && (
          <label className={label} htmlFor={`${ids}-court`}>
            <span id={`${ids}-court-name`}>{t("wi.court")}</span>
            <select
              id={`${ids}-court`}
              aria-labelledby={`${ids}-court-name`}
              value={courtId ?? ""}
              onChange={(e) => {
                setCourtId(Number(e.target.value));
                setStart(null);
                setLength(null);
                setAtMoved(false);
              }}
              className={field}
            >
              {offered.map((a) => (
                <option key={a.court.id} value={a.court.id}>
                  {manySports
                    ? `${a.court.name} · ${sportLabel(t.customer, a.court.sport)}`
                    : a.court.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {lengths.length > 0 && (
          <label className={label} htmlFor={`${ids}-length`}>
            <span id={`${ids}-length-name`}>{t("wi.length")}</span>
            <select
              id={`${ids}-length`}
              aria-labelledby={`${ids}-length-name`}
              value={length ?? ""}
              onChange={(e) => setLength(Number(e.target.value))}
              className={field}
            >
              {lengths.map((l) => (
                <option key={l} value={l}>
                  {lengthLabel(t.customer, l)}
                </option>
              ))}
            </select>
          </label>
        )}
        {counted && (
          <label className={label} htmlFor={`${ids}-players`}>
            <span id={`${ids}-players-name`}>{t("wi.players")}</span>
            <select
              id={`${ids}-players`}
              aria-labelledby={`${ids}-players-name`}
              value={places}
              onChange={(e) => setPlayers(Number(e.target.value))}
              className={field}
            >
              {Array.from({ length: most }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {rows === null && !loadError && (
        <p className="mt-3 text-sm text-slate-500">{t("wi.loading")}</p>
      )}
      <FormError id={`${ids}-load`} message={loadError} className="mt-3" />
      {atNotHere && at && (
        <p className="mt-3 text-sm text-amber-800" data-testid="walk-in-at-not-here">
          {t("wi.atNotHere", { court: at.courtName, time: formatMinute(at.start, t.locale) })}{" "}
          <a href={atForm} onClick={handOver} className={buttonClass({ variant: "link", size: "sm" })}>
            {t("wi.fullForm")}
          </a>
        </p>
      )}
      {rows !== null && offered.length === 0 && (
        <p className="mt-3 text-sm text-slate-600">
          {t("wi.nothingFree", { venue: venue?.name ?? "" })}
        </p>
      )}

      {row && (
        <fieldset className="mt-3">
          <legend className="text-xs font-medium text-slate-600">
            {t("wi.times", { court: row.court.name })}
          </legend>
          <div
            className="mt-1 flex flex-wrap gap-1.5"
            data-testid="walk-in-times"
          >
            {row.starts.map((s) => (
              <button
                key={s.minute}
                type="button"
                aria-pressed={s.minute === start}
                onClick={() => {
                  setStart(s.minute);
                  setAtMoved(false);
                }}
                className={`min-h-8 ${STAFF_TAP} rounded-md border px-2.5 text-sm font-medium ${
                  s.minute === start
                    ? "border-primary bg-primary text-white"
                    : "border-slate-300 bg-white text-slate-800 hover:border-brand-500"
                }`}
              >
                {formatMinute(s.minute, t.locale)}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {atMoved && at && (
        <p className="mt-3 text-sm text-amber-800" data-testid="walk-in-at-moved">
          {t("wi.atMoved", { court: at.courtName, time: formatMinute(at.start, t.locale) })}
        </p>
      )}
      {row && start !== null && length !== null && (
        <p className="mt-3 text-sm text-slate-800" data-testid="walk-in-choice">
          {t("wi.choice", {
            court: row.court.name,
            from: formatMinute(start, t.locale),
            to: formatMinute(start + length, t.locale),
          })}{" "}
          <span className="font-semibold">
            {total === null
              ? t("wi.pricing")
              : total === 0
                ? t("wi.free")
                : money(total)}
          </span>
        </p>
      )}
      {quoteRefused && (
        <p className="mt-1 text-sm text-amber-800">{quoteRefused}</p>
      )}

      {row && (
        <div className="mt-3 flex flex-wrap items-start gap-3">
          {/* The number first: it finds the venue's own customer, as at the counter (components/CounterDesk.tsx). */}
          <div className="flex min-w-0 flex-col">
            <label className={label}>
              {t("wi.phone")}
              <input
                required
                type="tel"
                inputMode="tel"
                autoComplete="off"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={`${field} w-44`}
              />
            </label>
            <CounterLookup
              t={t.customer}
              venueId={venueId}
              phone={phone}
              onUse={(c) => {
                setName(c.name);
                setPhone(c.phone);
                setEmail(c.email);
              }}
            />
          </div>
          <label className={label}>
            {t("wi.name")}
            <input
              required
              minLength={2}
              autoComplete="off"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={`${field} w-52`}
            />
          </label>
          <label className={label}>
            {t("wi.email")}
            <input
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={`${field} w-56`}
            />
          </label>
        </div>
      )}

      {row && venue && (
        <WaiverTick
          venueId={venueId}
          venueName={venue.name}
          checked={agreeWaiver}
          onChange={setAgreeWaiver}
        />
      )}

      <FormError id={errorId} message={error} className="mt-3" />
      {notReached && (
        <div
          role="alert"
          data-testid="walk-in-not-reached"
          className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
        >
          <p>{t("wi.notReached")}</p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-2"
            busy={sending !== null}
            busyLabel={t("wi.booking")}
            onClick={() => void send(lastVia.current)}
          >
            {t("wi.retry")}
          </Button>
        </div>
      )}

      {row && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {isToday && (
            <label className={`inline-flex min-h-8 ${STAFF_TAP} items-center gap-2 text-sm text-slate-700`}>
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={checkInNow}
                onChange={(e) => setCheckInNow(e.target.checked)}
              />
              {t("wi.checkInNow")}
            </label>
          )}
          {(total ?? 0) > 0 && (
            <CounterPayButtons
              t={t.customer}
              disabled={blocked}
              onPay={(via) => void send(via)}
            />
          )}
          <Button
            type="button"
            variant="commit"
            size="sm"
            disabled={blocked}
            // Unpaid: no method is carried over from an earlier try.
            onClick={() => void send(null)}
            busy={sending === "unpaid"}
            busyLabel={t("wi.booking")}
          >
            {total === null
              ? t("wi.book")
              : total === 0
                ? t("wi.book")
                : t("wi.bookUnpaid", { amount: money(total) })}
          </Button>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
        <a
          href={fullForm}
          onClick={handOver}
          className={buttonClass({ variant: "link", size: "sm" })}
        >
          {t("wi.fullForm")}
        </a>
        <span className="min-w-0 flex-1">
          {t(elsewhere ? "wi.fullFormHelpLanes" : "wi.fullFormHelp")}
        </span>
        <Button variant="secondary" size="sm" onClick={onClose}>
          {t("c.close")}
        </Button>
      </div>
    </form>
  );
}
