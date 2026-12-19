"use client";

import { withBookingPhone } from "@/lib/booking-phone";
import { readJson } from "@/lib/read-response";
import { useStaffMay } from "./StaffMay";
import { ActivityGlyph } from "@/components/Glyph";
import { AttentionPanel } from "./AttentionPanel";
import { supervisorsText } from "./RosterPanel";
import { EnquiriesPanel } from "./EnquiriesPanel";
import { ChangeTime } from "@/components/ChangeTime";
import { CounterRescheduleFee } from "./CounterRescheduleFee";
import { LessonCoach } from "./LessonCoach";
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { addDays, formatHour, isPastSlot, todayISO } from "@/lib/time";
import { COUNTER_METHODS, HIRE_CONDITIONS, hireOverdue, MAX_DEPOSIT, MAX_HIRE_NOTE, MAX_VENUE_AHEAD_DAYS, PAID_VIA_LABELS } from "@/lib/types";
import type { BookingStatus, CounterMethod, PaidVia } from "@/lib/types";
import type { Court, HireCondition, HireRecord } from "@/lib/types";
import type { AdminBookingRow, BookingHit, ExtendBreakdown } from "@/lib/store";
import type { DeductionReason, DeductionTreatment } from "@/lib/deposit-deductions";
import type { StaffPhrase, StaffT } from "@/lib/staff-i18n";
import { todayLocal } from "./shared";
import { isDay, openCreditFor, placeParam, setPlaceParams, UpdatedNote, useAddressed, useAutoRefresh, useDashboardVenue } from "./place";
import { clockTime, longDate, money, region } from "@/lib/region";
import { isConcessionPreset } from "@/lib/concessions-shared";
import { useStaffClock, useStaffT } from "./StaffLanguage";
import { useTabName } from "./TabNames";
import { HelpTip } from "./guide/HelpTip";
import PassAllocation, { passCodesOf, type AllocPass } from "@/components/PassAllocation";
import type { PlanPlace } from "@/lib/pass-rules";
import { errorText } from "@/lib/i18n";
import { lengthLabel } from "@/lib/length-label";
import { formatMinute } from "@/lib/interval";
import type { CancelOutcome, CounterPayout, OwedRefund, StaffCancelOption, StaffCancelPreview, StaffSeriesWeek } from "@/lib/counter-refunds";
import type { OwedEntryFee } from "@/lib/entry-fee-refunds";
import type { CorrectionScope } from "@/lib/booking-corrections";
import { AdjustPrice } from "./AdjustPrice";
import { OwedRefunds } from "./OwedRefunds";
import { HistoricalRefunds } from "./HistoricalRefunds";
import { SeriesMovePanel } from "./SeriesMovePanel";
import { SeriesEndingPanel } from "./SeriesEndingPanel";
import { EntryDesk } from "./EntryDesk";
import { DoorEvents } from "./DoorEvents";
import { memberWarningLines, QrCheckIn } from "./QrCheckIn";
import { RegisterButton } from "./AttendancePanels";
import { BookingLinkReissue } from "./BookingLinkReissue";
import { SessionMessageButton } from "./SessionMessages";
import { StatusPill } from "@/components/StatusPill";
import { KitStillOut } from "./KitStillOut";
import { DeskExtras } from "./DeskExtras";
import { TodayOverview, TodayPlaceholder } from "./TodayOverview";
import { goToTarget } from "./today-signals";
import { FocusPanel } from "./FocusPanel";
import { StaffDateWords } from "./StaffDateWords";
import { bookedWords, WalkInSheet, type WalkInBooked } from "./WalkInSheet";
import { announce } from "@/components/ui/Announcer";
import { Button, STAFF_TAP, STAFF_TAP_ICON } from "@/components/ui/Button";
import { useAskText, useConfirm } from "@/components/ui/ConfirmDialog";
import { useAnnounce } from "./useAnnounce";
import { ScrollRegion } from "@/components/ui/ScrollRegion";
import "@/lib/phrases/errors";

/* ---------------- Bookings tab ---------------- */

function columns(t: StaffT, showVenue: boolean): string[] {
  return [
    t("bk.col.code"),
    ...(showVenue ? [t("c.venue")] : []),
    t("bk.col.court"),
    t("c.time"),
    t("bk.col.customer"),
    t("c.phone"),
    t("c.total"),
    t("c.status"),
    t("bk.col.payment"),
    t("bk.col.attendance"),
    t("bk.col.kit"),
    // The actions column: no heading drawn, one said (SYS-A13).
    t("p8a.day.actions"),
  ];
}

function conditionLabels(t: StaffT): Record<HireCondition, string> {
  return { ok: t("bk.cond.ok"), damaged: t("bk.cond.damaged"), lost: t("bk.cond.lost") };
}

function statusLabels(t: StaffT): Record<BookingStatus, string> {
  return { confirmed: t("bk.status.confirmed"), cancelled: t("bk.status.cancelled") };
}

/**
 * The day sheet printed (X1-18): only the list of the day, as a table, without
 * the dashboard around it or the actions in it.
 */
const PRINT_CSS = `@media print {
  body * { visibility: hidden; }
  #day-sheet, #day-sheet * { visibility: visible; }
  #day-sheet { position: absolute; left: 0; top: 0; width: 100%; }
}`;

/**
 * What the row shows as due at the counter, in cents (the price less what players paid), sent with a counter payment so the
 * server refuses it if that changed meanwhile (`COUNTER_AMOUNT_CHANGED`); nothing when nothing is due.
 */
function counterDueCents(b: { totalPrice: number; sharesPaid: number }): number | undefined {
  return Math.round((b.totalPrice - b.sharesPaid) * 100) || undefined;
}

/** Somebody on a members' session to admit or not, asked in the booking's row: who and why, and the reason staff give. */
interface Admitting {
  code: string;
  out: boolean;
  /** One person a booking names, rather than the whole booking. */
  placeId?: number;
  lines: string[];
  note: string;
  /** *In & paid*: the method, sent again with the admission. */
  paidVia?: CounterMethod;
  /** *In & paid*: the amount the row showed as due, in cents, checked again by the server. */
  paidCents?: number;
}

/** More time on a booking: the minutes asked, and what they would do (lib/store.ts `extendBooking`, previewed). */
interface Extending {
  code: string;
  minutes: number | null;
  /**
   * `paid`: the booking is paid already, so the difference is taken now on a receipt of its own (lib/booking-extensions.ts).
   * `breakdown`: how the money stands before and after, for staff to confirm.
   */
  quote: { until: number; priceChange: number; paid: boolean; breakdown: ExtendBreakdown | null } | null;
}

/** Typing in a field: the day list's keys ("/", "n") are left alone. */
function typingIn(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/**
 * Each control on a booking says which booking it is for while it runs, so a
 * refusal it meets is said beside that booking's card or row (audit: errors
 * beside what was tapped), not in a banner above a long list.
 */
function rowActs(acting: { current: string | null }, raw: Act): Act {
  const wrapped: Record<string, unknown> = { ...raw };
  for (const [key, fn] of Object.entries(raw)) {
    if (typeof fn !== "function" || key === "setPaying" || key === "dismissFailure") continue;
    wrapped[key] = (...args: unknown[]) => {
      const first = args[0];
      const code = typeof first === "string" ? first : first && typeof first === "object" && "code" in first ? String((first as { code: unknown }).code) : null;
      acting.current = code;
      const done = () => {
        if (acting.current === code) acting.current = null;
      };
      try {
        const out = (fn as (...a: unknown[]) => unknown)(...args);
        if (out instanceof Promise) return out.finally(done);
        done();
        return out;
      } catch (err) {
        done();
        throw err;
      }
    };
  }
  return wrapped as unknown as Act;
}

/** A venue the staff member works at, for the *New booking* link and the filters. */
export interface DayVenue {
  id: number;
  name: string;
}

export function BookingsTab({
  venues = [],
  decisions,
}: {
  venues?: DayVenue[];
  /** What the dashboard puts under *Today*'s overview: the venue's applications and flagged bookings waiting for a decision. */
  decisions?: ReactNode;
} = {}) {
  const t = useStaffT();
  // The venue's tab by the name on this account's tab bar (B92).
  const tabName = useTabName();
  const clock = useStaffClock();
  // The day is in the address, as the tab is (components/admin/place.tsx).
  const [date, setDate] = useAddressed("date", todayLocal, isDay);
  // A customer at the desk asking about a booking: by code, number, email or name.
  const [query, setQuery] = useState("");
  const [scanning, setScanning] = useState(false);
  const [hits, setHits] = useState<BookingHit[] | null>(null);
  // The booking a search led to, or that a schedule cell or the counter form came back to (`&found=` in the
  // address, as the day is): picked out in the day's list, and scrolled to once it is there.
  const [found, setFoundState] = useState<string | null>(() => placeParam("found"));
  const scrolledTo = useRef<string | null>(null);
  const setFound = useCallback((code: string | null) => {
    scrolledTo.current = null;
    setFoundState(code);
    setPlaceParams({ found: code });
  }, []);
  // The search box, for "/", and the day's last search, for Enter on a single result.
  const searchRef = useRef<HTMLInputElement>(null);
  const newBookingRef = useRef<HTMLElement | null>(null);
  const [searched, setSearched] = useState("");
  const [bookings, setBookings] = useState<AdminBookingRow[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDialog, ask] = useConfirm();
  const [askDialog, askText] = useAskText();
  // What an action did is said as well as shown (docs/development/design-system.md#announcing).
  useEffect(() => {
    if (notice) announce(notice);
  }, [notice]);
  // The booking being moved, and the courts it could go to.
  const [moving, setMoving] = useState<{ code: string; courts: Court[] } | null>(null);
  // A lane given on arrival: the lane to check the booking in on (lib/lanes.ts), its own first; and how it was paid, for *In & paid*.
  const [laneFor, setLaneFor] = useState<{ code: string; own: { id: number; name: string }; courts: Court[]; via?: CounterMethod; cents?: number } | null>(null);
  // An unpaid booking whose *check in* was pressed: in and paid (how, as staff say), or in and paid later.
  const [checkingIn, setCheckingIn] = useState<string | null>(null);
  // Somebody on a members' session whose membership no longer covers it (`MV6_DESK_WARNING`): asked in the booking's row.
  const [admitting, setAdmitting] = useState<Admitting | null>(null);
  // The venue's note on a customer, being written in the booking's row.
  const [noteEdit, setNoteEdit] = useState<{ code: string; text: string } | null>(null);
  // More time on a booking by time (lib/store.ts `extendBooking`): the minutes asked, and what that would do.
  const [extending, setExtending] = useState<Extending | null>(null);
  // The booking (or `series:` code) whose payment method is being asked for.
  const [paying, setPaying] = useState<string | null>(null);
  // The booking being changed to another day or time.
  const [changing, setChanging] = useState<AdminBookingRow | null>(null);
  const mayCounterFee = useStaffMay()("rescheduleCounterFee");
  // A lesson being changed: the coach it goes with (its own unless staff choose another).
  const [changeCoach, setChangeCoach] = useState<number | null>(null);
  const otherCoach = changing?.coachId && changeCoach !== null && changeCoach !== changing.coachId ? changeCoach : null;
  // A paid lesson to another coach: the manager's word on the money (lib/lesson-coaches.ts), asked before any time is offered.
  const [coachMoney, setCoachMoney] = useState<"keep" | "adjust" | null>(null);
  const coachBody = otherCoach !== null ? { coachId: otherCoach, ...(coachMoney ? { coachMoney } : {}) } : {};
  const moneyAsked = otherCoach !== null && changing?.paymentStatus === "paid" && coachMoney === null;
  const changeOptionsUrl = useCallback(
    (day: string) =>
      `/api/admin/bookings/reschedule?code=${encodeURIComponent(changing?.code ?? "")}&date=${day}${otherCoach !== null ? `&coachId=${otherCoach}` : ""}`,
    [changing?.code, otherCoach]
  );
  // The hire being handed over or taken back at the desk.
  const [kit, setKit] = useState<{
    code: string;
    mode: "take" | "return";
    deposit: number;
    courtName: string;
    /** Handing over: the items hired and the deposit for each (lib/types.ts `hireDeposit`), where more than one. */
    items?: number;
    each?: number;
    /** How the deposit was held at handover, where that was recorded, or stated since for one taken before it was (ADR 0068). */
    via: "cash" | "qr" | "transfer" | "card" | null;
    /** Taken before the method was recorded: the marker stays, whatever staff have said since. */
    legacy?: boolean;
    stated?: { via: "cash" | "qr" | "transfer" | "card"; by: string | null; at: string } | null;
  } | null>(null);
  const [deposit, setDeposit] = useState("0");
  const [condition, setCondition] = useState<HireCondition>("ok");
  // What is kept back, and why: a line per reason (lib/deposit-deductions.ts).
  const [deductions, setDeductions] = useState<{ reason: DeductionReason; amount: string }[]>([]);
  const [treatments, setTreatments] = useState<DeductionTreatment[]>([]);
  const withheld = deductions.reduce((sum, d) => sum + (Number(d.amount) || 0), 0);
  // How a deposit is held, chosen by staff (never assumed): at handover, and on return for a deposit whose method was not recorded.
  const [heldVia, setHeldVia] = useState<"" | "cash" | "qr" | "transfer" | "card">("");
  const [note, setNote] = useState("");
  const [revenue, setRevenue] = useState(0);
  const [collected, setCollected] = useState(0);
  const [outstanding, setOutstanding] = useState(0);
  // What went wrong, and on which booking: said beside the card or row whose control was pressed (`actingOn`), else above the list.
  // `fromLoad`: the day itself could not be read, which the next read that works takes away; anything else stays until staff act or dismiss it.
  const [failure, setFailure] = useState<{ message: string; code: string | null; fromLoad?: true } | null>(null);
  const actingOn = useRef<string | null>(null);
  const setError = useCallback((message: string | null) => setFailure(message === null ? null : { message, code: actingOn.current }), []);
  const [busy, setBusy] = useState(false);
  // A booking's payment, check-in or no-show sent and not yet answered: its control says so until the list is read again (OPS-11).
  const [pending, setPending] = useState<string | null>(null);
  const whilePending = useCallback(async (key: string, run: () => Promise<unknown> | unknown) => {
    setPending(key);
    try {
      await run();
    } finally {
      setPending((p) => (p === key ? null : p));
    }
  }, []);
  // Money handed back at the counter that day (lib/counter-refunds.ts), for the till.
  const [payouts, setPayouts] = useState<CounterPayout[]>([]);
  // A booking being cancelled: what was paid and how, the venue's terms, and the ways to settle it.
  const [cancelling, setCancelling] = useState<{ preview: StaffCancelPreview; venueId: number | null } | null>(null);
  // Weeks of a series being cancelled, with how what was paid is settled.
  const [seriesCx, setSeriesCx] = useState<{ seriesCode: string; weeks: StaffSeriesWeek[]; chosen: string[]; outcome: CancelOutcome } | null>(null);
  // Counter payments owed back on bookings the venue cancelled, whatever their day (lib/counter-refunds.ts).
  const [owed, setOwed] = useState<OwedRefund[]>([]);
  // Entry fees taken at the counter and owed back after a tournament was called off (lib/entry-fee-refunds.ts).
  const [feesOwed, setFeesOwed] = useState<OwedEntryFee[]>([]);
  // Hire kit handed over and not yet back, from any day (lib/store.ts `listOpenHires`), and the moment the list was read, for *Overdue*.
  const [kitOut, setKitOut] = useState<HireRecord[]>([]);
  const [readAt, setReadAt] = useState(() => Date.now());
  // The series whose weeks still to be played are being moved together (lib/series-moves.ts).
  const [seriesMove, setSeriesMove] = useState<string | null>(null);
  // A booking's name, number or email being corrected.
  const [correcting, setCorrecting] = useState<{ b: AdminBookingRow; name: string; phone: string; email: string; scope: CorrectionScope } | null>(null);
  // The day list's filters: unpaid, not checked in, one court, one venue. Kept in the address, as the day is, so
  // changing tab and coming back finds them as they were (B263; components/admin/place.tsx `AddressedKey`).
  const [unpaidParam, setUnpaidParam] = useAddressed<string>("unpaid", "", (v) => v === "" || v === "1");
  const [notInParam, setNotInParam] = useAddressed<string>("notin", "", (v) => v === "" || v === "1");
  const [courtFilter, setCourtFilter] = useAddressed<string>("court", "", (v) => v === "" || /^\d+$/.test(v));
  const onlyUnpaid = unpaidParam === "1";
  const onlyNotIn = notInParam === "1";
  const setOnlyUnpaid = (on: boolean) => setUnpaidParam(on ? "1" : "");
  const setOnlyNotIn = (on: boolean) => setNotInParam(on ? "1" : "");
  // One venue: the dashboard's, which every screen shares (B260), or every venue the member of staff works at
  // (`venues=all`), chosen here and ended by a venue chosen on any screen. Nobody having picked a venue, it is every venue.
  const [dashboardVenueId, setDashboardVenueId] = useDashboardVenue(venues);
  const [venuesParam, setVenuesParam] = useAddressed<string>(
    "venues",
    () => (venues.some((v) => String(v.id) === placeParam("venue")) ? "" : "all"),
    (v) => v === "" || v === "all"
  );
  // The staff booking sheet (OPS-9): open under *Today* or under the day's toolbar, whichever opened it.
  const [walkIn, setWalkIn] = useState<"today" | "list" | null>(null);

  // The latest day asked for: an answer for a day asked for earlier that arrives later is dropped,
  // so the list never shows one day's bookings under another day's heading.
  // `quiet`: read again by itself (every minute, back on the tab, another panel's change), not by staff: a refusal
  // shown stays until staff act or dismiss it, and only a failure to read the day goes once the day is read.
  const asked = useRef(0);
  const load = useCallback(async ({ quiet = false }: { quiet?: boolean } = {}) => {
    const mine = ++asked.current;
    setBusy(true);
    if (!quiet) setError(null);
    try {
      const res = await fetch(`/api/admin/bookings?date=${date}`, {
        cache: "no-store",
      });
      const data = await readJson(res);
      if (mine !== asked.current) return;
      if (!res.ok) throw new Error(t.err(data, t("bk.loadFailed")));
      setBookings(data.bookings);
      setPayouts(Array.isArray(data.payouts) ? data.payouts : []);
      setOwed(Array.isArray(data.owed) ? data.owed : []);
      setFeesOwed(Array.isArray(data.feesOwed) ? data.feesOwed : []);
      setKitOut(Array.isArray(data.kitOut) ? data.kitOut : []);
      setReadAt(Date.now());
      setRevenue(data.revenue);
      setCollected(data.collected);
      setOutstanding(data.outstanding);
      if (quiet) setFailure((f) => (f?.fromLoad ? null : f));
      loaded();
    } catch (err) {
      if (mine !== asked.current) return;
      setFailure({ message: err instanceof Error ? err.message : t("bk.loadFailed"), code: null, fromLoad: true });
      setBookings(null);
    } finally {
      if (mine === asked.current) setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `loaded` is stable
  }, [date, t]);
  // Read again every minute while it is on screen: online bookings, cancellations, check-ins and payments show (audit R8 X2-14).
  const { updatedAt, loaded } = useAutoRefresh(() => load({ quiet: true }));

  useEffect(() => {
    load();
  }, [load]);

  // "/" to the search box, "n" for a new booking: never while something is being typed, nor with a modifier held.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typingIn(e.target)) return;
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "n" && newBookingRef.current) {
        e.preventDefault();
        newBookingRef.current.click();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** Ask which courts this booking could move to, then show the picker. */
  async function openMove(code: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/bookings/move?code=${encodeURIComponent(code)}`, {
        cache: "no-store",
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("bk.courtsLoadFailed")));
      if (data.courts.length === 0) {
        setError(t("bk.noOtherCourt", { code }));
        return;
      }
      setMoving({ code, courts: data.courts });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.courtsLoadFailed"));
    }
  }

  /** A lane given on arrival: which lane to check it in on, the one held for it or another free for its time. */
  async function openLane(b: AdminBookingRow, via?: CounterMethod) {
    setError(null);
    setNotice(null);
    setCheckingIn(null);
    try {
      const res = await fetch(`/api/admin/bookings/move?code=${encodeURIComponent(b.code)}`, { cache: "no-store" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("bk.courtsLoadFailed")));
      setLaneFor({ code: b.code, own: { id: b.courtId, name: b.courtName }, courts: data.courts, ...(via ? { via, cents: counterDueCents(b) } : {}) });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.courtsLoadFailed"));
    }
  }

  async function checkInOnLane(code: string, laneId: number, via?: CounterMethod, cents?: number) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/check-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, laneId, ...(via ? { paidVia: via, expectedCounterCents: cents } : {}) }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("bk.checkInFailed")));
      setLaneFor(null);
      load();
      if (data.paymentError) setError(t("fd.in.notPaid", { code, reason: t.err(data.paymentError, t("bk.paymentFailed")) }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.checkInFailed"));
    }
  }

  /** One more game on a booking sold by the game, while the lane is free after it (lib/store.ts `addGames`). */
  async function addGame(code: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/bookings/games", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, add: 1 }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("bowl.addFailed")));
      setNotice(t("bowl.added", { code, games: data.booking.games, amount: money(data.priceChange) }));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bowl.addFailed"));
    }
  }

  async function moveTo(code: string, courtId: number) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/bookings/move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, courtId }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("bk.moveFailed")));
      setNotice(t("bk.moved", { code, from: data.from, to: data.to }));
      setMoving(null);
      load();
      window.dispatchEvent(new Event("attention:refresh"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.moveFailed"));
    }
  }

  function openChange(b: AdminBookingRow) {
    setError(null);
    setNotice(null);
    setMoving(null);
    setChanging(b);
    setChangeCoach(b.coachId ?? null);
    setCoachMoney(null);
  }

  /** The difference owed for a dearer coach, taken at the counter (lib/lesson-coaches.ts): its own receipt. */
  async function collectCoachDifference(b: AdminBookingRow, changeId: number, via: CounterMethod, closePage = false) {
    setError(null);
    setPaying(null);
    try {
      const res = await fetch("/api/admin/bookings/lesson-coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId: b.venueId, changeId, method: via, ...(closePage ? { closePage: true } : {}) }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("bk.paymentFailed")));
      setNotice(t("co6.bk.owedTaken", { amount: money(data.amount), code: b.code }));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.paymentFailed"));
    }
  }

  function openKit(b: AdminBookingRow, mode: "take" | "return") {
    if (mode === "return") {
      if (b.hire) openReturn(b.hire);
      return;
    }
    setError(null);
    setNotice(null);
    // The deposit for each item hired, on a resource hired by the item (lib/types.ts `hireDeposit`); staff may type another.
    const expected = b.depositExpected ?? b.courtDeposit;
    setKit({ code: b.code, mode: "take", deposit: expected, courtName: b.courtName, items: b.hireItems ?? 1, each: b.courtDeposit, via: null });
    setHeldVia("");
    setDeposit(String(expected));
  }

  /** Take kit back, from its booking's row or from *Kit still out*, whatever day it went out. */
  function openReturn(h: HireRecord) {
    setError(null);
    setNotice(null);
    setKit({
      code: h.bookingCode,
      mode: "return",
      deposit: h.deposit,
      courtName: h.courtName,
      via: h.depositVia ?? h.depositViaStated?.via ?? null,
      legacy: h.deposit > 0 && !h.depositVia,
      stated: h.depositViaStated ?? null,
    });
    setHeldVia("");
    setCondition("ok");
    setDeductions([]);
    setNote("");
    fetch(`/api/admin/hire?venueId=${h.venueId}`, { cache: "no-store" })
      .then((r) => readJson(r))
      .then((d) => setTreatments(Array.isArray(d.deductions) ? d.deductions : []))
      .catch(() => setTreatments([]));
  }

  /** Say, once, how a deposit taken before the method was recorded was held (lib/store.ts `stateDepositMethod`, ADR 0068). */
  async function stateMethod() {
    if (!kit || heldVia === "") return setError(t("fx4.bk.needMethod"));
    setError(null);
    try {
      const res = await fetch("/api/admin/hire", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: kit.code, action: "state_method", via: heldVia }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("m68.hire.failed")));
      const stated = data.hire?.depositViaStated ?? null;
      setKit({ ...kit, via: stated?.via ?? heldVia, stated });
      setHeldVia("");
      setNotice(t("m68.hire.saved", { method: heldVia === "qr" ? "QR" : t(`c.via.${heldVia}` as "c.via.cash") }));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("m68.hire.failed"));
    }
  }

  /** Hand the kit over, or take it back and settle the deposit. */
  async function submitKit() {
    if (!kit) return;
    setError(null);
    setNotice(null);
    // Said, not assumed: a deposit above nothing is held some way, and what is kept back follows it.
    if (kit.mode === "take" && Number(deposit) > 0 && heldVia === "") return setError(t("fx4.bk.needMethod"));
    if (kit.mode === "return" && kit.via === null && kit.deposit > 0 && withheld > 0 && heldVia === "") return setError(t("fx4.bk.needMethod"));
    try {
      const res = await fetch("/api/admin/hire", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          kit.mode === "take"
            ? { code: kit.code, action: "take", deposit: Number(deposit), ...(Number(deposit) > 0 ? { via: heldVia } : {}) }
            : {
                code: kit.code,
                action: "return",
                condition,
                deductions: deductions.map((d) => ({ reason: d.reason, amount: Number(d.amount) })),
                note,
                ...(kit.via === null && heldVia !== "" ? { via: heldVia } : {}),
              }
        ),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("bk.hireFailed")));
      setNotice(
        kit.mode === "take"
          ? t("bk.kitOut", { kit: kit.courtName, code: kit.code, amount: money(data.hire.deposit) })
          : data.hire.withheld > 0
            ? t("bk.kitSettledKept", {
                code: kit.code,
                kept: money(data.hire.withheld),
                returned: money(data.hire.deposit - data.hire.withheld),
              })
            : t("bk.kitSettledFull", { code: kit.code, amount: money(data.hire.deposit) })
      );
      setKit(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.hireFailed"));
    }
  }

  /** Cancelling: first what was paid and how, and the venue's terms (lib/counter-refunds.ts), then a choice. */
  async function cancelBooking(code: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/bookings/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, preview: true }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("bk.cancelFailed")));
      setCancelling({ preview: data.preview, venueId: bookings?.find((b) => b.code === code)?.venueId ?? null });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.cancelFailed"));
    }
  }

  /** Cancel it, settled as chosen, on the amount staff were shown. */
  async function confirmCancel(option: StaffCancelOption) {
    if (!cancelling) return;
    const code = cancelling.preview.code;
    setError(null);
    try {
      const res = await fetch("/api/admin/bookings/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, outcome: option.outcome, expectRefund: option.refund }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("bk.cancelFailed")));
      const settled = data.settled as { outcome: CancelOutcome; kept: number; paidOut?: { amount: number }; credited?: number } | null;
      setNotice(
        settled?.paidOut
          ? t("p8a.cx.donePaidOut", { code, amount: money(settled.paidOut.amount) })
          : settled?.credited
            ? t("p8a.cx.doneCredit", { code, amount: money(settled.credited) })
            : settled?.outcome === "keep"
              ? t("p8a.cx.doneKept", { code, kept: money(settled.kept) })
              : t("p8a.cx.done", { code })
      );
      setCancelling(null);
      load();
      window.dispatchEvent(new Event("attention:refresh"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.cancelFailed"));
    }
  }

  /** The weeks of a series still to come, each with its own terms. */
  async function openSeriesCancel(seriesCode: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/bookings/cancel-series", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seriesCode, preview: true }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("p8a.sx.failed")));
      const weeks = data.weeks as StaffSeriesWeek[];
      setSeriesCx({ seriesCode, weeks, chosen: weeks.filter((w) => w.open).map((w) => w.code), outcome: "back" });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("p8a.sx.failed"));
    }
  }

  async function confirmSeriesCancel() {
    if (!seriesCx) return;
    setError(null);
    const expect = Object.fromEntries(
      seriesCx.weeks.filter((w) => seriesCx.chosen.includes(w.code)).map((w) => [w.code, weekOption(w, seriesCx.outcome).refund])
    );
    try {
      const res = await fetch("/api/admin/bookings/cancel-series", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seriesCode: seriesCx.seriesCode, codes: seriesCx.chosen, outcome: seriesCx.outcome, expect }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("p8a.sx.failed")));
      const left = data.left as { code: string; error: string }[];
      setNotice(
        [t("p8a.sx.done", { n: data.cancelled.length }), left.length > 0 ? t("p8a.sx.left", { list: left.map((l) => `${l.code} (${t.err(l.error)})`).join(", ") }) : ""]
          .filter(Boolean)
          .join(" ")
      );
      setSeriesCx(null);
      load();
      window.dispatchEvent(new Event("attention:refresh"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("p8a.sx.failed"));
    }
  }

  function openCorrect(b: AdminBookingRow) {
    setError(null);
    setNotice(null);
    setCorrecting({ b, name: b.name, phone: b.phone, email: b.email ?? "", scope: "booking" });
  }

  /**
   * A booking's name, number or email put right (lib/booking-corrections.ts).
   * A new number refused by a policy this venue lets its managers override:
   * a manager is asked why, and it is sent again with the override.
   */
  async function submitCorrection(override?: { policy: string; reason: string }) {
    if (!correcting) return;
    const { b, name, phone, email, scope } = correcting;
    setError(null);
    try {
      const res = await fetch("/api/admin/bookings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: b.code,
          name,
          phone,
          email: email.trim() === "" ? null : email.trim(),
          scope,
          ...(override ? { overridePolicies: [override.policy], overrideReason: override.reason } : {}),
        }),
      });
      const data = await readJson(res);
      if (!res.ok && !override && data.overridable === true && typeof data.policy === "string") {
        const reason = await askText({
          title: t("p8a.fix.overrideTitle"),
          body: (
            <>
              <p>{t.err(data)}</p>
              <p className="mt-2">{t("p8a.fix.overrideBody")}</p>
            </>
          ),
          label: t("p8a.fix.overrideLabel"),
          multiline: true,
          confirmLabel: t("p8a.fix.overrideGo"),
          cancelLabel: t("c.neverMind"),
        });
        if (reason === null) return;
        return await submitCorrection({ policy: data.policy, reason });
      }
      if (!res.ok) throw new Error(t.err(data, t("p8a.fix.failed")));
      setNotice(t("p8a.fix.saved", { codes: (data.codes as string[]).join(", ") }));
      setCorrecting(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("p8a.fix.failed"));
    }
  }

  async function checkConcession(b: AdminBookingRow, outcome: "seen" | "refused", remember?: string, via?: CounterMethod) {
    setError(null);
    try {
      const res = await fetch("/api/admin/concessions/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: b.id, outcome, remember, via }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("bk.recordFailed")));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.recordFailed"));
    }
  }

  /**
   * One person (or a place nobody is named on) taken off a booking at the
   * counter, the others staying booked (lib/place-withdrawals.ts): in full, on
   * the record. The server says why where it cannot be done.
   */
  async function withdrawPerson(b: AdminBookingRow, placeId: number | null, name: string | null) {
    const title = placeId === null ? t("ent.bk.giveUpQuestion", { code: b.code }) : t("ent.bk.takeOffQuestion", { name: name ?? "?", code: b.code });
    const yes = await ask({
      title,
      body: placeId === null ? t("ent.bk.giveUpBody") : t("ent.bk.takeOffBody"),
      confirmLabel: placeId === null ? t("ent.bk.giveUpGo") : t("ent.bk.takeOffGo"),
      cancelLabel: t("c.neverMind"),
      tone: "danger",
    });
    if (!yes) return;
    // The reason is optional: skipped, it goes ahead without one.
    const reason = (await askText({ title, label: t("ent.bk.reason"), multiline: true, confirmLabel: t("c.save"), cancelLabel: t("c.skip") })) ?? "";
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/bookings/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: b.code, ...(placeId === null ? { unnamed: 1 } : { placeId }), reason }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("ent.bk.takeOffFailed")));
      const w = data.withdrawal as { name: string | null; refund: number; owedLess: number; units: number; price: number; how: string; deposit?: number };
      // On an account already invoiced, the booker's part is a credit note on the account; a deposit's part goes back as paid.
      const onAccount = w.how === "account" ? Math.round((w.refund - (w.deposit ?? 0)) * 100) / 100 : 0;
      setNotice(
        [
          w.name ? t("ent.bk.tookOff", { name: w.name }) : t("ent.bk.gaveUp"),
          w.owedLess > 0 ? t("ent.bk.owedLess", { amount: money(w.owedLess) }) : "",
          onAccount > 0 ? t("pw6.bk.toAccount", { amount: money(onAccount) }) : "",
          w.refund - onAccount > 0 ? t("ent.bk.refunded", { amount: money(w.refund - onAccount) }) : "",
          w.refund <= 0 && w.owedLess <= 0 && w.units <= 0 ? t("ent.bk.noPrice") : "",
          w.units > 0 ? t("ent.bk.unitsBack", { n: w.units }) : "",
        ]
          .filter(Boolean)
          .join(" ")
      );
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("ent.bk.takeOffFailed"));
    }
  }

  /** One person's concession on their own place: their proof seen, or not. */
  async function checkPlaceConcession(b: AdminBookingRow, placeBenefitId: number, outcome: "seen" | "refused", remember?: string) {
    setError(null);
    try {
      const res = await fetch("/api/admin/concessions/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: b.id, placeBenefitId, outcome, remember }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("bk.recordFailed")));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.recordFailed"));
    }
  }

  /** The venue's note on this customer (lib/customer-notes.ts): written, changed, or cleared. */
  function writeNote(b: AdminBookingRow) {
    setError(null);
    setNoteEdit({ code: b.code, text: b.staffNote ?? "" });
  }

  /** The note written in the row, saved (or, empty, cleared). */
  async function saveNote(b: AdminBookingRow) {
    if (!noteEdit || noteEdit.code !== b.code) return;
    setError(null);
    const res = await fetch("/api/admin/customer-notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ venueId: b.venueId, phone: b.phone, note: noteEdit.text }),
    });
    const data = await readJson(res);
    if (!res.ok) return setError(t.err(data, t("bk.noteFailed")));
    setNoteEdit(null);
    load();
  }

  /** What the note has said and who changed it, newest first (lib/customer-notes.ts `noteHistory`): the venue's staff's, as the note is. */
  async function showNoteHistory(b: AdminBookingRow) {
    setError(null);
    const res = await fetch(`/api/admin/customer-notes?venueId=${b.venueId}&history=1`, withBookingPhone(b.phone));
    const data = await readJson(res);
    if (!res.ok) return setError(t.err(data, t("bk.noteFailed")));
    const changes = (data.history ?? []) as { action: string; previous: string | null; note: string | null; changedBy: string | null; changedAt: string }[];
    const said = (c: (typeof changes)[number]) =>
      c.action === "erased" ? t("sec.note.erased", { was: c.previous ?? "" }) : c.action === "baseline" ? t("sec.note.baseline", { note: c.note ?? "" }) : t("sec.note.set", { note: c.note ?? "", was: c.previous ?? "—" });
    window.alert(
      changes.length === 0
        ? t("sec.note.noHistory")
        : [t("sec.note.historyTitle", { name: b.name }), ...changes.map((c) => `${clock.when(c.changedAt, b.venueId)} · ${c.changedBy ?? "—"} · ${said(c)}`)].join("\n")
    );
  }

  /** The customer signed the venue's waiver on paper at the desk (lib/waivers.ts). */
  async function paperWaiver(b: AdminBookingRow) {
    if (!(await ask({ title: t("bk.waiverQuestion", { name: b.name }), body: t("bk.waiverBody"), confirmLabel: t("bk.waiverGo"), cancelLabel: t("c.neverMind") }))) return;
    setError(null);
    const res = await fetch("/api/admin/waiver/sign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookingId: b.id }),
    });
    const refused = res.ok ? null : t.err(await readJson(res), t("bk.recordFailed"));
    // Read again first: the refusal is said after, so the new list does not take it away.
    await load();
    if (refused) setError(refused);
  }

  /** Onto a company or school account (lib/accounts.ts), or off it again. */
  async function charge(b: AdminBookingRow, accountId: number | null, overrideReason?: string) {
    setError(null);
    const res = await fetch("/api/admin/accounts/charge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookingId: b.id, accountId, ...(overrideReason ? { overrideReason } : {}) }),
    });
    const data = await readJson(res);
    if (!res.ok) {
      // An account with an invoice too long overdue takes no more bookings; staff may go past that with a reason (recorded).
      if (data.code === "ACCOUNT_OVERDUE" && overrideReason === undefined) {
        const why = await askText({
          title: t("fx4.acc.overrideTitle"),
          body: t.err(data, t("bk.accountFailed")),
          label: t("fx4.acc.overrideLabel"),
          required: true,
          multiline: true,
          confirmLabel: t("fx4.acc.overrideGo"),
          cancelLabel: t("c.neverMind"),
        });
        if (why && why.trim().length >= 3) return charge(b, accountId, why.trim());
      }
      await load();
      return setError(t.err(data, t("bk.accountFailed")));
    }
    load();
  }

  /** Paid with passes, one for the booking or one person's own for each place (lib/pass-rules.ts): the refusal, or null once paid. */
  async function payWithPasses(code: string, passCodes: string[]): Promise<string | null> {
    setError(null);
    try {
      const res = await fetch("/api/admin/bookings/passes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, passCodes }),
      });
      const data = await readJson(res);
      if (!res.ok) return t.err(data, t("stk.bk.failed"));
      setPaying(null);
      load();
      return null;
    } catch {
      return t("stk.bk.failed");
    }
  }

  async function togglePaid(code: string, paid: boolean, via?: CounterMethod, expectedCounterCents?: number) {
    setError(null);
    setPaying(null);
    if (!paid && !(await ask({ title: t("bk.unpaidConfirm", { code }), confirmLabel: t("bk.unpaidGo"), cancelLabel: t("c.neverMind") }))) return;
    try {
      const res = await fetch("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, paid, via, expectedCounterCents }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("bk.paymentFailed")));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.paymentFailed"));
    }
  }

  /**
   * Somebody on a members' session whose membership no longer covers it
   * (`MV6_DESK_WARNING`): who and why, said in the booking's row, where staff
   * decide and, admitting them, say why (sent with `admit`, recorded with the
   * check-in). Null: not that warning.
   */
  function admissionLines(data: { code?: string; warnings?: { name: string; date: string; lapse?: { kind: string; until?: string } }[] }): string[] | null {
    return memberWarningLines(t, data);
  }

  /** Checked in (or out); with `paidVia`, *In & paid*: checked in and marked paid that way in the same request. */
  async function toggleCheckIn(code: string, out: boolean, admit?: { note: string }, paidVia?: CounterMethod, paidCents?: number) {
    setError(null);
    setCheckingIn(null);
    try {
      const res = await fetch("/api/admin/check-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, out, ...(admit ? { admit: true, note: admit.note } : {}), ...(paidVia ? { paidVia, expectedCounterCents: paidCents } : {}) }),
      });
      const data = await readJson(res);
      const lines = !res.ok && !admit ? admissionLines(data) : null;
      if (lines) return setAdmitting({ code, out, lines, note: "", ...(paidVia ? { paidVia, paidCents } : {}) });
      if (!res.ok) throw new Error(t.err(data, t("bk.checkInFailed")));
      setAdmitting(null);
      await load();
      if (data.paymentError) setError(t("fd.in.notPaid", { code, reason: t.err(data.paymentError, t("bk.paymentFailed")) }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.checkInFailed"));
    }
  }

  /** Admitted all the same, with the reason staff gave in the row; or not. */
  async function decideAdmission(admit: boolean) {
    const a = admitting;
    setAdmitting(null);
    if (!a || !admit) return;
    if (a.placeId !== undefined) await markPerson(a.code, a.placeId, "arrived", { note: a.note });
    else await toggleCheckIn(a.code, a.out, { note: a.note }, a.paidVia, a.paidCents);
  }

  /** *In & paid* (how, as staff say) or *In, pay later*; a lane given on arrival is chosen first, as for any check-in. */
  function checkInFor(b: AdminBookingRow, via?: CounterMethod) {
    setCheckingIn(null);
    if (b.laneOnArrival) return openLane(b, via);
    return toggleCheckIn(b.code, false, undefined, via, via ? counterDueCents(b) : undefined);
  }

  /** What 30 or 60 minutes more would do (worked out, nothing kept), shown in the row before staff say how it is paid. */
  async function quoteExtension(b: AdminBookingRow, minutes: number) {
    setError(null);
    setExtending({ code: b.code, minutes, quote: null });
    try {
      const res = await fetch(`/api/admin/bookings/extend?code=${encodeURIComponent(b.code)}&minutes=${minutes}`, { cache: "no-store" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("fd.ext.failed")));
      setExtending({ code: b.code, minutes, quote: { until: data.until, priceChange: data.priceChange, paid: data.paid === true, breakdown: data.breakdown ?? null } });
    } catch (err) {
      setExtending({ code: b.code, minutes: null, quote: null });
      setError(err instanceof Error ? err.message : t("fd.ext.failed"));
    }
  }

  /** The time added (lib/store.ts `extendBooking`): to what is owed, or paid now the way staff say. */
  async function extend(b: AdminBookingRow, minutes: number, via?: CounterMethod) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/bookings/extend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: b.code, minutes, ...(via ? { via } : {}) }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("fd.ext.failed")));
      setExtending(null);
      const time = formatMinute(data.booking.endMin, t.locale);
      load();
      if (data.paymentError) setError(t("fd.ext.notPaid", { code: b.code, time, reason: t.err(data.paymentError, t("bk.paymentFailed")) }));
      else if (data.paid)
        setNotice(
          via && data.priceChange > 0
            ? t("fd.xp.done", { code: b.code, time, amount: money(data.priceChange), method: t(`c.via.${via}`), receipt: data.receipt ?? "—" })
            : t("fd.xp.doneFree", { code: b.code, time })
        );
      else
        setNotice(
          via && data.booking.paymentStatus === "paid"
            ? t("fd.ext.donePaid", { code: b.code, time, method: t(`c.via.${via}`) })
            : data.breakdown?.arrangement === "account"
              ? t("fd.ext.doneAccount", { code: b.code, time, amount: money(data.priceChange), name: data.breakdown.account ?? "" })
              : t("fd.ext.done", { code: b.code, time, amount: money(data.priceChange) })
        );
    } catch (err) {
      setError(err instanceof Error ? err.message : t("fd.ext.failed"));
    }
  }

  /**
   * Stop a number booking this venue online again — somebody filling the
   * evening with bookings nobody plays. Their bookings stay until cancelled.
   */
  async function blockNumber(b: AdminBookingRow) {
    const reason = await askText({
      title: t("bk.blockQuestion", { phone: b.phone, venue: b.venueName }),
      body: t("bk.blockBody"),
      label: t("bk.blockLabel"),
      multiline: true,
      confirmLabel: t("bk.blockNumber"),
      cancelLabel: t("c.neverMind"),
      tone: "danger",
    });
    if (reason === null) return;
    setError(null);
    try {
      const res = await fetch(`/api/admin/venues/${b.venueId}/blocked-phones`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: b.phone, reason }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("bk.blockFailed")));
      setNotice(t("bk.blocked", { phone: b.phone, venue: b.venueName, place: tabName("venues") }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.blockFailed"));
    }
  }

  async function forgiveStrikes(b: AdminBookingRow) {
    const forgive = await ask({
      title: t("bk.forgiveTitle", { phone: b.phone, count: b.strikes?.count ?? 0, venue: b.venueName }),
      body: t("bk.forgiveBody"),
      confirmLabel: t("bk.forgiveGo"),
      cancelLabel: t("c.neverMind"),
    });
    if (!forgive) return;
    setError(null);
    try {
      const res = await fetch("/api/admin/strikes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId: b.venueId, phone: b.phone }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("bk.forgiveFailed")));
      setNotice(t("bk.forgiven", { phone: b.phone, venue: b.venueName }));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.forgiveFailed"));
    }
  }

  /** One person a booking names arrived, did not, or clear it (lib/store.ts `markPlace`). */
  async function markPerson(code: string, placeId: number, mark: "arrived" | "no_show" | "clear", admit?: { note: string }) {
    setError(null);
    try {
      const res = await fetch("/api/admin/check-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, placeId, mark, ...(admit ? { admit: true, note: admit.note } : {}) }),
      });
      const data = await readJson(res);
      const lines = !res.ok && !admit ? admissionLines(data) : null;
      if (lines) return setAdmitting({ code, out: false, placeId, lines, note: "" });
      if (!res.ok) throw new Error(t.err(data, t("bk.checkInFailed")));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.checkInFailed"));
    }
  }

  async function toggleNoShow(code: string, noShow: boolean) {
    // A no-show can cost the customer: past the venue's strike limit, they pay online to book.
    // The dialog names where strikes are set by this account's own tab bar (B92): *Venue details* to a branch's staff.
    if (noShow && !(await ask({ title: t("bk.noShowTitle", { code }), body: t("bk.noShowBody", { place: tabName("venues"), section: t("cxl.title") }), confirmLabel: t("bk.noShowGo"), cancelLabel: t("c.neverMind") }))) return;
    setError(null);
    try {
      const res = await fetch("/api/admin/no-show", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, noShow }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("bk.updateFailed")));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.updateFailed"));
    }
  }

  async function paySeries(seriesCode: string, via?: CounterMethod) {
    setPaying(null);
    if (!via) {
      // Ask how first, as for one booking.
      setPaying(`series:${seriesCode}`);
      return;
    }
    setError(null);
    try {
      const res = await fetch("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seriesCode, via }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("bk.paymentFailed")));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.paymentFailed"));
    }
  }

  const act: Act = rowActs(actingOn, {
    paying,
    setPaying,
    checkingIn,
    setCheckingIn,
    checkInFor: (b: AdminBookingRow, via?: CounterMethod) => whilePending(`in:${b.code}`, () => checkInFor(b, via)),
    pending,
    admitting,
    setAdmitNote: (code: string, note: string) => setAdmitting((a) => (a && a.code === code ? { ...a, note } : a)),
    decideAdmission: (_code: string, admit: boolean) => decideAdmission(admit),
    noteEdit,
    setNoteText: (code: string, text: string) => setNoteEdit((n) => (n && n.code === code ? { ...n, text } : n)),
    saveNote,
    closeNote: () => setNoteEdit(null),
    extending,
    openExtend: (b: AdminBookingRow) => {
      setError(null);
      setExtending({ code: b.code, minutes: null, quote: null });
    },
    quoteExtension,
    extend,
    closeExtend: () => setExtending(null),
    extrasDone: (said?: string) => {
      if (said) setNotice(said);
      load();
    },
    failure: null,
    readAt,
    dismissFailure: () => setFailure(null),
    togglePaid: (code: string, paid: boolean, via?: CounterMethod, expectedCounterCents?: number) => whilePending(`pay:${code}`, () => togglePaid(code, paid, via, expectedCounterCents)),
    toggleCheckIn: (code: string, out: boolean) => whilePending(`in:${code}`, () => toggleCheckIn(code, out)),
    checkOut: async (b: AdminBookingRow) => {
      const yes = await ask({
        title: t("bk.checkOutQuestion", { name: b.name, code: b.code }),
        body: t("bk.checkOutBody"),
        confirmLabel: t("bk.checkOutGo"),
        cancelLabel: t("c.neverMind"),
        tone: "danger",
      });
      if (yes) await whilePending(`in:${b.code}`, () => toggleCheckIn(b.code, true));
    },
    toggleNoShow: (code: string, noShow: boolean) => whilePending(`noshow:${code}`, () => toggleNoShow(code, noShow)),
    markPerson,
    openKit,
    openMove,
    openChange,
    cancelBooking,
    openSeriesCancel,
    openSeriesMove: (seriesCode: string) => {
      setError(null);
      setNotice(null);
      setSeriesMove(seriesCode);
    },
    openCorrect,
    paySeries,
    blockNumber,
    forgiveStrikes,
    checkConcession,
    charge,
    writeNote,
    showNoteHistory,
    paperWaiver,
    withdrawPerson,
    checkPlaceConcession,
    payWithPasses,
    collectCoachDifference,
    openLane,
    addGame,
  });

  // Through the filters; the venue column only where more than one venue is shown.
  // The venues to choose from: the member of staff's, and any other the day's bookings are at.
  const dayVenues = [...new Map([...venues.map((v) => [v.id, v.name] as const), ...(bookings ?? []).map((b) => [b.venueId, b.venueName] as const)]).entries()];
  const venueFilter = venuesParam === "all" || dayVenues.length < 2 ? "" : String(dashboardVenueId);
  const atVenue = (b: AdminBookingRow) => venueFilter === "" || String(b.venueId) === venueFilter;
  const manyVenues = new Set((bookings ?? []).filter(atVenue).map((b) => b.venueId)).size > 1;
  const dayCourts = [...new Map((bookings ?? []).filter(atVenue).map((b) => [b.courtId, manyVenues ? `${b.courtName} · ${b.venueName}` : b.courtName])).entries()];
  // A court kept from another day or venue, with no booking here, filters nothing: the list is never emptied by a court not on it.
  const courtShown = dayCourts.some(([id]) => String(id) === courtFilter) ? courtFilter : "";
  const passes = (b: AdminBookingRow) =>
    (!onlyUnpaid || (b.status === "confirmed" && b.paymentStatus !== "paid" && b.totalPrice > 0)) &&
    (!onlyNotIn || (b.status === "confirmed" && !b.checkedInAt)) &&
    (courtShown === "" || String(b.courtId) === courtShown) &&
    atVenue(b);
  const shown = (bookings ?? []).filter(passes);
  const showVenue = new Set(shown.map((b) => b.venueId)).size > 1;
  // The booking the address names (a search, a schedule cell, a line of *Today*) hidden by a filter kept from before
  // (B263): the filters that hide it are taken off, once for that booking, so it is never picked out out of sight.
  const foundRow = found ? (bookings ?? []).find((b) => b.code === found) : undefined;
  const foundHidden = foundRow !== undefined && !passes(foundRow);
  const foundElsewhere = foundRow !== undefined && !atVenue(foundRow);
  const widenedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!found || !foundRow || widenedFor.current === found) return;
    widenedFor.current = found;
    if (!foundHidden) return;
    setUnpaidParam("");
    setNotInParam("");
    setCourtFilter("");
    if (foundElsewhere) setVenuesParam("all");
  }, [found, foundRow, foundHidden, foundElsewhere, setUnpaidParam, setNotInParam, setCourtFilter, setVenuesParam]);
  // The booking the address names, scrolled to once the day's list shows it: the card on a phone, the row on a screen.
  useEffect(() => {
    if (!found || !bookings || foundHidden || scrolledTo.current === found) return;
    const marked = [...document.querySelectorAll<HTMLElement>('[data-found="true"]')];
    if (marked.length === 0) return;
    scrolledTo.current = found;
    (marked.find((el) => el.getClientRects().length > 0) ?? marked[0]).scrollIntoView?.({ block: "center" });
  }, [found, bookings, foundHidden]);
  const filtered = onlyUnpaid || onlyNotIn || courtShown !== "" || venueFilter !== "";
  // A refusal on a booking shown is said beside it; anything else (the day not loading, a panel above the list) above the list.
  act.failure = failure?.code && shown.some((b) => b.code === failure.code) ? { code: failure.code, message: failure.message } : null;
  const error = failure && !act.failure ? failure.message : null;
  /** Open what a search found: its day, the booking picked out. */
  const openHit = (h: BookingHit) => {
    setDate(h.date);
    setFound(h.code);
    setHits(null);
  };

  // *Today* (OPS-1, OPS-2) on today's list: the day in numbers moves into it from the line of figures.
  const today = todayLocal();
  const isToday = date === today;
  /** A line of *Today* names a booking: picked out in the list and scrolled to, again if it already was. */
  const openRow = (code: string) => {
    if (code === found) {
      const marked = [...document.querySelectorAll<HTMLElement>('[data-found="true"]')];
      (marked.find((el) => el.getClientRects().length > 0) ?? marked[0])?.scrollIntoView?.({ block: "center" });
    } else setFound(code);
  };

  /**
   * *Today*'s "and n more": the day list narrowed to what that line counts (unpaid, or not checked in; every court and
   * venue), brought into view with its filters; kit overdue goes to the kit still out.
   */
  const showAll = (what: "unpaid" | "noshow" | "kit") => {
    setCourtFilter("");
    setVenuesParam("all");
    if (what === "kit") return goToTarget("kit-still-out");
    setOnlyUnpaid(what === "unpaid");
    setOnlyNotIn(what === "noshow");
    goToTarget("day-filters");
  };

  /** Booked from the sheet: said and shown, and the day read again with the new booking picked out and scrolled to. */
  const walkInBooked = (b: WalkInBooked) => {
    setWalkIn(null);
    setFailure(null);
    const said = bookedWords(t, b);
    setNotice(said);
    announce(said);
    setFound(b.code);
    if (b.date !== date) setDate(b.date);
    else void load();
  };
  const walkInSheet = walkIn && (
    <FocusPanel key={`walk-in-${walkIn}`} label={t("wi.title")} onClose={() => setWalkIn(null)} testId="walk-in-focus">
      <WalkInSheet
        venues={venues}
        date={date}
        onBooked={walkInBooked}
        onClose={() => setWalkIn(null)}
      />
    </FocusPanel>
  );

  return (
    <div className="space-y-4">
      <style>{PRINT_CSS}</style>
      {isToday &&
        (bookings ? (
          <TodayOverview
            date={date}
            bookings={bookings}
            kitOut={kitOut}
            owedCount={owed.length + feesOwed.length}
            now={readAt}
            revenue={revenue}
            collected={collected}
            outstanding={outstanding}
            onOpen={openRow}
            onShowAll={showAll}
            onWalkIn={venues.length > 0 ? () => setWalkIn("today") : undefined}
          />
        ) : (
          // Its place kept while the day is read, sized like it, so nothing below moves when it arrives (B137).
          <TodayPlaceholder walkIn={venues.length > 0} />
        ))}
      {walkIn === "today" && walkInSheet}
      {decisions}
      <AttentionPanel />
      <EnquiriesPanel />
      <EntryDesk venues={venues} />
      <DoorEvents venues={venues} />
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          // Enter again on a search that found one booking opens it.
          if (hits && hits.length === 1 && searched === query.trim()) return openHit(hits[0]);
          if (query.trim().length < 3) return setHits(null);
          const res = await fetch(`/api/admin/bookings?q=${encodeURIComponent(query.trim())}`, { cache: "no-store" });
          setSearched(query.trim());
          setHits(res.ok ? ((await readJson(res)).hits as BookingHit[]) : []);
        }}
      >
        <input
          ref={searchRef}
          type="search"
          title={t("fd.keys")}
          aria-label={t("bk.find")}
          placeholder={t("bk.findPlaceholder")}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (e.target.value === "") setHits(null);
          }}
          className={`min-h-10 ${STAFF_TAP} w-80 max-w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none`}
        />
        <button type="submit" className={`min-h-10 ${STAFF_TAP} rounded-md border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:border-brand-500`}>
          {t("bk.findButton")}
        </button>
        <button
          type="button"
          onClick={() => setScanning(true)}
          title={t("qr.openTitle")}
          className={`inline-flex min-h-10 ${STAFF_TAP} items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-semibold text-white shadow-sm hover:bg-primary-hover`}
          data-testid="qr-open"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10" />
          </svg>
          {t("qr.open")}
        </button>
      </form>
      {scanning && <QrCheckIn onClose={() => setScanning(false)} onCheckedIn={load} />}
      {hits && (
        <div className="rounded-lg border border-slate-200 bg-white text-sm shadow-sm">
          {hits.length === 0 ? (
            <p className="px-4 py-3 text-slate-500">{t("bk.noHits")}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {hits.map((h) => (
                <li key={h.code}>
                  <button
                    type="button"
                    onClick={() => openHit(h)}
                    className="flex w-full flex-wrap gap-x-3 px-4 py-2 text-left hover:bg-brand-50"
                  >
                    <span className="font-mono font-semibold">{h.code}</span>
                    <span>
                      {h.date} {formatHour(h.startHour, t.locale)}–{formatHour(h.endHour, t.locale)}
                    </span>
                    <span className="text-slate-600">
                      {h.courtName}, {h.venueName}
                    </span>
                    <span>{h.name}</span>
                    <span className="text-slate-500">{h.phone}</span>
                    <StatusPill tone={h.status === "cancelled" ? "neutral" : h.paymentStatus === "paid" ? "success" : "warning"}>
                      {h.status === "cancelled" ? t("bk.hitCancelled") : h.paymentStatus === "paid" ? t("c.paid") : t("c.unpaid")}
                    </StatusPill>
                  </button>
                </li>
              ))}
              {hits.length >= 50 && <li className="px-4 py-2 text-xs text-slate-500">{t("bk.hitsCapped")}</li>}
            </ul>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-sm font-medium text-slate-600">
          <span className="sr-only">{t("bk.dayToShow")}</span>
          <input
            type="date"
            aria-label={t("bk.dayToShow")}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={`min-h-10 ${STAFF_TAP} rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none`}
          />
        </label>
        <StaffDateWords value={date} />
        {!isToday && (
          <button type="button" onClick={() => setDate(today)} className={`min-h-10 ${STAFF_TAP} rounded-md border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:border-brand-500`}>
            {t("td.backToday")}
          </button>
        )}
        <NewBooking venues={venues} buttonRef={newBookingRef} onOpen={() => setWalkIn("list")} />
        <UpdatedNote at={updatedAt} />
        {bookings && !isToday && (
          <>
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-sm shadow-sm">
              <span className="text-slate-500">{t("bk.count")}</span>{" "}
              <span className="font-bold">{bookings.length}</span>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-sm shadow-sm">
              <span className="text-slate-500">{t("bk.expected")}</span>{" "}
              <span className="font-bold text-brand-700">{money(revenue)}</span>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-1.5 text-sm shadow-sm">
              <span className="text-emerald-700">{t("bk.collected")}</span>{" "}
              <span className="font-bold text-emerald-700">{money(collected)}</span>
            </div>
            <div
              className={`rounded-lg border px-4 py-1.5 text-sm shadow-sm ${
                outstanding > 0
                  ? "border-amber-200 bg-amber-50 text-amber-700"
                  : "border-slate-200 bg-white text-slate-500"
              }`}
            >
              <span>{t("bk.outstanding")}</span>{" "}
              <span className="font-bold">{money(outstanding)}</span>
            </div>
          </>
        )}
      </div>
      {walkIn === "list" && walkInSheet}

      {bookings && bookings.length > 0 && (
        <div id="day-filters" className="flex scroll-mt-4 flex-wrap items-center gap-3 text-sm focus:outline-none" data-testid="day-filters">
          <label className="inline-flex min-h-8 cursor-pointer items-center gap-2 pr-1 pointer-coarse:min-h-11">
            <input type="checkbox" className="h-5 w-5" checked={onlyUnpaid} onChange={(e) => setOnlyUnpaid(e.target.checked)} />
            {t("p8a.day.unpaid")}
          </label>
          <label className="inline-flex min-h-8 cursor-pointer items-center gap-2 pr-1 pointer-coarse:min-h-11">
            <input type="checkbox" className="h-5 w-5" checked={onlyNotIn} onChange={(e) => setOnlyNotIn(e.target.checked)} />
            {t("p8a.day.notIn")}
          </label>
          {dayVenues.length > 1 && (
            <select
              aria-label={t("p8a.day.filterVenue")}
              value={venueFilter}
              onChange={(e) => {
                // A venue is the dashboard's, for every screen; *All venues* is this list's alone.
                if (e.target.value === "") setVenuesParam("all");
                else setDashboardVenueId(Number(e.target.value));
                setCourtFilter("");
              }}
              className={`min-h-9 ${STAFF_TAP} rounded-md border border-slate-300 px-2 text-sm`}
            >
              <option value="">{t("p8a.day.allVenues")}</option>
              {dayVenues.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          )}
          {dayCourts.length > 1 && (
            <select aria-label={t("p8a.day.filterCourt")} value={courtShown} onChange={(e) => setCourtFilter(e.target.value)} className={`min-h-9 ${STAFF_TAP} rounded-md border border-slate-300 px-2 text-sm`}>
              <option value="">{t("p8a.day.allCourts")}</option>
              {dayCourts.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          )}
          {filtered && <span className="text-slate-500">{t("p8a.day.shown", { shown: shown.length, total: bookings.length })}</span>}
          <button type="button" onClick={() => window.print()} className={`ml-auto min-h-9 ${STAFF_TAP} rounded-md border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:border-brand-500`}>
            {t("p8a.day.print")}
          </button>
        </div>
      )}

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      {moving && (
        <FocusPanel key={`move-${moving.code}`} label={t("bk.moveWhich", { code: moving.code })} onClose={() => setMoving(null)} testId="move-panel">
        <div className="rounded-xl border border-brand-200 bg-brand-50/60 px-4 py-3">
          <p className="text-sm font-semibold">{t("bk.moveWhich", { code: moving.code })}</p>
          <p className="mt-0.5 text-xs text-slate-600">{t("bk.moveHelp")}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {moving.courts.map((c) => (
              <button
                key={c.id}
                onClick={() => moveTo(moving.code, c.id)}
                className="rounded-lg border border-brand-300 bg-white px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100"
              >
                {c.name}
              </button>
            ))}
            <button
              onClick={() => setMoving(null)}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-700"
            >
              {t("c.cancel")}
            </button>
          </div>
        </div>
        </FocusPanel>
      )}

      {laneFor && (
        <FocusPanel key={`lane-${laneFor.code}`} label={t("bowl.laneWhich", { code: laneFor.code })} onClose={() => setLaneFor(null)}>
        <div className="rounded-xl border border-brand-200 bg-brand-50/60 px-4 py-3">
          <p className="text-sm font-semibold">{t("bowl.laneWhich", { code: laneFor.code })}</p>
          <p className="mt-0.5 text-xs text-slate-600">{t("bowl.laneHelp")}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              onClick={() => checkInOnLane(laneFor.code, laneFor.own.id, laneFor.via, laneFor.cents)}
              className="rounded-lg border border-brand-500 bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
            >
              {t("bowl.keepLane", { lane: laneFor.own.name })}
            </button>
            {laneFor.courts.map((c) => (
              <button
                key={c.id}
                onClick={() => checkInOnLane(laneFor.code, c.id, laneFor.via, laneFor.cents)}
                className="rounded-lg border border-brand-300 bg-white px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100"
              >
                {c.name}
              </button>
            ))}
            <button onClick={() => setLaneFor(null)} className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-700">
              {t("c.cancel")}
            </button>
          </div>
        </div>
        </FocusPanel>
      )}

      {cancelling && (
        <FocusPanel key={`cancel-${cancelling.preview.code}`} label={t("fp.cancel", { code: cancelling.preview.code })} onClose={() => setCancelling(null)} testId="cancel-focus">
          <CancelPanel preview={cancelling.preview} venueId={cancelling.venueId} onChoose={(o) => void confirmCancel(o)} onClose={() => setCancelling(null)} />
        </FocusPanel>
      )}

      {seriesMove && (
        <FocusPanel key={`series-move-${seriesMove}`} label={t("fp.seriesMove", { series: seriesMove })} onClose={() => setSeriesMove(null)}>
        <SeriesMovePanel
          key={seriesMove}
          seriesCode={seriesMove}
          onDone={(done) => {
            setNotice(done);
            setSeriesMove(null);
            load();
            window.dispatchEvent(new Event("attention:refresh"));
          }}
          onClose={() => setSeriesMove(null)}
        />
        </FocusPanel>
      )}

      {seriesCx && (
        <FocusPanel key={`series-cancel-${seriesCx.seriesCode}`} label={t("p8a.sx.title", { series: seriesCx.seriesCode })} onClose={() => setSeriesCx(null)}>
          <SeriesCancelPanel
            state={seriesCx}
            onChange={setSeriesCx}
            onConfirm={() => void confirmSeriesCancel()}
            onClose={() => setSeriesCx(null)}
          />
        </FocusPanel>
      )}

      {correcting && (
        <FocusPanel key={`correct-${correcting.b.code}`} label={t("p8a.fix.title", { code: correcting.b.code })} onClose={() => setCorrecting(null)}>
        <div className="rounded-xl border border-brand-200 bg-brand-50/60 px-4 py-3 text-sm" data-testid="correct-details">
          <p className="font-semibold">{t("p8a.fix.title", { code: correcting.b.code })}</p>
          <p className="mt-0.5 text-xs text-slate-600">{t("p8a.fix.help")}</p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            {(
              [
                ["name", t("p8a.fix.name"), "text"],
                ["phone", t("p8a.fix.phone"), "tel"],
                ["email", t("p8a.fix.email"), "email"],
              ] as const
            ).map(([key, label, type]) => (
              <label key={key} className="text-xs font-medium text-slate-600">
                {label}
                <input
                  type={type}
                  inputMode={type === "tel" ? "tel" : undefined}
                  autoComplete="off"
                  value={correcting[key]}
                  onChange={(e) => setCorrecting({ ...correcting, [key]: e.target.value })}
                  className="mt-1 block w-56 rounded-md border border-slate-300 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none"
                />
              </label>
            ))}
          </div>
          {(correcting.b.seriesCode || correcting.b.groupCode) && (
            <div className="mt-2 flex flex-wrap gap-3 text-xs">
              {(
                [
                  ["booking", t("p8a.fix.scope.booking")],
                  ...(correcting.b.seriesCode ? [["series", t("p8a.fix.scope.series")] as const] : []),
                  ...(correcting.b.groupCode ? [["group", t("p8a.fix.scope.group")] as const] : []),
                ] as const
              ).map(([scope, label]) => (
                <label key={scope} className="inline-flex items-center gap-1">
                  <input type="radio" name="correct-scope" checked={correcting.scope === scope} onChange={() => setCorrecting({ ...correcting, scope })} />
                  {label}
                </label>
              ))}
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => void submitCorrection()} className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700">
              {t("p8a.fix.save")}
            </button>
            <button type="button" onClick={() => setCorrecting(null)} className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-700">
              {t("c.cancel")}
            </button>
          </div>
        </div>
        </FocusPanel>
      )}

      <div id="owed-refunds" className="scroll-mt-4">
      <OwedRefunds
        owed={owed}
        fees={feesOwed}
        onDone={(done) => {
          setError(null);
          setNotice(done);
          load();
        }}
        onError={setError}
      />
      </div>
      <HistoricalRefunds
        onDone={(done) => {
          setError(null);
          setNotice(done);
          load();
        }}
        onError={setError}
      />
      {/* Weekly bookings whose last week is this week or next: renewed at the counter in one step (lib/series-renewal.ts). */}
      <SeriesEndingPanel onDone={() => load()} />

      {payouts.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3 text-sm" data-testid="payouts">
          <p className="font-semibold text-amber-900">{t("p8a.day.payouts", { date })}</p>
          <ul className="mt-1 space-y-0.5 text-xs text-amber-900">
            {payouts.map((p) => (
              <li key={p.id}>
                {t("p8a.day.payoutLine", {
                  time: clock.time(p.paidOutAt, p.venueId),
                  amount: money(p.amount),
                  via: p.via ? t(`c.via.${p.via}`) : t("p8a.day.viaUnrecorded"),
                  // A booking's payout, or (ADR 0068) an entry fee, a pass or a membership handed back from the owed list; a list from before `kind` was sent is bookings'.
                  code: `${p.kind === undefined || p.kind === "booking" ? p.bookingCode : `${t(`m68.payout.${p.kind}`)}: ${p.what}`}${p.creditNote ? ` (${p.creditNote})` : ""}`,
                  by: p.adminName,
                })}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs font-semibold text-amber-900">{t("p8a.day.payoutTotal", { amount: money(payouts.reduce((sum, p) => sum + p.amount, 0)) })}</p>
        </div>
      )}

      {changing && (
        <FocusPanel key={`change-${changing.code}`} label={t("fp.change", { code: changing.code })} onClose={() => setChanging(null)} testId="change-focus">
      {changing.coachId && (
        <LessonCoach
          venueId={changing.venueId}
          sport={changing.sport}
          coachId={changing.coachId}
          coachName={changing.coachName ?? ""}
          value={changeCoach ?? changing.coachId}
          onChange={(id) => {
            setChangeCoach(id);
            setCoachMoney(null);
          }}
          code={changing.code}
          paid={changing.paymentStatus === "paid"}
          money={coachMoney}
          onMoney={setCoachMoney}
        />
      )}
      {!moneyAsked && (
        <ChangeTime
          key={changing.code}
          booking={changing}
          staff
          lastDate={addDays(todayISO(), MAX_VENUE_AHEAD_DAYS)}
          optionsUrl={changeOptionsUrl}
          preview={(o, day) =>
            fetch("/api/admin/bookings/reschedule", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ code: changing.code, date: day, start: o.startMin, courtId: o.courtId, ...coachBody, preview: true }),
            })
          }
          submit={(o, day, reason, extra) =>
            fetch("/api/admin/bookings/reschedule", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ code: changing.code, date: day, start: o.startMin, courtId: o.courtId, ...coachBody, ...(reason ? { reason } : {}), ...(extra?.difference ? { difference: extra.difference } : {}) }),
            })
          }
          onDone={(booking, _message, data) => {
            setChanging(null);
            const when = { code: booking.code, date: booking.date, time: `${formatHour(booking.startHour, t.locale)}–${formatHour(booking.endHour, t.locale)}` };
            const back = data?.money?.settles === "refund" ? data.money.refund : undefined;
            setNotice(
              back
                ? t(back.how === "online" ? "p67.bk.changedRefundOnline" : back.how === "credit" ? "p67.bk.changedRefundCredit" : "p67.bk.changedRefundCounter", { ...when, amount: money(back.amount) })
                : booking.paymentStatus === "paid"
                  ? t("bk.changedPaid", when)
                  : t("bk.changedToPay", { ...when, amount: money(booking.totalPrice) })
            );
            load();
            window.dispatchEvent(new Event("attention:refresh"));
          }}
          onClose={() => setChanging(null)}
        />
      )}
      {mayCounterFee && !changing.test && <details className="mt-3"><summary className="cursor-pointer text-sm font-medium text-brand-700">{t("cxl.rescheduleFeePanel")}</summary>
        <CounterRescheduleFee key={changing.code} booking={changing} onDone={(notice) => { setChanging(null); setNotice(notice); void load(); window.dispatchEvent(new Event("attention:refresh")); }} />
      </details>}
        </FocusPanel>
      )}

      <div id="kit-still-out" className="scroll-mt-4 focus:outline-none empty:hidden">
        <KitStillOut hires={venueFilter === "" ? kitOut : kitOut.filter((h) => String(h.venueId) === venueFilter)} now={readAt} onTakeBack={openReturn} />
      </div>

      {kit && kit.mode === "take" && (
        <FocusPanel key={`kit-take-${kit.code}`} label={t("bk.handOverTitle", { kit: kit.courtName, code: kit.code })} onClose={() => setKit(null)} testId="kit-take-focus">
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3">
          <p className="text-sm font-semibold">{t("bk.handOverTitle", { kit: kit.courtName, code: kit.code })}</p>
          <p className="mt-0.5 text-xs text-slate-600">{t("bk.handOverHelp")}</p>
          {(kit.items ?? 1) > 1 && (
            <p className="mt-0.5 text-xs text-slate-700" data-testid="deposit-per-item">
              {t("hd.bk.perItem", { each: money(kit.each ?? 0), n: kit.items ?? 1, total: money(kit.deposit) })}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="text-xs font-medium text-slate-600">{t("bk.depositHeld")}</label>
            <select aria-label={t("fx4.bk.depositHeldVia")} value={heldVia} onChange={(e) => setHeldVia(e.target.value as typeof heldVia)} className="rounded-md border border-slate-300 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none">
              <option value="">{t("fx4.bk.chooseMethod")}</option>
              <option value="cash">{t("c.via.cash")}</option>
              <option value="qr">QR</option>
              <option value="transfer">{t("bk.heldVia.transfer")}</option>
              <option value="card">{t("bk.heldVia.card")}</option>
            </select>
            <input aria-label={t("bk.depositHeld")}
              type="number"
            step={0.01}
              min={0}
              max={MAX_DEPOSIT * (kit.items ?? 1)}
              value={deposit}
              onChange={(e) => setDeposit(e.target.value)}
              className="w-24 rounded-md border border-slate-300 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none"
            />
            <button
              onClick={submitKit}
              className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              {t("bk.handOver")}
            </button>
            <button
              onClick={() => setKit(null)}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-700"
            >
              {t("c.cancel")}
            </button>
          </div>
        </div>
        </FocusPanel>
      )}

      {kit && kit.mode === "return" && (
        <FocusPanel key={`kit-return-${kit.code}`} label={t("bk.takeBackTitle", { kit: kit.courtName, code: kit.code })} onClose={() => setKit(null)} testId="kit-return-focus">
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3">
          <p className="text-sm font-semibold">{t("bk.takeBackTitle", { kit: kit.courtName, code: kit.code })}</p>
          <p className="mt-0.5 text-xs text-slate-600">{t("bk.takeBackHelp", { amount: money(kit.deposit) })}</p>
          {kit.legacy && kit.deposit > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-700" data-testid="deposit-method">
              {kit.stated ? (
                <span>{t("m68.hire.statedBy", { method: kit.stated.via === "qr" ? "QR" : t(`c.via.${kit.stated.via}` as "c.via.cash"), by: kit.stated.by ?? "", when: clock.time(kit.stated.at, null) })}</span>
              ) : (
                <>
                  <span>{t("m68.hire.legacy")}</span>
                  <select aria-label={t("fx4.bk.depositHeldVia")} value={heldVia} onChange={(e) => setHeldVia(e.target.value as typeof heldVia)} className="rounded-md border border-slate-300 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none">
                    <option value="">{t("fx4.bk.chooseMethod")}</option>
                    <option value="cash">{t("c.via.cash")}</option>
                    <option value="qr">QR</option>
                    <option value="transfer">{t("bk.heldVia.transfer")}</option>
                    <option value="card">{t("bk.heldVia.card")}</option>
                  </select>
                  <button type="button" onClick={() => void stateMethod()} className="rounded-md border border-amber-400 bg-white px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100">
                    {t("m68.hire.save")}
                  </button>
                </>
              )}
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-600">{t("bk.condition")}</label>
              <select aria-label={t("bk.condition")}
                value={condition}
                onChange={(e) => setCondition(e.target.value as HireCondition)}
                className="mt-1 rounded-md border border-slate-300 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none"
              >
                {HIRE_CONDITIONS.map((value) => (
                  <option key={value} value={value}>
                    {conditionLabels(t)[value]}
                  </option>
                ))}
              </select>
            </div>
            <div className="w-full space-y-1">
              <div className="text-xs font-medium text-slate-600">{t("bk.keptBackWhy")}</div>
              {deductions.map((d, i) => {
                const how = treatments.find((tr) => tr.reason === d.reason);
                return (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={t("c.reason")}
                      value={d.reason}
                      onChange={(e) => setDeductions(deductions.map((x, j) => (j === i ? { ...x, reason: e.target.value as DeductionReason } : x)))}
                      className="rounded-md border border-slate-300 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none"
                    >
                      {treatments.map((tr) => (
                        <option key={tr.reason} value={tr.reason} disabled={tr.reason !== d.reason && deductions.some((x) => x.reason === tr.reason)}>
                          {t(`srv.deduction.${tr.reason}`)}
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label={t("bk.amountCur")}
                      type="number"
                      step={0.01}
                      min={0}
                      max={kit.deposit}
                      value={d.amount}
                      onChange={(e) => setDeductions(deductions.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                      className="w-24 rounded-md border border-slate-300 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none"
                    />
                    {how && (
                      <span className="text-xs text-slate-500">
                        {t("bk.taxBasis", {
                          tax: how.taxed ? t("bk.taxed") : t("bk.noTax"),
                          basis:
                            how.basis === "reviewed"
                              ? t("bk.basis.reviewed")
                              : how.basis === "provisional"
                                ? t("bk.basis.provisional")
                                : t("bk.basis.venue"),
                        })}
                      </span>
                    )}
                    <button onClick={() => setDeductions(deductions.filter((_, j) => j !== i))} className="text-xs text-slate-500 underline">
                      {t("c.remove")}
                    </button>
                  </div>
                );
              })}
              {deductions.length < treatments.length && (
                <button
                  onClick={() => {
                    const free = treatments.find((tr) => !deductions.some((d) => d.reason === tr.reason));
                    if (free) setDeductions([...deductions, { reason: free.reason, amount: "" }]);
                  }}
                  className="text-xs font-semibold text-brand-700 underline"
                >
                  {deductions.length === 0 ? t("bk.keepSomeBack") : t("bk.anotherReason")}
                </button>
              )}
              {withheld > 0 && (
                <div className="flex items-center gap-2 text-xs text-slate-600">
                  {t("bk.keptHandedBack", { kept: money(withheld), back: money(Math.max(kit.deposit - withheld, 0)) })}
                  {kit.via !== null ? (
                    <span className="font-medium">{t("fx4.bk.depositWas", { method: kit.via === "qr" ? "QR" : t(`c.via.${kit.via}` as "c.via.cash") })}</span>
                  ) : (
                  <select aria-label={t("q8b.l.method")}
                    value={heldVia}
                    onChange={(e) => setHeldVia(e.target.value as typeof heldVia)}
                    className="rounded-md border border-slate-300 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none"
                  >
                    <option value="">{t("fx4.bk.chooseMethod")}</option>
                    <option value="cash">{t("c.via.cash")}</option>
                    <option value="qr">QR</option>
                    <option value="transfer">{t("bk.heldVia.transfer")}</option>
                    <option value="card">{t("bk.heldVia.card")}</option>
                  </select>
                  )}
                </div>
              )}
            </div>
            <div className="min-w-[16rem] flex-1">
              <label className="block text-xs font-medium text-slate-600">
                {condition === "ok" && withheld === 0 ? t("bk.whatHappenedOptional") : t("bk.whatHappened")}
              </label>
              <input
                value={note}
                maxLength={MAX_HIRE_NOTE}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t("bk.whatHappenedPlaceholder")} aria-label={t("bk.whatHappenedPlaceholder")}
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none"
              />
            </div>
            <button
              onClick={submitKit}
              className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              {t("bk.takeBack")}
            </button>
            <button
              onClick={() => setKit(null)}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-700"
            >
              {t("c.cancel")}
            </button>
          </div>
        </div>
        </FocusPanel>
      )}

      {error && (
        <div role="alert" className="flex items-start justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" data-testid="day-error">
          <span>{error}</span>
          {/* Read again by itself, the list keeps it: gone when staff act again, or dismiss it here. */}
          <button type="button" onClick={() => setFailure(null)} aria-label={t("c.cancel")} className={`px-1 text-xs text-red-500 hover:text-red-700 ${STAFF_TAP}`}>
            ✕
          </button>
        </div>
      )}

      {busy && !bookings ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">
          {t("c.loading")}
        </div>
      ) : bookings && bookings.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">
          {t("bk.noBookings", { date: longDate(date, t.locale) })}
        </div>
      ) : bookings && shown.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">{t("p8a.day.noneMatch")}</div>
      ) : bookings ? (
        <div id="day-sheet">
          <h2 className="mb-2 hidden text-lg font-bold print:block">{t("p8a.day.sheet", { date })}</h2>
          {/* A counter runs on a phone as often as a screen. Below `lg` the
              same bookings are a list of cards, because a twelve-column table
              on a 390px screen means scrolling sideways to find the button you
              press the most. */}
          <ul className="space-y-3 min-[1100px]:hidden print:hidden">
            {shown.map((b) => (
              <li
                key={b.id}
                data-found={b.code === found ? "true" : undefined}
                className={`rounded-xl border bg-white p-4 shadow-sm ${b.code === found ? "border-brand-500 ring-2 ring-brand-200" : "border-slate-200"}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="font-mono font-semibold text-brand-700">{b.code}</span>
                    <SeriesChip b={b} act={act} />
                    <div className="mt-0.5 text-sm font-medium">
                      <ActivityGlyph sport={b.sport} /> {b.courtName}
                      <ProvisionalLane b={b} />
                    </div>
                    <div className="text-sm text-slate-500">
                      {formatHour(b.startHour, t.locale)} – {formatHour(b.endHour, t.locale)}
                      {showVenue ? ` · ${b.venueName}` : ""}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-semibold">{money(b.totalPrice)}</div>
                    {b.status !== "confirmed" && (
                      <span className="text-xs font-semibold text-slate-500">{b.releasedUnpaid ? t("bk.releasedUnpaid") : statusLabels(t)[b.status]}</span>
                    )}
                  </div>
                </div>

                <div className="mt-2 text-sm">
                  {b.participantName ? t("apr.child.bookedFor", { name: b.participantName, adult: b.name }) : b.name}
                  <NoShowBadge b={b} />
                  <StrikesBadge b={b} act={act} />
                  <a href={`tel:${b.phone}`} className="ml-2 text-slate-500 underline">
                    {b.phone}
                  </a>
                  <CheckedPhone b={b} />
                  <Extras b={b} act={act} />
                  <StaffNote b={b} act={act} />
                  <WaiverChip b={b} act={act} />
                  <OverrideNote b={b} />
                  <TestChip b={b} />
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <PaymentChip b={b} act={act} />
                  <AccountChip b={b} act={act} />
                  <AdjustPrice b={b} onDone={() => void load()} />
                  <AttendanceChip b={b} act={act} />
                  <KitChip b={b} act={act} />
                </div>
                <PeopleChips b={b} act={act} />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <RowActions b={b} act={act} />
                </div>
                <RowPanel b={b} act={act} />
              </li>
            ))}
          </ul>

          <ScrollRegion label={t("p8a.day.sheet", { date })} className="hidden rounded-xl border border-slate-200 bg-white shadow-sm min-[1100px]:block print:block print:overflow-visible print:shadow-none">
            <table className="w-full min-w-[860px] text-sm print:min-w-0">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  {columns(t, showVenue).map((label, i, all) => (
                    <th key={i} className={`px-3 py-2 font-semibold${i === all.length - 1 ? " print:hidden" : ""}`}>
                      {i === all.length - 1 ? <span className="sr-only">{label}</span> : label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((b) => (
                  <Fragment key={b.id}>
                  <tr data-found={b.code === found ? "true" : undefined} className={`border-b border-slate-100 last:border-0 ${b.code === found ? "bg-brand-50" : ""}`}>
                    <td className="px-3 py-2 font-mono font-medium text-brand-700">
                      {b.code}
                      <SeriesChip b={b} act={act} />
                    </td>
                    {showVenue && <td className="px-3 py-2">{b.venueName}</td>}
                    <td className="px-3 py-2">
                      <ActivityGlyph sport={b.sport} /> {b.courtName}
                      <ProvisionalLane b={b} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {formatHour(b.startHour, t.locale)} – {formatHour(b.endHour, t.locale)}
                    </td>
                    <td className="px-3 py-2">
                      {b.participantName ? t("apr.child.bookedFor", { name: b.participantName, adult: b.name }) : b.name}
                      <NoShowBadge b={b} />
                  <StrikesBadge b={b} act={act} />
                      <Extras b={b} act={act} />
                      <StaffNote b={b} act={act} />
                      <WaiverChip b={b} act={act} />
                      <OverrideNote b={b} />
                      <TestChip b={b} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {b.phone}
                      <CheckedPhone b={b} />
                    </td>
                    <td className="px-3 py-2 font-medium">{money(b.totalPrice)}</td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          b.status === "confirmed"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {b.releasedUnpaid ? t("bk.releasedUnpaid") : statusLabels(t)[b.status]}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <PaymentChip b={b} act={act} />
                      <AccountChip b={b} act={act} />
                      <AdjustPrice b={b} onDone={() => void load()} />
                    </td>
                    <td className="px-3 py-2">
                      <AttendanceChip b={b} act={act} />
                      <PeopleChips b={b} act={act} />
                    </td>
                    <td className="px-3 py-2">
                      <KitChip b={b} act={act} />
                    </td>
                    <td className="px-3 py-2 text-right print:hidden">
                      <RowMenu b={b} act={act} />
                    </td>
                  </tr>
                  {hasRowPanel(b, act) && (
                    <tr className="border-b border-slate-100 print:hidden" data-row-panel={b.code}>
                      <td colSpan={columns(t, showVenue).length} className="px-3 pb-3">
                        <RowPanel b={b} act={act} />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </div>
      ) : null}
      {confirmDialog}
      {askDialog}
    </div>
  );
}

/**
 * The controls on one booking, written once.
 *
 * A booking appears twice — as a table row on a wide screen and as a card on a
 * narrow one — and the two must never drift. Only the layout differs; every
 * button below is the same button.
 */
interface Act {
  paying: string | null;
  setPaying: (key: string | null) => void;
  /** An unpaid booking whose *check in* was pressed: in and paid, or in and paid later. */
  checkingIn: string | null;
  setCheckingIn: (code: string | null) => void;
  checkInFor: (b: AdminBookingRow, via?: CounterMethod) => void;
  /** A payment (`pay:CODE`), check-in (`in:CODE`) or no-show (`noshow:CODE`) sent and not yet answered: its control is busy. */
  pending: string | null;
  admitting: Admitting | null;
  setAdmitNote: (code: string, note: string) => void;
  decideAdmission: (code: string, admit: boolean) => void;
  noteEdit: { code: string; text: string } | null;
  setNoteText: (code: string, text: string) => void;
  saveNote: (b: AdminBookingRow) => void;
  closeNote: () => void;
  extending: Extending | null;
  openExtend: (b: AdminBookingRow) => void;
  quoteExtension: (b: AdminBookingRow, minutes: number) => void;
  extend: (b: AdminBookingRow, minutes: number, via?: CounterMethod) => void;
  closeExtend: () => void;
  /** Extras added after booking taken, added or taken off at the counter (components/admin/DeskExtras.tsx): said, and the list again. */
  extrasDone: (notice?: string) => void;
  /** A refusal on a booking shown, said beside it. */
  failure: { code: string; message: string } | null;
  /** When the day was last read: kit still out past its booking's end by then is *Overdue*. */
  readAt: number;
  dismissFailure: () => void;
  togglePaid: (code: string, paid: boolean, via?: CounterMethod, expectedCounterCents?: number) => void;
  toggleCheckIn: (code: string, out: boolean) => void;
  /** Checked out, once staff say yes: it cannot be taken back. */
  checkOut: (b: AdminBookingRow) => void;
  toggleNoShow: (code: string, noShow: boolean) => void;
  markPerson: (code: string, placeId: number, mark: "arrived" | "no_show" | "clear") => void;
  openKit: (b: AdminBookingRow, mode: "take" | "return") => void;
  openMove: (code: string) => void;
  openChange: (b: AdminBookingRow) => void;
  cancelBooking: (code: string) => void;
  openSeriesCancel: (seriesCode: string) => void;
  openSeriesMove: (seriesCode: string) => void;
  openCorrect: (b: AdminBookingRow) => void;
  paySeries: (seriesCode: string, via?: CounterMethod) => void;
  blockNumber: (b: AdminBookingRow) => void;
  forgiveStrikes: (b: AdminBookingRow) => void;
  checkConcession: (b: AdminBookingRow, outcome: "seen" | "refused", remember?: string, via?: CounterMethod) => void;
  charge: (b: AdminBookingRow, accountId: number | null) => void;
  writeNote: (b: AdminBookingRow) => void;
  showNoteHistory: (b: AdminBookingRow) => void;
  paperWaiver: (b: AdminBookingRow) => void;
  withdrawPerson: (b: AdminBookingRow, placeId: number | null, name: string | null) => void;
  checkPlaceConcession: (b: AdminBookingRow, placeBenefitId: number, outcome: "seen" | "refused", remember?: string) => void;
  payWithPasses: (code: string, passCodes: string[]) => Promise<string | null>;
  collectCoachDifference: (b: AdminBookingRow, changeId: number, via: CounterMethod, closePage?: boolean) => void;
  openLane: (b: AdminBookingRow, via?: CounterMethod) => void;
  addGame: (code: string) => void;
}

/** Is there something to say or ask beside this booking (`RowPanel`)? */
function hasRowPanel(b: AdminBookingRow, act: Act): boolean {
  return act.failure?.code === b.code || act.admitting?.code === b.code || act.noteEdit?.code === b.code || act.extending?.code === b.code;
}

/**
 * What a booking's own controls asked or met, beside it on its card and under
 * its row: a refusal, a member to admit or not (with the reason), the venue's
 * note being written, more time to add. In the row rather than a dialog, so
 * the rest of the day stays in view and nothing is typed into a browser prompt.
 */
function RowPanel({ b, act }: { b: AdminBookingRow; act: Act }) {
  const t = useStaffT();
  if (!hasRowPanel(b, act)) return null;
  const field = "mt-1 w-full rounded-md border border-slate-300 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none";
  const admitting = act.admitting?.code === b.code ? act.admitting : null;
  const note = act.noteEdit?.code === b.code ? act.noteEdit : null;
  const ext = act.extending?.code === b.code ? act.extending : null;
  return (
    <div className="mt-2 space-y-2 text-left text-sm" data-testid={`row-panel-${b.code}`}>
      {act.failure?.code === b.code && (
        <div role="alert" className="flex items-start justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">
          <span>
            <span className="font-mono font-semibold">{b.code}</span> · {act.failure.message}
          </span>
          <button type="button" onClick={act.dismissFailure} aria-label={t("c.cancel")} className="px-1 text-xs text-red-500 hover:text-red-700">
            ✕
          </button>
        </div>
      )}
      {admitting && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
          <p className="font-semibold">
            <span className="font-mono">{b.code}</span> · {t("mv6.bk.warnTitle")}
          </p>
          <ul className="mt-1 list-disc pl-5">
            {admitting.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="mt-1">{t("mv6.bk.admitConfirm")}</p>
          <label className="mt-1 block text-xs font-medium">
            {t("mv6.bk.admitNote")}
            <input value={admitting.note} onChange={(e) => act.setAdmitNote(b.code, e.target.value)} maxLength={300} className={field} />
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => act.decideAdmission(b.code, true)} className="rounded-md bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-700">
              {t("fd.admit.yes")}
            </button>
            <button type="button" onClick={() => act.decideAdmission(b.code, false)} className="rounded-md px-3 py-1 text-xs font-medium text-slate-600 hover:text-slate-800">
              {t("fd.admit.no")}
            </button>
          </div>
        </div>
      )}
      {note && (
        <form
          className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2"
          onSubmit={(e) => {
            e.preventDefault();
            act.saveNote(b);
          }}
        >
          <label className="block text-xs font-medium text-slate-700">
            {t("bk.notePrompt", { name: b.name, phone: b.phone })}
            <textarea value={note.text} onChange={(e) => act.setNoteText(b.code, e.target.value)} rows={2} maxLength={500} className={field} />
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="submit" className="rounded-md bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-700">
              {t("fd.note.save")}
            </button>
            <button type="button" onClick={act.closeNote} className="rounded-md px-3 py-1 text-xs font-medium text-slate-600 hover:text-slate-800">
              {t("c.cancel")}
            </button>
          </div>
        </form>
      )}
      {ext && (
        <div className="rounded-lg border border-brand-200 bg-brand-50/60 px-3 py-2" data-testid="extend-panel">
          <p className="text-xs text-slate-600">{t("fd.ext.title")}</p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {[30, 60].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => act.quoteExtension(b, n)}
                aria-pressed={ext.minutes === n}
                className={`${CHIP} ${ext.minutes === n ? "bg-brand-600 text-white" : "bg-white text-brand-700 ring-1 ring-brand-300 hover:bg-brand-100"}`}
              >
                {t("fd.ext.add", { n })}
              </button>
            ))}
            <button type="button" onClick={act.closeExtend} aria-label={t("c.cancel")} className="px-1 text-xs text-slate-500 hover:text-slate-700">
              ✕
            </button>
          </div>
          {ext.minutes !== null && ext.quote?.breakdown && <ExtendMoney breakdown={ext.quote.breakdown} />}
          {ext.minutes !== null && ext.quote?.paid && (
            <div className="mt-2 space-y-1">
              <p className="text-xs text-slate-600">{t("fd.xp.paid")}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium">{t("fd.ext.quote", { time: formatMinute(ext.quote.until, t.locale), amount: money(ext.quote.priceChange) })}</span>
                {ext.quote.priceChange > 0 ? (
                  // No method chosen for them: the time is added only once staff say how the difference was paid.
                  <MethodPicker label={t("fd.xp.takeAs")} onPick={(via) => act.extend(b, ext.minutes!, via)} onCancel={act.closeExtend} />
                ) : (
                  <button type="button" onClick={() => act.extend(b, ext.minutes!)} className={`${CHIP} bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100`}>
                    {t("fd.xp.free")}
                  </button>
                )}
              </div>
            </div>
          )}
          {ext.minutes !== null && ext.quote && !ext.quote.paid && ext.quote.breakdown?.arrangement === "account" && (
            // On an account: it goes on the account's next invoice, with the booking; nothing is taken at the counter.
            <div className="mt-2 space-y-1">
              <p className="text-xs text-slate-600">{t("fd.ext.account", { name: ext.quote.breakdown.account ?? "" })}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium">{t("fd.ext.quote", { time: formatMinute(ext.quote.until, t.locale), amount: money(ext.quote.priceChange) })}</span>
                <button type="button" onClick={() => act.extend(b, ext.minutes!)} className={`${CHIP} bg-amber-100 text-amber-800 hover:bg-amber-200`}>
                  {t("fd.ext.toAccount", { name: ext.quote.breakdown.account ?? "" })}
                </button>
              </div>
            </div>
          )}
          {ext.minutes !== null && ext.quote && !ext.quote.paid && ext.quote.breakdown?.arrangement !== "account" && (
            <div className="mt-2 space-y-1">
              {ext.quote.breakdown?.arrangement === "partPaid" && <p className="text-xs text-slate-600">{t("fd.ext.partPaid")}</p>}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium">{t("fd.ext.quote", { time: formatMinute(ext.quote.until, t.locale), amount: money(ext.quote.priceChange) })}</span>
                <button
                  type="button"
                  onClick={() => act.extend(b, ext.minutes!)}
                  className={`${CHIP} bg-amber-100 text-amber-800 hover:bg-amber-200`}
                >
                  {t("fd.ext.owed")}
                </button>
                {!b.recruitmentCheckout && (
                  <MethodPicker
                    label={ext.quote.breakdown?.arrangement === "partPaid" ? t("fd.ext.restAs", { amount: money(ext.quote.breakdown.outstanding) }) : t("fd.ext.paidAs")}
                    onPick={(via) => act.extend(b, ext.minutes!, via)}
                    onCancel={act.closeExtend}
                  />
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const CHIP = `inline-flex min-h-8 ${STAFF_TAP} items-center rounded-full px-2.5 text-xs font-semibold transition disabled:cursor-wait disabled:opacity-70`;

/**
 * What adding the time does to the money, before staff confirm it (lib/store.ts `ExtendBreakdown`): the total before,
 * what is paid and how, the time added and its lights, the new total, and what is still to pay, to take now, or where it goes.
 */
function ExtendMoney({ breakdown: d }: { breakdown: ExtendBreakdown }) {
  const t = useStaffT();
  const how =
    d.arrangement === "paid"
      ? d.paidVia
        ? t(`c.via.${d.paidVia}`)
        : ""
      : d.arrangement === "account"
        ? t("fd.ext.how.account", { name: d.account ?? "" })
        : d.paid <= 0.005
          ? t("fd.ext.how.nothing")
          : d.deposit >= d.paid - 0.005
            ? t("fd.ext.how.deposit")
            : d.deposit > 0.005
              ? t("fd.ext.how.both")
              : t("fd.ext.how.shares");
  const rows: [string, string][] = [
    [t("fd.ext.bd.original"), money(d.originalTotal)],
    [t("fd.ext.bd.paid"), how ? `${money(d.paid)} · ${how}` : money(d.paid)],
    [t("fd.ext.bd.added"), d.lights > 0 ? `${money(d.added)} · ${t("fd.ext.bd.lights", { amount: money(d.lights) })}` : money(d.added)],
    [t("fd.ext.bd.revised"), money(d.revisedTotal)],
    [d.arrangement === "paid" ? t("fd.ext.bd.takeNow") : d.arrangement === "account" ? t("fd.ext.bd.onInvoice") : t("fd.ext.bd.outstanding"), money(d.outstanding)],
  ];
  return (
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs" data-testid="extend-breakdown">
      {rows.map(([label, value]) => (
        <Fragment key={label}>
          <dt className="text-slate-500">{label}</dt>
          <dd className="font-medium text-slate-800">{value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

function SeriesChip({ b, act }: { b: AdminBookingRow; act: Act }) {
  const t = useStaffT();
  if (!b.seriesCode) return null;
  return (
    <button
      onClick={() => act.paySeries(b.seriesCode!)}
      title={t("bk.seriesPayAll", { series: b.seriesCode })}
      className="ml-1 inline-flex min-h-6 min-w-6 items-center justify-center rounded-full bg-violet-50 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-[10px] font-semibold text-violet-700 hover:bg-violet-100"
    >
      🔁
    </button>
  );
}

/** Booked from an account that proved, with a code sent to it, that this number is theirs. */
function CheckedPhone({ b }: { b: AdminBookingRow }) {
  const t = useStaffT();
  if (!b.phoneChecked) return null;
  return (
    <span title={t("bk.phoneChecked")} className="ml-1 text-xs font-semibold text-emerald-700">
      ✓
    </span>
  );
}

/** The venue's note on this customer, or a way to write one. */
function StaffNote({ b, act }: { b: AdminBookingRow; act: Act }) {
  const t = useStaffT();
  if (!b.staffNote)
    return (
      <button type="button" onClick={() => act.writeNote(b)} className="ml-1 inline-flex min-h-6 min-w-6 items-center justify-center rounded text-xs text-slate-600 hover:text-brand-700 pointer-coarse:min-h-11 pointer-coarse:min-w-11" title={t("bk.writeNote")} aria-label={t("bk.writeNote")}>
        📝
      </button>
    );
  return (
    <>
      <button
        type="button"
        onClick={() => act.writeNote(b)}
        title={t("bk.changeNote")}
        className="mt-1 block max-w-xs rounded bg-amber-50 px-2 py-0.5 text-left text-xs text-amber-900 ring-1 ring-amber-200 pointer-coarse:min-h-11"
      >
        📝 {b.staffNote}
      </button>
      <button type="button" onClick={() => act.showNoteHistory(b)} className="inline-flex min-h-6 min-w-6 items-center justify-center rounded text-xs text-slate-600 hover:text-brand-700 pointer-coarse:min-h-11 pointer-coarse:min-w-11" title={t("sec.note.historyButton")} aria-label={t("sec.note.historyButton")}>
        🕘
      </button>
    </>
  );
}

/** A test booking, made before the venue went live: out of its figures (lib/test-bookings.ts). */
function TestChip({ b }: { b: AdminBookingRow }) {
  const t = useStaffT();
  if (!b.test) return null;
  return (
    <span title={t("r9c.test.chipTitle")} className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-xs font-semibold text-slate-700">
      {t("r9c.test.chip")}
    </span>
  );
}

/** A manager's override of the venue's policies that let this booking through: which, by whom, and why (lib/policy-overrides.ts); and of an advisory window (lib/window-overrides.ts). */
function OverrideNote({ b }: { b: AdminBookingRow }) {
  const t = useStaffT();
  const windows = b.windowOverrides?.map((o) => (
    <div key={`w${o.createdAt}${o.adminName}`}>{t("safe1.bk.windowOverride", { window: o.window, name: o.adminName, reason: o.reason })}</div>
  ));
  if (!b.policyOverrides?.length) return windows?.length ? <div className="mt-1 text-xs text-amber-800">{windows}</div> : null;
  const byWhom = [...new Set(b.policyOverrides.map((o) => o.adminName))];
  return (
    <div className="mt-1 text-xs text-amber-800">
      {windows}
      {byWhom.map((by) => {
        const theirs = b.policyOverrides!.filter((o) => o.adminName === by);
        return (
          <div key={by}>
            {t("r9.row.overridden", {
              by,
              what: theirs.map((o) => t((o.policy === "guest_allowance" ? "gc8.policy.guest_allowance" : `r9.policy.${o.policy}`) as StaffPhrase)).join(", "),
              reason: theirs[0].reason,
            })}
          </div>
        );
      })}
    </div>
  );
}

/** Not yet agreed to the venue's waiver: to sign at the desk. Nothing where it is signed, or asked for none. */
function WaiverChip({ b, act }: { b: AdminBookingRow; act: Act }) {
  const t = useStaffT();
  if (b.waiverSigned || b.status !== "confirmed") return null;
  return (
    <button
      type="button"
      onClick={() => act.paperWaiver(b)}
      title={t("bk.waiverTitle")}
      className="mt-1 block rounded bg-rose-50 px-2 py-0.5 text-left text-xs font-medium text-rose-800 ring-1 ring-rose-200"
    >
      ✍ {t("bk.noWaiver")}
    </button>
  );
}

/** A lane given on arrival, not yet checked in: the lane held is provisional, and the customer has not been told it (lib/lanes.ts). */
function ProvisionalLane({ b }: { b: AdminBookingRow }) {
  const t = useStaffT();
  if (!b.laneOnArrival || b.checkedInAt || b.status !== "confirmed") return null;
  return (
    <span title={t("bowl.provisionalTitle")} className="ml-1 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200">
      {t("bowl.provisional")}
    </span>
  );
}

/** Rackets, shuttles or drinks to hand over with the booking. */
function Extras({ b, act }: { b: AdminBookingRow; act: Act }) {
  const t = useStaffT();
  if (!b.addons?.length)
    return (
      <>
        {b.games ? <div className="mt-1 text-xs text-slate-600">{t.plural("bowl.games", b.games)}</div> : null}
        {(b.players ?? 1) > 1 && <div className="mt-1 text-xs text-slate-600">👥 {t.plural("bk.players", b.players ?? 1)}</div>}
        {b.coachName && <Coach b={b} act={act} />}
        <ExtensionsPaid b={b} />
        {b.supervisors && <div className="mt-1 text-xs text-slate-600">{supervisorsText(t, b.supervisors)}</div>}
        <ConcessionCheck b={b} act={act} />
        <DeskExtras code={b.code} confirmed={b.status === "confirmed"} purchases={b.addonPurchases ?? []} onDone={act.extrasDone} />
      </>
    );
  return (
    <div className="mt-1 text-xs text-slate-600">
      {b.coachName && <Coach b={b} act={act} />}
      <ExtensionsPaid b={b} />
      {b.supervisors && <div>{supervisorsText(t, b.supervisors)}</div>}
      {b.games ? <div>{t.plural("bowl.games", b.games)}</div> : null}
      {(b.players ?? 1) > 1 && <div>👥 {t.plural("bk.players", b.players ?? 1)}</div>}
      🎒 {b.addons.map((a) => (a.kind === "rental" ? t("bk.addonHire", { qty: a.quantity, name: a.name }) : `${a.quantity} × ${a.name}`)).join(", ")}
      <ConcessionCheck b={b} act={act} />
      <DeskExtras code={b.code} confirmed={b.status === "confirmed"} purchases={b.addonPurchases ?? []} onDone={act.extrasDone} />
    </div>
  );
}

/**
 * A concession price (lib/concessions.ts): look at the proof and say so. Seen,
 * it can be remembered for a while; not shown, the full price is charged. The
 * proof itself is never kept, only that it was seen.
 */
function ConcessionCheck({ b, act }: { b: AdminBookingRow; act: Act }) {
  const t = useStaffT();
  const [step, setStep] = useState<"seen" | "refused" | null>(null);
  if (!b.concessionName || !b.concessionCheck) return null;
  const off = money(b.concessionOff ?? 0);
  // A built-in one used unchanged reads in the staff's language.
  const name = isConcessionPreset(b.concessionPreset) ? t(`con.preset.${b.concessionPreset}`) : b.concessionName;
  if (b.concessionCheck === "seen") return <div className="mt-1 text-xs text-emerald-700">🎫 {t("bk.concSeen", { name })}</div>;
  if (b.concessionCheck === "refused") return <div className="mt-1 text-xs text-slate-500">🎫 {t("bk.concRefused", { name })}</div>;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-amber-800">
      <span title={t("bk.concLookTitle")}>
        🎫 {t("bk.concCheck", { name, off })}
      </span>
      {b.status === "confirmed" && step === null && (
        <>
          <button onClick={() => setStep("seen")} className={`${CHIP} bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200`}>
            {t("bk.proofSeen")}
          </button>
          <button onClick={() => setStep("refused")} className={`${CHIP} bg-amber-50 text-amber-800 ring-1 ring-amber-200`}>
            {t("bk.noProof")}
          </button>
        </>
      )}
      {step === "seen" && (
        <span className="inline-flex flex-wrap items-center gap-1">
          <span className="text-slate-500">{t("bk.dontAskUntil")}</span>
          {(
            [
              ["visit", t("bk.until.visit")],
              ["month", t("bk.until.month")],
              ["year", t("bk.until.year")],
              ["twelve", t("bk.until.twelve")],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              onClick={() => act.checkConcession(b, "seen", value)}
              className={`${CHIP} bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200`}
            >
              {label}
            </button>
          ))}
          <button onClick={() => setStep(null)} aria-label={t("c.cancel")} className="px-1 text-slate-500">
            ✕
          </button>
        </span>
      )}
      {step === "refused" &&
        (b.paymentStatus === "paid" ? (
          <MethodPicker label={t("bk.takeMoreBy", { off })} onPick={(via) => act.checkConcession(b, "refused", undefined, via)} onCancel={() => setStep(null)} />
        ) : (
          <span className="inline-flex items-center gap-1">
            <button onClick={() => act.checkConcession(b, "refused")} className={`${CHIP} bg-amber-600 text-white`}>
              {t("bk.chargeFull", { off })}
            </button>
            <button onClick={() => setStep(null)} aria-label={t("c.cancel")} className="px-1 text-slate-500">
              ✕
            </button>
          </span>
        ))}
    </div>
  );
}

/**
 * A lesson: the coach, and their fee inside the price; and a dearer coach's difference: still owed (to take here),
 * being paid online (a page open: taking it here closes that page), or paid, and how.
 */
function Coach({ b, act }: { b: AdminBookingRow; act: Act }) {
  const t = useStaffT();
  return (
    <div className="mt-1 text-xs text-indigo-700">
      🎓 {t("bk.lesson", { coach: b.coachName ?? "", fee: money(b.coachFee ?? 0) })}
      {b.status === "confirmed" && <RegisterButton kind="lesson" id={b.id} className="ml-2 rounded border border-indigo-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-indigo-700" />}
      {b.status === "confirmed" && <SessionMessageButton kind="lesson" id={b.id} className="ml-2 rounded border border-indigo-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-indigo-700" />}
      {b.status === "confirmed" &&
        (b.coachOwed ?? []).map((o) =>
          act.paying === `coach:${o.changeId}` ? (
            <span key={o.changeId} className="mt-1 block">
              <MethodPicker
                label={t(o.pageOpenUntil ? "cp7.bk.closeAndTake" : "co6.bk.owedTakeBy", { amount: money(o.amount) })}
                onPick={(via) => act.collectCoachDifference(b, o.changeId, via, !!o.pageOpenUntil)}
                onCancel={() => act.setPaying(null)}
              />
            </span>
          ) : (
            <button
              key={o.changeId}
              onClick={() => act.setPaying(`coach:${o.changeId}`)}
              title={o.pageOpenUntil ? t("cp7.bk.payingTitle") : t("co6.bk.owedTitle", { coach: o.coach })}
              className="mt-1 block rounded bg-amber-50 px-2 py-0.5 text-left font-medium text-amber-800 ring-1 ring-amber-200"
            >
              {o.pageOpenUntil
                ? t("cp7.bk.paying", {
                    amount: money(o.amount),
                    coach: o.coach,
                    time: clockTime(new Date(o.pageOpenUntil), o.zone ?? region().timeZone, t.locale),
                  })
                : t("co6.bk.owed", { amount: money(o.amount), coach: o.coach })}
            </button>
          )
        )}
      {(b.coachPaid ?? []).map((p) => (
        <span key={p.changeId} title={t("cp7.bk.paidTitle")} className="mt-1 block text-emerald-700">
          ✓ {t("cp7.bk.paid", { amount: money(p.amount), coach: p.coach, via: viaName(t, p.via) })}
        </span>
      ))}

    </div>
  );
}

/** Time added after the booking was paid, each taken at the counter on a receipt of its own (lib/booking-extensions.ts). */
function ExtensionsPaid({ b }: { b: AdminBookingRow }) {
  const t = useStaffT();
  if (!b.extensionsPaid?.length) return null;
  return (
    <div className="mt-1 text-xs">
      {b.extensionsPaid.map((e) => (
        <span key={e.id} title={t("fd.xp.lineTitle", { receipt: e.receipt ?? "—" })} className="block text-emerald-700" data-testid="extension-paid">
          ✓ {t("fd.xp.line", { n: e.minutes, amount: money(e.amount), via: viaName(t, e.via) })}
        </span>
      ))}
    </div>
  );
}

/** How a coach's difference was paid, in the staff member's language: a counter method, or online. */
function viaName(t: StaffT, via: string): string {
  return via in PAID_VIA_LABELS ? t(`c.via.${via as PaidVia}`) : via;
}

/** Strikes against this number here, where the venue counts them, with a way to let them off. */
function StrikesBadge({ b, act }: { b: AdminBookingRow; act: Act }) {
  const t = useStaffT();
  // Letting strikes off is a manager's (lib/roles.ts): front desk sees the count.
  const may = useStaffMay();
  if (!b.strikes || b.strikes.count === 0) return null;
  const out = b.strikes.count >= b.strikes.limit;
  const counts = { count: b.strikes.count, limit: b.strikes.limit };
  if (!may("strikes"))
    return (
      <span
        title={out ? t("bk.strikesTitleOut", counts) : t("bk.strikesTitle", counts)}
        className={`ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${out ? "bg-red-600 text-white" : "bg-amber-100 text-amber-800"}`}
      >
        {t("bk.strikes", counts)}
      </span>
    );
  return (
    <button
      onClick={() => act.forgiveStrikes(b)}
      title={out ? t("bk.strikesTitleOut", counts) : t("bk.strikesTitle", counts)}
      className={`ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${out ? "bg-red-600 text-white" : "bg-amber-100 text-amber-800"}`}
    >
      {t("bk.strikes", counts)}
    </button>
  );
}

function NoShowBadge({ b }: { b: AdminBookingRow }) {
  const t = useStaffT();
  if (b.priorNoShows === 0) return null;
  return (
    <span
      title={t.plural("bk.priorNoShows", b.priorNoShows)}
      className="ml-1 whitespace-nowrap rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-600"
    >
      <span aria-hidden="true">⚠ </span>
      {t.plural("bk.noShowCount", b.priorNoShows)}
    </span>
  );
}

function PaymentChip({ b, act }: { b: AdminBookingRow; act: Act }) {
  const t = useStaffT();
  const clock = useStaffClock();
  if (b.status !== "confirmed") return <span className="text-xs text-slate-500">—</span>;
  // Held for payment online: it goes by itself if not paid in time.
  if (b.paymentStatus === "unpaid" && b.holdUntil && !b.recruitmentCheckout)
    return (
      <span
        title={t("bk.heldTitle")}
        className={`${CHIP} bg-amber-50 text-amber-700 ring-1 ring-amber-200`}
      >
        {t("bk.heldTill", { time: clock.time(b.holdUntil, b.venueId) })}
      </span>
    );
  // Nothing to take: a free court (a condominium's, say) owes nothing.
  if (b.totalPrice === 0 && b.paymentStatus !== "paid")
    return <span className={`${CHIP} bg-slate-100 text-slate-600`}>{t("bk.free")}</span>;
  const paid = b.paymentStatus === "paid";
  // On a company account: paid by its invoice, so nothing to take here (the account chip takes it off, until invoiced).
  if (!paid && b.accountName)
    return <span title={t("bk.accountTitle")} className={`${CHIP} bg-sky-50 text-sky-800`}>{t("bk.byInvoice")}</span>;
  // The money is in the venue's gateway account, not the till: undoing it is
  // a refund there, not a click here.
  if (paid && b.paidOnline)
    return (
      <span
        title={t("bk.paidOnlineTitle")}
        className={`${CHIP} bg-emerald-100 text-emerald-700`}
      >
        {`✓ ${t("bk.via.online")}`}
      </span>
    );
  // Sent and not yet answered: said so, never shown as still unpaid (OPS-11).
  if (act.pending === `pay:${b.code}`)
    return (
      <button type="button" disabled aria-busy="true" className={`${CHIP} bg-slate-100 text-slate-700`}>
        {t("c.recording")}
      </button>
    );
  const asking = act.paying === b.code || (b.seriesCode !== null && act.paying === `series:${b.seriesCode}`);
  if (!paid && asking) {
    const series = act.paying !== b.code;
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        <MethodPicker
          label={series ? t("bk.seriesPaidBy", { series: b.seriesCode ?? "" }) : b.recruitmentCheckout ? t("bk.due", { amount: money(b.totalPrice - b.sharesPaid) }) : t("bk.paidBy")}
          onPick={(via) => (series ? act.paySeries(b.seriesCode!, via) : act.togglePaid(b.code, true, via, counterDueCents(b)))}
          onCancel={() => act.setPaying(null)}
        />
        {/* Or with passes: one for the booking, or each person's own for their place. Not a booking with extras. */}
        {!series && !b.recruitmentCheckout && !b.addons?.length && <CounterPassPay code={b.code} act={act} />}
      </span>
    );
  }
  if (!paid && b.recruitmentCheckout && b.holdUntil)
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        <span className={`${CHIP} bg-amber-50 text-amber-700 ring-1 ring-amber-200`} title={t("bk.heldTitle")}>
          {t("bk.heldTill", { time: clock.time(b.holdUntil, b.venueId) })}
        </span>
        <button type="button" className={`${CHIP} bg-amber-100 text-amber-700 hover:bg-amber-200`} onClick={() => act.setPaying(b.code)}>
          {t("bk.due", { amount: money(b.totalPrice - b.sharesPaid) })}
        </button>
      </span>
    );
  if (!paid && b.recruitmentCheckout) return (
    <button type="button" className={`${CHIP} bg-amber-100 text-amber-700 hover:bg-amber-200`} onClick={() => act.setPaying(b.code)}>
      {t("bk.due", { amount: money(b.totalPrice - b.sharesPaid) })}
    </button>
  );
  // Do not present a simple undo for an initial counter-confirmed recruitment hold.
  if (paid && b.recruitmentCheckout && (b.depositPaid ?? 0) <= 0)
    return <span className={`${CHIP} bg-emerald-100 text-emerald-700`}>{`✓ ${b.paidVia ? shortVia(t)[b.paidVia] : t("bk.paidShort")}`}</span>;
  return (
    <button
      onClick={() => (paid ? act.togglePaid(b.code, false) : act.setPaying(b.code))}
      title={[
        ...((b.depositPaid ?? 0) > 0 ? [t("bk.depositPaidOnline", { amount: money(b.depositPaid ?? 0) })] : []),
        ...((b.counterPart ?? 0) > 0 ? [t("cp.bk.counterPart", { amount: money(b.counterPart ?? 0) })] : []),
        ...(b.sharesPaid - (b.depositPaid ?? 0) - (b.counterPart ?? 0) > 0.005
          ? [t("bk.sharesPaidOnline", { amount: money(b.sharesPaid - (b.depositPaid ?? 0) - (b.counterPart ?? 0)) })]
          : []),
        ...(paid
          ? [...(b.paidVia ? [t("bk.viaSentence", { via: t(`c.via.${b.paidVia}`) })] : []), t("bk.clickUnpaid")]
          : [t("bk.clickPaid")]),
      ].join(" ")}
      className={`${CHIP} ${
        paid
          ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200"
          : "bg-amber-100 text-amber-700 hover:bg-amber-200"
      }`}
    >
      {paid
        ? `✓ ${b.paidVia ? shortVia(t)[b.paidVia] : t("bk.paidShort")}`
        : b.sharesPaid > 0
          ? t("bk.due", { amount: money(b.totalPrice - b.sharesPaid) })
          : t("bk.unpaidShort")}
    </button>
  );
}

/**
 * Charged to a company or school account: which, and whether it is on an
 * invoice yet. An unpaid booking can be put on one here, or taken off until invoiced.
 */
function AccountChip({ b, act }: { b: AdminBookingRow; act: Act }) {
  const t = useStaffT();
  const [choices, setChoices] = useState<{ id: number; name: string }[] | null>(null);
  if (b.status !== "confirmed") return null;
  if (b.accountName)
    return (
      <span className={`${CHIP} mt-1 gap-1 bg-sky-50 text-sky-800 ring-1 ring-sky-200`} title={t("bk.accountTitle")}>
        🏢 {b.accountName}
        {b.invoiced ? ` · ${t("bk.invoiced")}` : ""}
        {!b.invoiced && b.paymentStatus === "unpaid" && (
          <button type="button" aria-label={t("bk.takeOffAccount")} onClick={() => act.charge(b, null)} className="text-sky-500 hover:text-red-600">
            ×
          </button>
        )}
      </span>
    );
  if (b.paymentStatus !== "unpaid" || b.totalPrice === 0) return null;
  if (choices === null)
    return (
      <button
        type="button"
        onClick={async () => {
          const res = await fetch(`/api/admin/accounts?venueId=${b.venueId}`, { cache: "no-store" });
          setChoices(res.ok ? (await readJson(res)).accounts : []);
        }}
        className="mt-1 block text-xs text-slate-500 underline hover:text-brand-700"
      >
        {t("bk.onAccount")}
      </button>
    );
  if (choices.length === 0) return <span className="mt-1 block text-xs text-slate-500">{t("bk.noAccounts")}</span>;
  return (
    <select
      aria-label={t("bk.chargeToAccount")}
      defaultValue=""
      onChange={(e) => e.target.value && act.charge(b, Number(e.target.value))}
      className="mt-1 block rounded-md border border-slate-300 px-1 py-0.5 text-xs"
    >
      <option value="">{t("bk.chargeTo")}</option>
      {choices.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
        </option>
      ))}
    </select>
  );
}

/**
 * Paying at the counter with passes (ADR 0025): the passes this number holds
 * here, and which pays for whom, as the booking engine will spend them
 * (components/PassAllocation.tsx, lib/pass-rules.ts); refused with the reason.
 */
function CounterPassPay({ code, act }: { code: string; act: Act }) {
  const t = useStaffT();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{
    booking: { name: string; players: number };
    places: PlanPlace[];
    passes: AllocPass[];
    soldByPlace: boolean;
    minutes: number;
  } | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useAnnounce(error);
  async function show() {
    setOpen(true);
    setError(null);
    const res = await fetch(`/api/admin/bookings/passes?code=${encodeURIComponent(code)}`, { cache: "no-store" });
    const body = await readJson(res);
    if (!res.ok) return setError(t.err(body, t("stk.bk.failed")));
    setData(body);
  }
  if (!open)
    return (
      <button type="button" onClick={show} className={`${CHIP} bg-sky-50 text-sky-700 ring-1 ring-sky-200 hover:bg-sky-100`}>
        {t("stk.bk.passes")}
      </button>
    );
  const chosen = passCodesOf(codes);
  const len = (minutes: number) => lengthLabel(t.customer, minutes);
  return (
    <span className="mt-1 block w-full rounded-md border border-sky-200 bg-sky-50 p-2" data-testid="counter-pass-pay">
      <span className="block text-xs font-semibold text-sky-800">{t("stk.bk.passesTitle")}</span>
      {data && data.passes.length === 0 && <span className="block text-xs text-slate-500">{t("stk.bk.none")}</span>}
      {data && data.passes.length > 0 && (
        <PassAllocation
          places={data.places}
          passes={data.passes}
          players={data.booking.players}
          minutes={data.minutes}
          soldByPlace={data.soldByPlace}
          bookerName={data.booking.name}
          codes={codes}
          onChange={setCodes}
          words={{
            title: t("stk.bk.passesTitle"),
            whole: t("stk.bk.wholeBooking"),
            each: t("stk.bk.each"),
            none: t("stk.bk.noPass"),
            option: (p) => (p.kind === "time" ? t("stk.bk.optionTime", { name: p.name, len: len(p.remaining) }) : t("stk.bk.option", { name: p.name, n: p.remaining })),
            uses: (p, units) =>
              p.kind === "time" ? t("stk.bk.usesTime", { len: len(units), left: len(p.remaining) }) : t("stk.bk.uses", { n: units, left: p.remaining }),
            short: t("stk.bk.short"),
            ready: t("stk.bk.ready"),
            explain: (plan) => (plan.code === "PASS_TOO_LONG" ? t("stk.bk.tooLong", { len: len(plan.maxMinutes) }) : errorText(t.customer, plan.code, plan.vars)),
          }}
        />
      )}
      {error && <span className="block text-xs font-medium text-red-700">{error}</span>}
      <span className="mt-1 flex gap-1">
        {chosen.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const refused = await act.payWithPasses(code, chosen);
              setBusy(false);
              if (refused) setError(refused);
            }}
            className={`${CHIP} bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50`}
          >
            {t("stk.bk.pay")}
          </button>
        )}
        <button type="button" onClick={() => setOpen(false)} aria-label={t("c.cancel")} className="px-1 text-xs text-slate-500 hover:text-slate-600">
          ✕
        </button>
      </span>
    </span>
  );
}

/** How it was paid, in a word, for a chip. */
function shortVia(t: StaffT): Record<PaidVia, string> {
  return {
    cash: t("bk.via.cash"),
    qr: t("bk.via.qr"),
    transfer: t("bk.via.transfer"),
    card: t("bk.via.card"),
    online: t("bk.via.online"),
    pass: t("bk.via.pass"),
    credit: t("bk.via.credit"),
  };
}

/** How the desk took the money: one tap each, so the till and the bank can be reconciled later. */
function MethodPicker({
  label,
  onPick,
  onCancel,
}: {
  label: string;
  onPick: (via: CounterMethod) => void;
  onCancel: () => void;
}) {
  const t = useStaffT();
  const short = shortVia(t);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className="text-xs text-slate-500">{label}</span>
      {COUNTER_METHODS.map((m) => (
        <button
          key={m}
          onClick={() => onPick(m)}
          title={t(`c.via.${m}`)}
          className={`${CHIP} bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100`}
        >
          {short[m]}
        </button>
      ))}
      <button onClick={onCancel} aria-label={t("c.cancel")} className="px-1 text-xs text-slate-500 hover:text-slate-600">
        ✕
      </button>
    </span>
  );
}

function AttendanceChip({ b, act }: { b: AdminBookingRow; act: Act }) {
  const t = useStaffT();
  const clock = useStaffClock();
  if (b.status !== "confirmed") return <span className="text-xs text-slate-500">—</span>;
  // A no-show is marked once the booking has started, as the server holds to (lib/store.ts setNoShow); one marked stays
  // offered, to clear. The list is read again as the day goes on, so it appears when the start time comes.
  const noShowOffered = b.noShow || isPastSlot(b.date, b.startHour, clock.zone(b.venueId));
  // A check-in or no-show sent and not yet answered: said so until the list is read again (OPS-11).
  if (act.pending === `in:${b.code}` || act.pending === `noshow:${b.code}`)
    return (
      <button type="button" disabled aria-busy="true" className={`${CHIP} bg-slate-100 text-slate-700`}>
        {t("c.recording")}
      </button>
    );
  // The customer's own check-in (QR code or door code) proves nobody is here: seen, and one tap to confirm it as attendance (ADR 0058).
  if (b.checkedInAt && b.checkInSource && !b.checkInConfirmed && !b.checkedOutAt)
    return (
      <span className="inline-flex gap-1">
        <button
          onClick={() => act.toggleCheckIn(b.code, false)}
          title={t("fx9.bk.confirmTitle")}
          className={`${CHIP} bg-amber-100 text-amber-800 hover:bg-amber-200`}
        >
          {t(b.checkInSource === "door" ? "fx9.bk.door" : b.checkInSource === "device" ? "fx9.bk.device" : "fx9.bk.self", { time: clock.time(b.checkedInAt, b.venueId) })} · {t("fx9.bk.confirm")}
        </button>
        {noShowOffered && (
          <button
            onClick={() => act.toggleNoShow(b.code, !b.noShow)}
            title={b.noShow ? t("bk.clearNoShow") : t("bk.markNoShow")}
            className={`${CHIP} ${b.noShow ? "bg-red-100 text-red-700 hover:bg-red-200" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
          >
            {b.noShow ? t("bk.noShow") : t("bk.noShowQ")}
          </button>
        )}
      </span>
    );
  // Left: said, nothing to press (a check-out is once: lib/store.ts `checkOut`).
  if (b.checkedInAt && b.checkedOutAt)
    return (
      <span title={t("bk.leftAt", { time: clock.time(b.checkedOutAt, b.venueId) })} className={`${CHIP} bg-slate-100 text-slate-600`}>
        {t("bk.left", { time: clock.time(b.checkedOutAt, b.venueId) })}
      </span>
    );
  // In: said as a status, and *Check out* beside it, asked first, since it cannot be taken back.
  if (b.checkedInAt)
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        <span title={t("bk.arrived", { time: clock.time(b.checkedInAt, b.venueId) })} className={`${CHIP} bg-emerald-100 text-emerald-700`}>
          {t("bk.in", { time: clock.time(b.checkedInAt, b.venueId) })}
        </span>
        <button type="button" onClick={() => act.checkOut(b)} title={t("bk.checkOutTitle")} className={`${CHIP} bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-100`}>
          {t("bk.checkOut")}
        </button>
      </span>
    );
  // Unpaid, with something to take at the counter: in and paid (how, as staff say), or in and paid later, in one tap more.
  const owes = !b.recruitmentCheckout && b.paymentStatus !== "paid" && b.totalPrice > 0 && !b.holdUntil && !b.accountName;
  if (owes && act.checkingIn === b.code)
    return (
      <span className="inline-flex flex-wrap items-center gap-1" title={t("fd.in.title")}>
        <MethodPicker label={t("fd.in.paidAs")} onPick={(via) => act.checkInFor(b, via)} onCancel={() => act.setCheckingIn(null)} />
        <button onClick={() => act.checkInFor(b)} className={`${CHIP} bg-brand-50 text-brand-700 ring-1 ring-brand-200 hover:bg-brand-100`}>
          {t("fd.in.payLater")}
        </button>
      </span>
    );
  return (
    <span className="inline-flex gap-1">
      <button
        // A lane given on arrival: staff choose the lane as it is checked in (the one held, or another free).
        onClick={() => (owes ? act.setCheckingIn(b.code) : b.laneOnArrival ? act.openLane(b) : act.toggleCheckIn(b.code, false))}
        title={owes ? t("fd.in.title") : b.laneOnArrival ? t("bowl.checkInTitle") : t("bk.checkInTitle")}
        className={`${CHIP} bg-brand-50 text-brand-700 hover:bg-brand-100`}
      >
        {t("bk.checkIn")}
      </button>
      {noShowOffered && (
        <button
          onClick={() => act.toggleNoShow(b.code, !b.noShow)}
          title={b.noShow ? t("bk.clearNoShow") : t("bk.markNoShow")}
          className={`${CHIP} ${
            b.noShow
              ? "bg-red-100 text-red-700 hover:bg-red-200"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          }`}
        >
          {b.noShow ? t("bk.noShow") : t("bk.noShowQ")}
        </button>
      )}
    </span>
  );
}

/**
 * Each person a booking names (lib/participant-bookings.ts), and whether they
 * came: arrived, a no-show, or not yet said. Pressing a person marks them
 * arrived, or clears what was recorded; *no-show?* beside somebody not yet
 * said is offered from the booking's start, as the booking's own is and as the
 * server holds to (lib/store.ts `markPlace`), and never for somebody who
 * arrived (the server refuses that too: clear it first). The booking counts as
 * a no-show only when nobody it names came.
 */
function PeopleChips({ b, act }: { b: AdminBookingRow; act: Act }) {
  const t = useStaffT();
  const clock = useStaffClock();
  if (b.status !== "confirmed") return null;
  const started = isPastSlot(b.date, b.startHour, clock.zone(b.venueId));
  // Places nobody is named on, one of which a group can give up (lib/place-withdrawals.ts); a court hired whole has none.
  const unnamed = b.classId === null ? Math.max(0, (b.players ?? 1) - Math.max(1, b.people.length)) : 0;
  const concessions = b.placeConcessions ?? [];
  if (b.people.length === 0 && unnamed === 0 && concessions.length === 0) return null;
  return (
    <>
      {(b.people.length > 0 || unnamed > 0) && (
        <div className="mt-1 flex flex-wrap items-center gap-1" aria-label={t("pbk.att.title")}>
          {b.people.length > 0 && <span className="text-xs text-slate-500">{t("pbk.att.title")}</span>}
          {b.people.map((p) => {
            const name = p.name ?? t("pbk.att.someone");
            const next = p.arrivedAt || p.noShow ? "clear" : "arrived";
            return (
              <span key={p.placeId} className="inline-flex items-center">
                <button
                  type="button"
                  onClick={() => act.markPerson(b.code, p.placeId, next)}
                  title={t(next === "arrived" ? "pbk.att.markArrived" : "pbk.att.clear", { name })}
                  className={`${CHIP} ${
                    p.arrivedAt ? "bg-emerald-100 text-emerald-700" : p.noShow ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {t(p.arrivedAt ? "pbk.att.in" : p.noShow ? "pbk.att.noShow" : "pbk.att.unknown", { name })}
                </button>
                {started && !p.arrivedAt && !p.noShow && (
                  <button
                    type="button"
                    onClick={() => act.markPerson(b.code, p.placeId, "no_show")}
                    title={t("pbk.att.markNoShow", { name })}
                    aria-label={t("pbk.att.noShowQ", { name })}
                    className={`ml-0.5 ${CHIP} bg-slate-50 text-slate-500 hover:bg-red-50 hover:text-red-700`}
                  >
                    {t("bk.noShowQ")}
                  </button>
                )}
                {!p.arrivedAt && !p.noShow && b.people.length > 1 && (
                  <button
                    type="button"
                    onClick={() => act.withdrawPerson(b, p.placeId, name)}
                    title={t("ent.bk.takeOffTitle", { name })}
                    aria-label={t("ent.bk.takeOffTitle", { name })}
                    className={`ml-0.5 inline-flex min-h-6 ${STAFF_TAP_ICON} min-w-6 items-center justify-center rounded-full text-xs text-slate-500 hover:bg-red-50 hover:text-red-600`}
                  >
                    ✕
                  </button>
                )}
              </span>
            );
          })}
          {unnamed > 0 && (
            <button
              type="button"
              onClick={() => act.withdrawPerson(b, null, null)}
              title={t("ent.bk.giveUpTitle", { n: unnamed })}
              className={`${CHIP} bg-slate-50 text-slate-500 hover:bg-red-50 hover:text-red-600`}
            >
              {t("ent.bk.giveUp")}
            </button>
          )}
        </div>
      )}
      {concessions.map((c) => {
        const name = c.name ?? t("pbk.att.someone");
        if (c.check === "seen") return <div key={c.id} className="mt-1 text-xs text-emerald-700">🎫 {t("ent.bk.concSeen", { concession: c.concessionName, name })}</div>;
        if (c.check === "refused") return <div key={c.id} className="mt-1 text-xs text-slate-500">🎫 {t("ent.bk.concRefused", { concession: c.concessionName, name })}</div>;
        return <PlaceConcessionCheck key={c.id} b={b} act={act} id={c.id} concession={c.concessionName} name={name} amount={c.amount} />;
      })}
    </>
  );
}

/**
 * One person's concession at the counter: their own proof looked at. Seen, it
 * can be remembered for that person for a while, as a booking's own can
 * (lib/concessions.ts checkPlaceConcession); not shown, their place alone is
 * charged in full.
 */
function PlaceConcessionCheck({ b, act, id, concession, name, amount }: { b: AdminBookingRow; act: Act; id: number; concession: string; name: string; amount: number }) {
  const t = useStaffT();
  const [asking, setAsking] = useState(false);
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-amber-800">
      🎫 {t("ent.bk.concDue", { concession, name, amount: money(amount) })}
      {!asking ? (
        <>
          <button type="button" onClick={() => setAsking(true)} className={`${CHIP} bg-emerald-50 text-emerald-700 hover:bg-emerald-100`}>
            {t("ent.bk.proofSeen")}
          </button>
          <button type="button" onClick={() => act.checkPlaceConcession(b, id, "refused")} className={`${CHIP} bg-red-50 text-red-700 hover:bg-red-100`}>
            {t("ent.bk.noProof")}
          </button>
        </>
      ) : (
        <span className="inline-flex flex-wrap items-center gap-1">
          <span className="text-slate-500">{t("bk.dontAskUntil")}</span>
          {(
            [
              ["visit", t("bk.until.visit")],
              ["month", t("bk.until.month")],
              ["year", t("bk.until.year")],
              ["twelve", t("bk.until.twelve")],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => act.checkPlaceConcession(b, id, "seen", value)}
              className={`${CHIP} bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200`}
            >
              {label}
            </button>
          ))}
          <button type="button" onClick={() => setAsking(false)} aria-label={t("c.cancel")} className="px-1 text-slate-500">
            ✕
          </button>
        </span>
      )}
    </div>
  );
}

function KitChip({ b, act }: { b: AdminBookingRow; act: Act }) {
  const t = useStaffT();
  const clock = useStaffClock();
  if (b.hire === null && (b.courtDeposit === 0 || b.status !== "confirmed")) return null;
  if (b.hire === null)
    return (
      <button
        onClick={() => act.openKit(b, "take")}
        title={t("bk.handOutTitle", { kit: b.courtName, amount: money(b.depositExpected ?? b.courtDeposit) })}
        className={`${CHIP} bg-amber-50 text-amber-700 hover:bg-amber-100`}
      >
        {t("bk.handOut")}
      </button>
    );
  if (b.hire.returnedAt === null) {
    // Still out past the booking's end, on the venue's clock: *Overdue* (also in *Kit still out*).
    const late = hireOverdue(b.hire, act.readAt);
    return (
      <button
        onClick={() => act.openKit(b, "return")}
        title={
          late
            ? t("hd.out.overdueTitle", { when: clock.when(b.hire.dueAt!, b.venueId), amount: money(b.hire.deposit) })
            : t("bk.outTitle", { time: clock.time(b.hire.takenAt, b.venueId), amount: money(b.hire.deposit) })
        }
        className={`${CHIP} ${late ? "bg-red-100 text-red-700 hover:bg-red-200" : "bg-amber-100 text-amber-800 hover:bg-amber-200"}`}
      >
        {t(late ? "hd.out.overdueChip" : "bk.out", { amount: money(b.hire.deposit) })}
      </button>
    );
  }
  return (
    <span
      title={
        (b.hire.note ?? t("bk.noNote")) + (b.hire.withheld ? ` ${t("bk.keptBackNote", { amount: money(b.hire.withheld) })}` : "")
      }
      className={`${CHIP} ${
        b.hire.condition === "ok" ? "bg-slate-100 text-slate-600" : "bg-red-100 text-red-700"
      }`}
    >
      {b.hire.condition === "ok"
        ? t("bk.back")
        : `${conditionLabels(t)[b.hire.condition!].toLowerCase()}${
            b.hire.withheld ? ` · ${money(b.hire.withheld)}` : ""
          }`}
    </span>
  );
}

function RowActions({ b, act }: { b: AdminBookingRow; act: Act }) {
  const t = useStaffT();
  const tabName = useTabName();
  // Blocking a number is a manager's (lib/roles.ts).
  const may = useStaffMay();
  if (b.status !== "confirmed") return null;
  return (
    <>
      <button
        onClick={() => act.openMove(b.code)}
        title={t("bk.moveTitle")}
        className={`inline-flex min-h-7 ${STAFF_TAP} items-center rounded-md border border-slate-300 px-2.5 text-xs font-medium text-slate-600 hover:border-brand-500 hover:text-brand-700`}
      >
        {t("bk.move")}
      </button>
      {b.classId === null && !b.checkedInAt && (
        <button
          onClick={() => act.openChange(b)}
          title={t("bk.changeTimeTitle")}
          className={`inline-flex min-h-7 ${STAFF_TAP} items-center rounded-md border border-slate-300 px-2.5 text-xs font-medium text-slate-600 hover:border-brand-500 hover:text-brand-700`}
        >
          {t("bk.changeTime")}
        </button>
      )}
      {/* Sold by the game: one more, while the lane is free after it (an overrun). */}
      {b.games && !b.checkedOutAt && b.paymentStatus !== "paid" ? (
        <button
          onClick={() => act.addGame(b.code)}
          title={t("bowl.addTitle")}
          className={`inline-flex min-h-7 ${STAFF_TAP} items-center rounded-md border border-slate-300 px-2.5 text-xs font-medium text-slate-600 hover:border-brand-500 hover:text-brand-700`}
        >
          {t("bowl.add")}
        </button>
      ) : null}
      {/* By time: 30 or 60 minutes more while the court is free after it, checked in or not: unpaid, part-paid, paid in full, or on an account not yet invoiced. */}
      {!b.games && b.classId === null && !b.coachId && !b.checkedOutAt && !(b.accountName && b.invoiced) && (b.paymentStatus === "paid" || !b.holdUntil) && (
        <button
          onClick={() => act.openExtend(b)}
          title={t("fd.ext.title")}
          className={`inline-flex min-h-7 ${STAFF_TAP} items-center rounded-md border border-slate-300 px-2.5 text-xs font-medium text-slate-600 hover:border-brand-500 hover:text-brand-700`}
        >
          {t("fd.ext.action")}
        </button>
      )}
      <button
        onClick={() => act.openCorrect(b)}
        className={`inline-flex min-h-7 ${STAFF_TAP} items-center rounded-md border border-slate-300 px-2.5 text-xs font-medium text-slate-600 hover:border-brand-500 hover:text-brand-700`}
      >
        {t("p8a.fix.action")}
      </button>
      <button
        onClick={() => act.cancelBooking(b.code)}
        className={`inline-flex min-h-7 ${STAFF_TAP} items-center rounded-md border border-red-300 px-2.5 text-xs font-medium text-red-600 hover:bg-red-50`}
      >
        {t("bk.cancelBooking")}
      </button>
      {b.seriesCode && (
        <button
          onClick={() => act.openSeriesCancel(b.seriesCode!)}
          className={`inline-flex min-h-7 ${STAFF_TAP} items-center rounded-md border border-red-200 px-2.5 text-xs font-medium text-red-600 hover:bg-red-50`}
        >
          {t("p8a.sx.action")}
        </button>
      )}
      {b.seriesCode && b.classId === null && (
        <button
          onClick={() => act.openSeriesMove(b.seriesCode!)}
          className={`inline-flex min-h-7 ${STAFF_TAP} items-center rounded-md border border-slate-300 px-2.5 text-xs font-medium text-slate-600 hover:border-brand-500 hover:text-brand-700`}
        >
          {t("r9e.sm.action")}
        </button>
      )}
      {/* The customer's credit and passes, their number already looked up there, never retyped (B262; ./place.tsx). */}
      <button
        onClick={() => openCreditFor(b.phone, b.venueId)}
        title={t("bk.openCreditTitle")}
        className={`inline-flex min-h-7 ${STAFF_TAP} items-center rounded-md border border-slate-300 px-2.5 text-xs font-medium text-slate-600 hover:border-brand-500 hover:text-brand-700`}
      >
        {t("bk.openCredit", { tab: tabName("credit") })}
      </button>
      {/* The booking's link again, for the customer in front of the counter once checked (ADR 0109). */}
      <BookingLinkReissue code={b.code} hasEmail={!!b.email} />
      {may("blockNumber") && (
        <button
          onClick={() => act.blockNumber(b)}
          title={t("bk.blockTitle")}
          className={`inline-flex min-h-7 ${STAFF_TAP} items-center rounded-md px-2 text-xs text-slate-500 hover:text-red-600`}
        >
          {t("bk.blockNumber")}
        </button>
      )}
    </>
  );
}

/**
 * A row's actions in a compact menu (X1-18), so nothing is cut off at laptop
 * width. Each action closes the menu as it is chosen.
 */
function RowMenu({ b, act }: { b: AdminBookingRow; act: Act }) {
  const t = useStaffT();
  if (b.status !== "confirmed") return null;
  return (
    <details className="relative inline-block text-left">
      <summary className={`inline-flex min-h-8 ${STAFF_TAP} cursor-pointer list-none items-center rounded-md border border-slate-300 px-2.5 text-xs font-medium text-slate-600 hover:border-brand-500`}>
        {t("p8a.day.actions")} ▾
      </summary>
      <div
        className="absolute right-0 z-20 mt-1 flex w-48 flex-col items-stretch gap-1 rounded-lg border border-slate-200 bg-white p-2 shadow-lg"
        onClick={(e) => (e.target as HTMLElement).closest("button") && e.currentTarget.parentElement?.removeAttribute("open")}
      >
        <RowActions b={b} act={act} />
      </div>
    </details>
  );
}

/**
 * *New booking*: the staff booking sheet on this list, on the day shown (OPS-9; components/admin/WalkInSheet.tsx),
 * which books as the counter does without leaving the dashboard; the venue's own booking page stays one link away
 * in the sheet for what only the full form does.
 */
function NewBooking({ venues, buttonRef, onOpen }: { venues: DayVenue[]; buttonRef?: { current: HTMLElement | null }; onOpen: () => void }) {
  const t = useStaffT();
  if (venues.length === 0) return null;
  return (
    <Button
      ref={(el) => {
        if (buttonRef) buttonRef.current = el;
      }}
      variant="primary"
      size="sm"
      title={`${t("p8a.day.newBookingTitle")} (n)`}
      onClick={onOpen}
    >
      {t("p8a.day.newBooking")}
    </Button>
  );
}

/** How one way of settling is said on its button. */
function optionLabel(t: StaffT, p: StaffCancelPreview, o: StaffCancelOption): string {
  if (o.outcome === "credit") return t("p8a.cx.credit", { amount: money(o.refund) });
  if (o.outcome === "keep")
    return o.refund > 0
      ? t("p8a.cx.keep", { kept: money(o.kept), pct: p.keptPercent ?? 0, amount: money(o.refund) })
      : t("p8a.cx.keepAll", { pct: p.keptPercent ?? 0 });
  if (o.refund <= 0) return t("p8a.cx.confirm");
  if (p.how === "counter" && p.deposit <= 0 && !(p.counterPart > 0) && !(p.extensions > 0) && !(p.extras > 0)) return t("p8a.cx.backTill", { amount: money(o.refund), via: p.paidVia ? t(`c.via.${p.paidVia}`) : t("p8a.day.viaUnrecorded") });
  return t("p8a.cx.back", { amount: money(o.refund) });
}

/**
 * Cancelling a booking (X1-1): what was paid and how, the venue's terms as a
 * customer would meet them, and a button for each way to settle it. A counter
 * payment from an earlier day is a manager's to give back.
 */
function CancelPanel({
  preview: p,
  venueId,
  onChoose,
  onClose,
}: {
  preview: StaffCancelPreview;
  venueId: number | null;
  onChoose: (o: StaffCancelOption) => void;
  onClose: () => void;
}) {
  const t = useStaffT();
  const clock = useStaffClock();
  const amount = money(p.paid);
  const paidLine =
    p.how === "none"
      ? t("p8a.cx.unpaid")
      : p.how === "counter"
        ? p.paidVia
          ? t("p8a.cx.paidVia", { amount, via: t(`c.via.${p.paidVia}`), date: p.paidAt ? clock.when(p.paidAt, venueId) : "?" })
          : t("p8a.cx.paidCounter", { amount, date: p.paidAt ? clock.when(p.paidAt, venueId) : "?" })
        : p.how === "online"
          ? t("p8a.cx.paidOnline", { amount })
          : p.how === "credit"
            ? t("p8a.cx.paidCredit", { amount })
            : p.how === "pass"
              ? t("p8a.cx.paidPass")
              : t("p8a.cx.paidAccount");
  const terms = !p.late
    ? t("p8a.cx.inWindow", { n: p.cutoffHours })
    : p.keptPercent !== null
      ? t("p8a.cx.late", { n: p.cutoffHours, pct: p.keptPercent })
      : t("p8a.cx.lateNone", { n: p.cutoffHours });
  return (
    <div className="rounded-xl border border-red-200 bg-red-50/40 px-4 py-3 text-sm" data-testid="cancel-panel">
      <p className="flex flex-wrap items-center gap-2 font-semibold">
        {t("p8a.cx.title", { code: p.code })}
        <HelpTip place="bookings.cancel" venueId={venueId} />
      </p>
      <p className="mt-1 text-slate-700">{paidLine}</p>
      {p.deposit > 0 && <p className="text-slate-700">{t("p8a.cx.deposit", { amount: money(p.deposit) })}</p>}
      {p.counterPart > 0 && <p className="text-slate-700">{t("cp.cx.counterPart", { amount: money(p.counterPart) })}</p>}
      {p.extensions > 0 && <p className="text-slate-700">{t("fd.xp.cancel", { amount: money(p.extensions) })}</p>}
      {p.extras > 0 && <p className="text-slate-700">{t("xa.cx.extras", { amount: money(p.extras) })}</p>}
      <p className="text-slate-600">{terms}</p>
      <p className="text-xs text-slate-500">{p.terms === "booked" ? t("hrd.cx.booked") : t("hrd.cx.current")}</p>
      {(p.access === "verified" || p.access === "self_checked_in") && <p className="mt-1 font-medium text-amber-800">{t("hrd.cx.arrived")}</p>}
      {p.access === "code_viewed" && <p className="text-xs text-slate-500">{t("hrd.cx.codeShown")}</p>}
      {p.how === "counter" && p.paid > 0 && !p.account && <p className="text-xs text-slate-500">{t("p8a.cx.noAccount")}</p>}
      {p.managerOnly && <p className="mt-1 font-medium text-amber-800">{t("p8a.cx.managerOnly")}</p>}
      {p.kitOut ? (
        <p className="mt-1 font-medium text-amber-800">{t("p8a.cx.kitOut")}</p>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {p.options.map((o) => (
            <button
              key={o.outcome}
              type="button"
              disabled={p.managerOnly && o.refund > 0}
              onClick={() => onChoose(o)}
              className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {optionLabel(t, p, o)}
            </button>
          ))}
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-700">
            {t("p8a.cx.dont")}
          </button>
        </div>
      )}
      {p.how === "counter" && p.paid > 0 && !p.kitOut && <p className="mt-2 text-xs text-slate-500">{t("p8a.cx.tillNote")}</p>}
    </div>
  );
}

/** A week's way of settling for the outcome chosen: as chosen where the week offers it, else back as paid. */
function weekOption(w: StaffSeriesWeek, outcome: CancelOutcome): StaffCancelOption {
  return w.options.find((o) => o.outcome === outcome) ?? w.options[0];
}

/**
 * Cancelling weeks of a series (X1-10): each upcoming week on its own terms,
 * as the customer's series preview gives them, the weeks to go ticked, and how
 * what was paid is settled.
 */
function SeriesCancelPanel({
  state,
  onChange,
  onConfirm,
  onClose,
}: {
  state: { seriesCode: string; weeks: StaffSeriesWeek[]; chosen: string[]; outcome: CancelOutcome };
  onChange: (s: { seriesCode: string; weeks: StaffSeriesWeek[]; chosen: string[]; outcome: CancelOutcome }) => void;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useStaffT();
  const chosen = state.weeks.filter((w) => state.chosen.includes(w.code));
  const back = chosen.reduce((sum, w) => sum + weekOption(w, state.outcome).refund, 0);
  const kept = chosen.reduce((sum, w) => sum + weekOption(w, state.outcome).kept, 0);
  return (
    <div className="rounded-xl border border-red-200 bg-red-50/40 px-4 py-3 text-sm" data-testid="series-cancel">
      <p className="font-semibold">{t("p8a.sx.title", { series: state.seriesCode })}</p>
      <p className="mt-0.5 text-xs text-slate-600">{t("p8a.sx.help")}</p>
      {state.weeks.length === 0 ? (
        <p className="mt-2 text-slate-600">{t("p8a.sx.none")}</p>
      ) : (
        <>
          <ul className="mt-2 space-y-1">
            {state.weeks.map((w) => (
              <li key={w.code}>
                <label className="inline-flex flex-wrap items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={!w.open}
                    checked={state.chosen.includes(w.code)}
                    onChange={(e) =>
                      onChange({ ...state, chosen: e.target.checked ? [...state.chosen, w.code] : state.chosen.filter((c) => c !== w.code) })
                    }
                  />
                  <span className="font-mono">{w.code}</span>
                  <span>
                    {w.date} {formatHour(w.startHour, t.locale)}–{formatHour(w.endHour, t.locale)}
                  </span>
                  <span className="text-slate-500">
                    {[
                      w.kitOut ? t("p8a.sx.kit") : w.late ? t("p8a.sx.late") : t("p8a.sx.free"),
                      w.paid > 0 ? t("p8a.sx.paid", { amount: money(w.paid) }) : t("p8a.sx.unpaid"),
                      w.managerOnly ? t("p8a.sx.manager") : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <fieldset className="mt-3 space-y-1 text-xs">
            <legend className="font-medium text-slate-600">{t("p8a.sx.how")}</legend>
            {(
              [
                ["back", t("p8a.sx.back")],
                ["credit", t("p8a.sx.credit")],
                ["keep", t("p8a.sx.keep")],
              ] as const
            ).map(([outcome, label]) => (
              <label key={outcome} className="mr-3 inline-flex items-center gap-1">
                <input type="radio" name="series-outcome" checked={state.outcome === outcome} onChange={() => onChange({ ...state, outcome })} />
                {label}
              </label>
            ))}
          </fieldset>
          <p className="mt-2 text-xs text-slate-700">{t("p8a.sx.total", { n: chosen.length, amount: money(back), kept: money(kept) })}</p>
        </>
      )}
      <div className="mt-3 flex gap-2">
        {chosen.length > 0 && (
          <button type="button" onClick={onConfirm} className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700">
            {t("p8a.sx.submit")}
          </button>
        )}
        <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-700">
          {t("p8a.cx.dont")}
        </button>
      </div>
    </div>
  );
}
