"use client";

import { PLAYER_PAGE, PLAYER_RECORD, PLAYER_PANEL, PLAYER_LINK } from "@/components/ui/player-surface";
import { PlayerHeading } from "@/components/ui/PlayerHeading";
import { readJson } from "@/lib/read-response";
import { holdBookingLink, withBookingPhone, withBookingManagement, bookingJsonHeaders } from "@/lib/booking-phone";
import { announce } from "@/components/ui/Announcer";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Booking, Court } from "@/lib/types";
import { hoursUntilSlot, todayISO } from "@/lib/time";
import { bookingShareText, downloadIcs, googleCalendarUrl, whatsappShareUrl } from "@/lib/booking-links";
import { CopyButton } from "@/components/ui/CopyButton";
import CheckInQr from "@/components/CheckInQr";
import { VenueArrival } from "@/components/VenueArrival";
import type { ArrivalVenue } from "@/lib/venue-arrival";
import { ChangeTime } from "@/components/ChangeTime";
import { BookAgain } from "@/components/BookAgain";
import { SeriesRenew } from "@/components/SeriesRenew";
import type { AccountBooking } from "@/lib/account-summary";
import EntryPass from "@/components/EntryPass";
import { CoachDifference, type CoachDifferenceItem } from "@/components/CoachDifference";
import { AddExtras } from "@/components/AddExtras";
import { BookingPayment, HoldNotice } from "@/components/BookingPayment";
import { WithdrawPeople } from "@/components/WithdrawPeople";
import { CantCome } from "@/components/CantCome";
import { MovedLesson } from "@/components/MovedLesson";
import type { MovedLessonOffer } from "@/lib/lesson-venue-moves";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { refundLines, refundStatusLine } from "@/lib/refund-text";
import { cancelDialogWords, cancelledPaidLine } from "@/lib/cancel-words";
import { bookingWhat } from "@/lib/booking-words";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { ButtonLink } from "@/components/ui/Button";
import type { CounterRefundStatus, CustomerCancelPreview } from "@/lib/counter-refunds";
import { CounterRefund } from "@/components/CounterRefund";
import { displayClockRange, money, region, shortDate } from "@/lib/region";
import VenueContact from "@/components/VenueContact";
import BookingHelp from "@/components/BookingHelp";
import type { VenueContact as VenueContactInfo } from "@/lib/venue-contact";
import { concessionWords } from "@/lib/concessions-shared";
import type { RefundStatus } from "@/lib/payments";
import { MyBookingsList, type BookingHistoryView } from "@/components/MyBookingsList";
import { OpponentPanel } from "@/components/Opponents";
import type { UserBookingRow } from "@/lib/store";
import Link from "next/link";
import { PlayerJourneyLinks } from "@/components/PlayerJourneyLinks";
import { signInHref } from "@/components/AuthNav";
import { deviceBookings, rememberBooking, type DeviceBooking } from "@/lib/device-bookings";
import { rememberedGuest } from "@/lib/guest-memory";
import type { MyBookingStart } from "@/lib/my-booking-view";

import type { VenueArrival as ArrivalGuidance } from "@/lib/venue-arrival";
import { replacementSearchPath } from "@/app/search/search-address";
import "@/lib/phrases/booking";
import { PaymentNote } from "@/components/PaymentNote";
import lazy from "next/dynamic";

// Parts only a signed-in customer's own bookings show: loaded when one is on the page, not with My Booking itself
// (tests/page-weight.test.ts). The family, make-up and waiting-list lists read their own data after the page opens.
const SeriesCancelControl = lazy(() => import("@/components/SeriesCancelControl").then((m) => m.SeriesCancelControl));
const WhoOwesYou = lazy(() => import("@/components/WhoOwesYou").then((m) => m.WhoOwesYou));
const FamilySessions = lazy(() => import("@/components/FamilySessions"), { ssr: false });
const MyMakeups = lazy(() => import("@/components/MyMakeups"), { ssr: false });
const MyWaitlist = lazy(() => import("@/components/MyWaitlist"), { ssr: false });

interface Result {
  booking: Booking;
  court: Court;
  venue: { name: string; area: string; address: string; lat?: number | null; lng?: number | null; arrival?: ArrivalGuidance | null; arrivalVenue?: ArrivalVenue; cancelCutoffHours: number; timeZone?: string; lateCancelKeep?: number | null; lateGiveBack?: boolean; strikeLimit?: number | null; lastDate?: string; contact?: VenueContactInfo | null; paymentNote?: string | null };
  payOnline?: boolean;
  /** On an unmanned resource: the door code or the counter, for the booking's whole time. */
  door?: { by: "code" | "counter"; partly: boolean } | null;
  /** Nobody is on the desk then and somebody taking part has not been shown round yet (ADR 0058). */
  inductionNeeded?: boolean;
  addons?: { name: string; quantity: number; unitPrice: number }[];
  /** Once paid: its receipt, or tax invoice. */
  receiptUrl?: string | null;
  /** Once played: where to rate the visit. */
  reviewUrl?: string | null;
  /** The share the venue takes online to hold it, while it is held and nothing is paid. */
  depositPercent?: number | null;
  /** Paid online and owed back, or refunded. */
  refunds?: RefundStatus[];
  /** Paid at the counter: owed back, partly settled, handed back, given as credit, or kept on its terms (lib/counter-refunds.ts). */
  counterRefund?: CounterRefundStatus | null;
  /** A dearer coach's difference on a paid lesson: owed, being paid, or paid. */
  coachDifferences?: CoachDifferenceItem[];
  /** A lesson the venue moved, while its customer may still cancel it with everything back (lib/lesson-venue-moves.ts). */
  movedLesson?: MovedLessonOffer | null;
  /** The open game on the booking, where there is one: its players pay their shares there. */
  openGameId?: number | null;
  /** Players in that game: with any, its time moves through the game, which asks them (lib/game-moves.ts). */
  openGamePlayers?: number;
  /** What it is (FAM-10): a class place's class, a lesson's coach. */
  classTitle?: string | null;
  coachName?: string | null;
  /** This booking's own signed link (lib/booking-access.ts): put in the address once it is found. */
  link?: string;
  /** The roles supervising it, where the activity asks for somebody on shift: the role, never the person (lib/rosters.ts). */
  supervisedBy?: { key: string; name: string }[];
  /** A week of a weekly booking: which of how many (lib/my-booking-view.ts). */
  seriesWeek?: { week: number; of: number } | null;
}

/** The customer dictionary's words for the roles a venue starts with; a role of its own is shown as the venue named it. */
const ROLE_WORDS = { range_officer: "sv1.role.range_officer", lifeguard: "sv1.role.lifeguard", instructor: "sv1.role.instructor" } as const;

/**
 * My Booking in the browser, from what the server drew it with (./page.tsx, lib/my-booking-view.ts `myBookingStart`):
 * who is signed in and the account's bookings, and the booking itself where the request proved the page may show it.
 * Everything after (a lookup by code and phone, a listed booking opened, every action) is asked from here as before.
 */
export default function MyBookingClient({ start }: { start: MyBookingStart }) {
  const t = useT();
  const [code, setCode] = useState(start.found?.booking.code ?? start.code ?? "");
  // The booking's number, once it is found (typed, or answered with it): every action after sends it. Never in the address.
  const [phone, setPhone] = useState(start.found?.booking.phone ?? "");
  const [result, setResult] = useState<Result | null>(start.found);
  const [managementToken, setManagementToken] = useState<string | null>(null);
  // The link the page was opened by goes with every request about this booking, from each part of the page (S38). Held in
  // a layout effect, as the address's link is read below: both run before any part of the page asks for its own state on
  // being drawn (the extras, a class place's make-ups), so none asks without it.
  useLayoutEffect(() => {
    holdBookingLink(managementToken);
    return () => holdBookingLink(null);
  }, [managementToken]);
  const [recovery, setRecovery] = useState<{ code: string; phone: string; venue: { name: string; contact: VenueContactInfo | null } | null } | null>(null);
  const [recoverySent, setRecoverySent] = useState(false);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  // Signed in: asking for it on the account by the number the account has checked (lib/booking-recovery.ts), and why not.
  const [claimRefused, setClaimRefused] = useState<string | null>(null);
  // Signed in: the account's bookings, listed so nobody types a code (null signed out), read with the page.
  const [mine, setMine] = useState<AccountBooking[] | null>(start.mine);
  useEffect(() => { setMine(start.mine); }, [start.mine]);
  async function refreshMine() {
    try {
      const res = await fetch("/api/my/bookings", { cache: "no-store" });
      if (!res.ok) return;
      const data = await readJson(res);
      if (Array.isArray(data?.bookings)) setMine(data.bookings);
    } catch {
      // A successful mutation is still confirmed; reload to retry the list read.
    }
  }
  const [seriesOpen, setSeriesOpen] = useState(false);
  const [seriesNotice, setSeriesNotice] = useState<string | null>(null);
  const signedIn = start.signedIn;
  const [historyView, setHistoryView] = useState<BookingHistoryView>({ open: false, showAll: false });
  // The bookings this device made or opened, each by its own link (lib/device-bookings.ts): listed signed out, and signed in
  // where the account does not hold them yet (S71), each with a way to add it.
  const [onDevice, setOnDevice] = useState<DeviceBooking[]>([]);
  // Adding one of them to the account by its own link: which is being added, and what the last attempt said.
  const [adding, setAdding] = useState<string | null>(null);
  const [addNotice, setAddNotice] = useState<{ code: string; text: string; refused: boolean } | null>(null);
  // A link that opened nothing: said as the lookup by link says it.
  // Refused with no code of its own, the address held a link that opened nothing (forged, cut short, another booking's): said
  // as such, since nothing was typed to check, and the same for every such link (lib/my-booking-view.ts).
  const [error, setError] = useState<string | null>(() =>
    start.refused ? (start.refused.code ? translateError(t, start.refused) : null) || t("mine.linkInvalid") : null
  );
  /** What the venue kept of a late cancellation just made. */
  const [kept, setKept] = useState<number | null>(null);
  // What the cancellation just made said of the money (how each part goes back), for the booking's total.
  const [justCancelled, setJustCancelled] = useState<{ how: string }[]>([]);
  /** How money paid online for it is going back. */
  const [refunded, setRefunded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  /** Why cancelling online is refused, said by the cancel button with the venue's number instead of a confirm. */
  const [cancelRefused, setCancelRefused] = useState<string | null>(null);
  // The door code for an unmanned court, once asked for.
  const [door, setDoor] = useState<{
    accessCode: string;
    until: string;
    emergencyPhone: string | null;
    emergencyInfo: string | null;
    presentNow: number;
  } | null>(null);
  const [doorError, setDoorError] = useState<string | null>(null);
  // Opened from the "your weekly booking ends" email (lib/series-renewal.ts): its renewal starts unfolded.
  const [renewAsked] = useState(start.renew);
  const [changing, setChanging] = useState(false);
  const [changed, setChanged] = useState<string | null>(null);
  const [confirmDialog, ask] = useConfirm();
  // The phone goes with each request in its header, never in the address (lib/booking-phone.ts, B152).
  const optionsUrl = useCallback((date: string) => `/api/bookings/reschedule?code=${encodeURIComponent(code)}&date=${date}`, [code]);

  /**
   * Find the booking by its code and phone, typed or from the account's list
   * (one opened by its signed link came drawn with the page). Found, the
   * address becomes its link (lib/booking-access.ts), so a refresh or the
   * Back button opens it again, drawn on the server; the phone is never in the
   * address.
   */
  const open = useCallback(
    async (by: { code: string; phone: string }, address: "replace" | "push" | "keep" = "replace") => {
      setBusy(true);
      setError(null);
      setResult(null);
      setManagementToken(null);
      // A lookup by code and phone proves nothing by a link held for another booking.
      holdBookingLink(null);
      setRecovery(null);
      setRecoverySent(false);
      setClaimRefused(null);
      setKept(null);
      setRefunded([]);
      setJustCancelled([]);
      setCancelRefused(null);
      try {
        const res = await fetch(`/api/bookings?code=${encodeURIComponent(by.code)}`, withBookingPhone(by.phone));
        const data = await readJson(res);
        if (!res.ok) throw new Error(translateError(t, data) || t("mine.lookupFailed"));
        if (data.recoveryRequired === true) {
          setRecovery({ code: data.code, phone: by.phone, venue: data.venue ?? null });
          return;
        }
        setResult(data);
        // The code as it is, whatever was typed (lib/booking-code.ts): every action after uses it.
        if (typeof data.booking?.code === "string") setCode(data.booking.code);
        if (typeof data.link === "string" && data.booking?.date && !signedIn)
          rememberBooking({ code: data.booking.code, date: data.booking.date, link: data.link, venue: data.venue?.name });
        if (typeof data.link === "string" && address !== "keep") {
          try {
            // Opened from the account's list: a page of its own in the history, so Back returns to the list (the popstate
            // handler below), never off My Booking. Only the code goes in the entry's state, never the phone.
            if (address === "push") window.history.pushState({ myBookingListed: data.booking.code }, "", data.link);
            else window.history.replaceState(null, "", data.link);
          } catch {
            // An address that cannot be changed (a preview frame): the page works without it.
          }
        }
        setDoor(null);
        setDoorError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : t("mine.lookupFailed"));
      } finally {
        setBusy(false);
      }
    },
    [t, signedIn]
  );

  // The bookings this device knows (kept in this browser only, so read here, after the page is drawn); signed out, the number
  // it last booked with too, so nothing is typed twice.
  useEffect(() => {
    setOnDevice(deviceBookings(todayISO()));
    if (signedIn) return;
    const guest = rememberedGuest();
    if (guest) setPhone((v) => v || guest.phone);
  }, [signedIn]);

  // Opened by its own link: kept on this device by that link, as a lookup keeps it, so it is offered here again. The link
  // is the address's own: the page was sent none. Held at once, before the parts of the page ask for their own state.
  useLayoutEffect(() => {
    const found = start.found;
    if (start.via !== "link" || !found) return;
    const token = new URLSearchParams(window.location.search).get("t");
    if (token) holdBookingLink(token);
    if (token) setManagementToken(token);
    if (token)
      rememberBooking({
        code: found.booking.code,
        date: found.booking.date,
        link: `/my-booking?code=${encodeURIComponent(found.booking.code)}&t=${encodeURIComponent(token)}`,
        venue: found.venue.name,
      });
  }, [start]);

  /** One of the account's bookings opened here, as a lookup by its own code and number would; a step of its own in the history. */
  function openListed(listed: UserBookingRow) {
    setCode(listed.code);
    setPhone(listed.phone);
    void open({ code: listed.code, phone: listed.phone }, "push");
    window.scrollTo?.({ top: 0 });
  }

  /** The account's list shown again, nothing of the booking left on the page. */
  const showList = useCallback(() => {
    setSeriesOpen(false);
    setResult(null);
    setRecovery(null);
    setManagementToken(null);
    setError(null);
    setKept(null);
    setRefunded([]);
    setJustCancelled([]);
    setCancelRefused(null);
  }, []);

  /** Back from one booking to the account's list: the browser's Back where the list opened it, so the two agree. */
  function backToList() {
    showList();
    try {
      if ((window.history.state as { myBookingListed?: string } | null)?.myBookingListed) window.history.back();
      else window.history.replaceState(null, "", "/my-booking");
    } catch {
      // An address that cannot be changed: the list shows all the same.
    }
  }

  // The browser's Back and Forward between the list and a booking opened from it: back to the list, or that booking again
  // (found by its code in the account's list, which has its number: no phone is kept in the history).
  const mineRef = useRef(mine);
  mineRef.current = mine;
  useEffect(() => {
    if (!signedIn) return;
    const onPop = (e: PopStateEvent) => {
      const listed = (e.state as { myBookingListed?: string } | null)?.myBookingListed;
      const row = listed ? mineRef.current?.find((m) => m.code === listed) : undefined;
      if (row) {
        setCode(row.code);
        setPhone(row.phone);
        void open({ code: row.code, phone: row.phone }, "keep");
        return;
      }
      if (window.location.pathname === "/my-booking" && !new URLSearchParams(window.location.search).get("code")) showList();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [signedIn, open, showList]);

  // Signing in comes back to this page as it is now (the booking open, by its link), as the header's link does.
  const [signIn, setSignIn] = useState("/login?next=%2Fmy-booking");
  useEffect(() => {
    setSignIn(signInHref(window.location.pathname, window.location.search));
  }, [result]);

  async function requestRecovery() {
    if (!recovery) return;
    setRecoveryBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/bookings/recover", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: recovery.code, phone: recovery.phone }),
      });
      if (!res.ok) throw new Error(translateError(t, await readJson(res)) || t("mine.lookupFailed"));
      setRecoverySent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("mine.lookupFailed"));
    } finally { setRecoveryBusy(false); }
  }

  /**
   * Signed in: put a booking on the account by its own signed link (S71), which this device holds or the page was opened by;
   * sent in the request's body only. Then the account's list is read again, which now holds it.
   */
  async function addByLink(bookingCode: string, token: string) {
    setAdding(bookingCode);
    setAddNotice(null);
    try {
      const res = await fetch("/api/bookings/claim", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: bookingCode, token }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        const text = (res.status === 429 && translateError(t, data)) || t("mine.claimRefused");
        setAddNotice({ code: bookingCode, text, refused: true });
        announce(text);
        return;
      }
      await refreshMine();
      setAddNotice({ code: bookingCode, text: t("mine.addedToAccount"), refused: false });
      announce(t("mine.addedToAccount"));
    } catch {
      setAddNotice({ code: bookingCode, text: t("mine.claimRefused"), refused: true });
    } finally { setAdding(null); }
  }

  /** Signed in: put the booking on the account by the number it has checked, then open it as the account's. */
  async function claimRecovered() {
    if (!recovery) return;
    setRecoveryBusy(true);
    setClaimRefused(null);
    try {
      const res = await fetch("/api/bookings/claim", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: recovery.code }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        setClaimRefused(translateError(t, data) || t("mine.claimRefused"));
        return;
      }
      await open({ code: recovery.code, phone: recovery.phone });
    } catch {
      setClaimRefused(t("mine.claimRefused"));
    } finally { setRecoveryBusy(false); }
  }

  async function lookup(e: React.FormEvent) {
    e.preventDefault();
    await open({ code, phone });
  }

  /**
   * Ask to be let in. This is a POST because it is not a read: the venue
   * writes down that the code was given out, and it counts as arriving.
   */
  async function getDoorCode() {
    setDoorError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/access", {
        method: "POST",
        headers: bookingJsonHeaders(),
        body: JSON.stringify({ code, phone }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("door.failed"));
      setDoor({
        accessCode: data.accessCode,
        until: data.until,
        emergencyPhone: data.emergencyPhone,
        emergencyInfo: data.emergencyInfo,
        presentNow: data.presentNow,
      });
      announce(`${data.accessCode}. ${t("door.yoursUntil", { time: data.until })}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : t("door.failed");
      setDoorError(message);
      announce(message);
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!result) return;
    const { booking: bk, venue } = result;
    // With no late cancelling for a share back, giving the court back where the venue allows it: all of it kept (lib/cancel-policy.ts).
    const giveBack = (venue.lateCancelKeep ?? null) === null && venue.lateGiveBack === true;
    const keep = venue.lateCancelKeep ?? (giveBack ? 100 : null);
    const late =
      keep !== null && hoursUntilSlot(bk.date, bk.startHour, venue.timeZone ?? region().timeZone) < venue.cancelCutoffHours;
    const askLate = late && keep > 0 && bk.paymentStatus === "paid" && bk.totalPrice > 0;
    // Late and unpaid: no fee, but a strike against the number, where the venue counts them.
    const strike = late && bk.paymentStatus !== "paid" && venue.strikeLimit != null;
    // What cancelling gives back and keeps, by the figures the cancellation itself uses, said before they confirm.
    let preview: CustomerCancelPreview | null = null;
    // Refused (past the cutoff with no late cancelling, started, arrived): said with the venue's number, never asked as a confirm
    // the cancellation would then refuse (lib/store.ts `customerCancelCheck`).
    let refused: string | null = null;
    try {
      const seen = await fetch("/api/bookings/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, phone, token: managementToken, preview: true }),
      });
      if (seen.ok) preview = ((await readJson(seen)) as { preview?: CustomerCancelPreview }).preview ?? null;
      else if (seen.status < 500) refused = translateError(t, await readJson(seen)) || t("mine.cancelFailed");
    } catch {
      // The plain question instead.
    }
    if (refused) {
      setCancelRefused(refused);
      announce(refused);
      return;
    }
    setCancelRefused(null);
    // Asked in a dialog that says where the money (or the pass entry) goes and the open game it calls off (FAM-07, PLY-06).
    const words = cancelDialogWords(t, { preview, strike, giveBack, askLate, keepPercent: keep, venue: venue.name });
    const yes = await ask({
      title: words.title,
      body: (
        <div className="space-y-2" data-testid="cancel-consequences">
          {words.body.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      ),
      confirmLabel: words.confirmLabel,
      cancelLabel: words.cancelLabel,
      tone: "danger",
    });
    if (!yes) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/bookings/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, phone, token: managementToken }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("mine.cancelFailed"));
      setResult({ ...result, booking: data.booking,
        counterRefund: data.counterRefund ?? null,
        refunds: data.refundStatuses ?? [],
      });
      setKept(data.kept ?? null);
      const lines = refundLines(t, data.refunds);
      setRefunded(refundLines(t, (data.refunds ?? []).filter((r: { how: string }) => r.how === "counter" ? !data.counterRefund : r.how === "credit" || !data.refundStatuses?.length)));
      setJustCancelled(data.refunds ?? []);
      // What the booking now shows, said as one: cancelled, what was kept, what goes back (a refusal is an alert above).
      const kept = typeof data.kept === "number" && data.kept > 0 ? t(data.kept >= bk.totalPrice ? "u8.keptAll" : "mine.lateCancelDone", { kept: money(data.kept) }) : t("mine.cancelled");
      announce([kept, ...lines].join(" "));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("mine.cancelFailed"));
    } finally {
      setBusy(false);
    }
  }

  const b = result?.booking;
  const zone = result?.venue.timeZone ?? region().timeZone;
  // Started, or over (opened from the history list): nothing to change or cancel online, so neither is offered.
  const begun = !!b && hoursUntilSlot(b.date, b.startHour, zone) <= 0;
  const over = !!b && hoursUntilSlot(b.date, b.endHour, zone) <= 0;
  // Checked in (at the desk or by their own tap): moving it and cancelling it online are refused (RESCHEDULE_CHECKED_IN,
  // CANCEL_AFTER_ARRIVAL), so neither is offered; staff decide.
  const arrived = !!b?.checkedInAt;
  const frozen = begun || arrived;
  // The private ledger belongs to the signed-in booker, never to a holder of a booking link alone.
  const ownBooking = signedIn && b ? mine?.find(row => row.id === b.id && row.code === b.code) : undefined;
  // Signed in: what this device holds by its own link that the account does not (S71).
  const sameCode = (a: string, c: string) => a.toUpperCase() === c.toUpperCase();
  const notOnAccount = signedIn ? onDevice.filter((d) => !(mine ?? []).some((m) => sameCode(m.code, d.code))) : [];
  const tokenOf = (link: string) => new URLSearchParams(link.split("?")[1] ?? "").get("t");
  const deviceSection = notOnAccount.length > 0 || (addNotice && !addNotice.refused) ? (
    <section className={`${PLAYER_PANEL} p-4`} data-testid="device-bookings-signed-in">
      <h2 className="text-sm font-semibold text-slate-800">{t("mine.onDeviceNotOnAccount")}</h2>
      <p className="mt-0.5 text-xs text-slate-600">{t("mine.onDeviceNote")}</p>
      <ul className="mt-2 divide-y divide-slate-100 text-sm">
        {notOnAccount.map((d) => {
          const token = tokenOf(d.link);
          return (
            <li key={d.code} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <a href={d.link} className="flex min-h-10 pointer-coarse:min-h-11 min-w-0 flex-1 items-center justify-between gap-2 text-brand-700 hover:underline">
                <span>
                  {shortDate(d.date, t.locale, true)}
                  {d.venue ? ` · ${d.venue}` : ""}
                </span>
                <span className="font-mono text-xs text-slate-600">{d.code}</span>
              </a>
              {token && (
                <button type="button" disabled={adding !== null} onClick={() => void addByLink(d.code, token)}
                  className="min-h-11 rounded-lg border border-brand-600 px-3 text-sm font-semibold text-brand-700 disabled:opacity-50">
                  {adding === d.code ? t("auth.working") : t("mine.addToAccount")}
                </button>
              )}
              {addNotice?.code === d.code && addNotice.refused && <p role="alert" className="basis-full text-sm text-red-700">{addNotice.text}</p>}
            </li>
          );
        })}
      </ul>
      {addNotice && !addNotice.refused && <p role="status" className="mt-1 text-sm font-medium text-emerald-700">{addNotice.text}</p>}
    </section>
  ) : null;

  return (
    <div className={`mx-auto ${signedIn && !result ? "max-w-3xl" : "max-w-lg"} ${PLAYER_PAGE}`}>
      <PlayerHeading title={t("mine.title")} description={signedIn ? t("mine.signedInIntro") : result ? undefined : t("mine.intro")} />

      {confirmDialog}
      {signedIn && !result && seriesNotice && <p role="status" className="rounded-lg border border-line bg-surface p-3 text-sm">{seriesNotice}</p>}
      {/* Signed in and looking at one booking: the way back to all of them. */}
      {signedIn && result && (
        <button type="button" onClick={backToList} className={PLAYER_LINK}>
          ← {t("mine.allMine")}
        </button>
      )}
      {/* Bookings first; restricted guardian and pending reservation actions follow. */}
      {signedIn && !result && mine && <MyBookingsList t={t} bookings={mine} onOpen={openListed} history={historyView} onHistoryChange={setHistoryView} aside={deviceSection} />}
      {signedIn && !result && <EntryPass />}
      {signedIn && !result && <FamilySessions />}
      {signedIn && !result && <MyWaitlist />}
      {signedIn && !result && <MyMakeups onBooked={() => void refreshMine()} />}
      {signedIn === false && !result && onDevice.length > 0 && (
        <section className={`${PLAYER_PANEL} p-4`} data-testid="device-bookings">
          <h2 className="text-sm font-semibold text-slate-800">{t("mine.onDevice")}</h2>
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {onDevice.map((b) => (
              <li key={b.code}>
                <a href={b.link} className="flex min-h-10 pointer-coarse:min-h-11 items-center justify-between gap-2 py-1.5 text-brand-700 hover:underline">
                  <span>
                    {shortDate(b.date, t.locale, true)}
                    {b.venue ? ` · ${b.venue}` : ""}
                  </span>
                  <span className="font-mono text-xs text-slate-600">{b.code}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {signedIn === false && (
        <p className="text-sm text-slate-600" data-testid="my-bookings-sign-in">
          {t("mine.signInPrompt")}{" "}
          <Link href={signIn} className="font-medium text-brand-700 underline">
            {t("nav.signIn")}
          </Link>
        </p>
      )}

      {/* The account is known with the page, so the form never flashes up before the list. Once a booking is shown (from
          its link, or found), the form folds away under it: one way to look up another, not a second screen to read. */}
      {(signedIn || result) ? (
        !(signedIn && result) && (
          <details className={`${PLAYER_PANEL} px-4 py-2`}>
            <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium text-slate-700" data-testid="my-booking-find">{t("mine.findByCode")}</summary>
            <div className="pb-2 pt-1">
            <form
              onSubmit={lookup}
              className={`${PLAYER_RECORD} space-y-4 sm:p-5`}
            >
              <label className="block text-sm font-medium text-slate-700">
                {t("mine.code")}
                <input
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="MS-XXXXXX"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono tracking-wider focus:border-brand-500 focus:outline-none"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                {t("mine.phone")}
                <input
                  required
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={t("auth.phonePlaceholder")}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 focus:border-brand-500 focus:outline-none"
                />
              </label>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-brand-600 py-2.5 font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                {busy ? t("auth.working") : t("mine.find")}
              </button>
            </form>
            </div>
          </details>
        )
      ) : (
        <form
          onSubmit={lookup}
          className={`${PLAYER_RECORD} space-y-4 sm:p-5`}
        >
          <label className="block text-sm font-medium text-slate-700">
            {t("mine.code")}
            <input
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="MS-XXXXXX"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono tracking-wider focus:border-brand-500 focus:outline-none"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            {t("mine.phone")}
            <input
              required
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={t("auth.phonePlaceholder")}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 focus:border-brand-500 focus:outline-none"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-brand-600 py-2.5 font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {busy ? t("auth.working") : t("mine.find")}
          </button>
        </form>
      )}

      {signedIn && !result && <PlayerJourneyLinks page="booking" knownSignedIn={signedIn} />}
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
          {result && <VenueContact t={t} venue={result.venue.name} contact={result.venue.contact} code={result.booking.code} className="mt-1 text-xs text-red-800" />}
        </div>
      )}

      {recovery && !result && (
        <section className="rounded-xl border border-brand-200 bg-white p-4 space-y-3" aria-label={t("mine.recoveryTitle")}>
          <h2 className="font-semibold">{t("mine.recoveryTitle")}</h2>
          <p className="font-mono text-sm">{recovery.code}</p>
          <p className="text-sm text-slate-700">{t("mine.recoveryNote")}</p>
          {recoverySent ? <p role="status" className="text-sm text-slate-700">{t("mine.recoverySent")}</p> :
            <button type="button" disabled={recoveryBusy} onClick={() => void requestRecovery()} className="min-h-11 rounded-lg bg-brand-600 px-4 font-semibold text-white disabled:opacity-50">{t("mine.recoverySend")}</button>}
          {signedIn && (
            <div className="space-y-1">
              <button type="button" disabled={recoveryBusy} onClick={() => void claimRecovered()} className="min-h-11 rounded-lg border border-brand-600 px-4 font-semibold text-brand-700 disabled:opacity-50">{t("mine.claimButton")}</button>
              <p className="text-xs text-slate-600">{t("mine.claimNote")}</p>
              {claimRefused && <p role="alert" className="text-sm text-red-700">{claimRefused}</p>}
            </div>
          )}
          {recovery.venue && <VenueContact t={t} venue={recovery.venue.name} contact={recovery.venue.contact} code={recovery.code} className="text-sm" />}
        </section>
      )}

      {result && b && (
        <div className={`${PLAYER_RECORD} sm:p-5`}>
          <div className="flex items-center justify-between">
            <div className="font-mono text-lg font-bold text-brand-700">{b.code}</div>
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                b.status === "confirmed"
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {b.status === "confirmed"
                ? b.holdUntil && b.paymentStatus === "unpaid"
                  ? t("hold.pill")
                  : t("mine.confirmed")
                : t("mine.cancelled")}
            </span>
          </div>
          {/* Signed in, opened by its own link and not on the account: added to it by that link (S71). */}
          {signedIn && managementToken && !ownBooking && b.status === "confirmed" && (
            <div className="mt-3" data-testid="add-to-account">
              <button type="button" disabled={adding !== null} onClick={() => void addByLink(b.code, managementToken)}
                className="min-h-11 rounded-lg border border-brand-600 px-4 text-sm font-semibold text-brand-700 disabled:opacity-50">
                {adding === b.code ? t("auth.working") : t("mine.addToAccount")}
              </button>
              {addNotice?.code === b.code && addNotice.refused && <p role="alert" className="mt-1 text-sm text-red-700">{addNotice.text}</p>}
            </div>
          )}
          {addNotice?.code === b.code && !addNotice.refused && <p role="status" className="mt-3 text-sm font-medium text-emerald-700">{addNotice.text}</p>}
          {b.status === "cancelled" && kept !== null && kept > 0 && (
            <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
              {/* All of what was paid kept (a court given back late): nothing goes back, and it says so. */}
              {t(kept >= b.totalPrice ? "u8.keptAll" : "mine.lateCancelDone", { kept: money(kept) })}
            </p>
          )}
          {/* A class place given up for this session (lib/class-place-releases.ts): taken back from here while nobody has been offered
              it, or why not; nothing is shown for any other cancellation (components/CantCome.tsx). */}
          {b.status === "cancelled" && b.classId !== null && changed && (
            <p role="status" className="mt-3 text-sm font-medium text-brand-700">
              {changed}
            </p>
          )}
          {b.status === "cancelled" && b.classId !== null && (
            <CantCome
              key={`${code}:${b.status}`}
              source={{ code, phone }}
              who={b.participantName ?? null}
              onDone={async (message) => {
                setChanged(message);
                const res = await fetch(`/api/bookings?code=${encodeURIComponent(code)}`, withBookingManagement(phone, managementToken));
                if (res.ok) setResult(await readJson(res));
              }}
            />
          )}
          {b.status === "cancelled" &&
            refunded.map((line) => (
              <p key={line} className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                {line}
              </p>
            ))}
          {(result.refunds ?? []).map((r) => {
              const line = refundStatusLine(t, r);
              return (
                <p
                  key={r.paymentId}
                  className={`mt-3 rounded-lg border px-3 py-2 text-sm ${line.late ? "border-amber-300 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}
                >
                  {line.text}
                </p>
              );
            })}
          {/* Paid at the counter: where that money stands, every time the booking is opened, from the venue's own records. */}
          {result.counterRefund && (
            <CounterRefund t={t} status={result.counterRefund} venue={result.venue.name} contact={result.venue.contact} code={b.code} />
          )}
          {b.releasedUnpaid && (
            <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">{t("hold.released")}</p>
          )}
          {/* Held until paid online: until when, in the reader's language (components/BookingPayment.tsx). */}
          <HoldNotice booking={b} timeZone={result.venue.timeZone} />
          {b.status === "confirmed" && (
            <div data-testid="booking-pay-section">
              {(b.depositPaid ?? 0) > 0 && b.paymentStatus === "unpaid" && (
                <p className="mt-3 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-900">
                  {t("mine.depositPaid", {
                    amount: b.depositPaid!.toFixed(2),
                    rest: (Math.round((b.totalPrice - (b.sharesPaid ?? 0)) * 100) / 100).toFixed(2),
                  })}
                </p>
              )}
              {(b.counterPart ?? 0) > 0 && b.paymentStatus === "unpaid" && (
                <p className="mt-3 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-900" data-testid="counter-part">
                  {t("mine.counterPart", {
                    amount: b.counterPart!.toFixed(2),
                    rest: (Math.round((b.totalPrice - (b.sharesPaid ?? 0)) * 100) / 100).toFixed(2),
                  })}
                </p>
              )}
              {/* Pay online, or split the cost, first while it is still to pay (and above all while it is held): the same as the
                  account page offers (components/BookingPayment.tsx), which shows nothing once it is paid or not payable online. */}
              <BookingPayment
                booking={b}
                phone={phone}
                payOnline={!!result.payOnline}
                depositPercent={result.depositPercent ?? null}
                venueName={result.venue.name}
                openGameId={result.openGameId ?? null}
              />
            </div>
          )}
          <dl className="mt-4 space-y-1.5 text-sm">
            {[
              [t("mine.venue"), `${result.venue.name} (${result.venue.area})`],
              [t("mine.address"), result.venue.address],
              // What it is: the class and its room, the lesson with its coach, or the court (FAM-10).
              [result.classTitle || result.coachName ? t("bw.what") : t("mine.court"), bookingWhat(t, { ...b, courtName: result.court.name, classTitle: result.classTitle ?? null, coachName: result.coachName ?? null })],
              ...((b.players ?? 1) > 1 ? [[t("done.players"), String(b.players)]] : []),
              [t("mine.date"), result.seriesWeek ? `${shortDate(b.date, t.locale, true)} · ${t("mine.seriesWeek", { n: result.seriesWeek.week, of: result.seriesWeek.of })}` : shortDate(b.date, t.locale, true)],
              [t("mine.time"), displayClockRange(b.startHour * 60, b.endHour * 60)],
              // Who takes part, where the booking is for somebody else (a child; ADR 0023).
              [t("mine.bookedBy"), b.participantName ? `${b.name} · ${t("guard.forLine", { name: b.participantName })}` : b.name],
              ...(result.supervisedBy?.length
                ? [[t("sv1.supervisedBy"), result.supervisedBy.map((r) => (r.key in ROLE_WORDS ? t(ROLE_WORDS[r.key as keyof typeof ROLE_WORDS]) : r.name)).join(", ")]]
                : []),
              ...(result.addons?.length
                ? [[t("done.extras"), result.addons.map((a) => `${a.quantity} × ${a.name} (${money(a.unitPrice)})`).join(", ")]]
                : []),
              [
                t("mine.total"),
                b.totalPrice === 0
                  ? t("price.free")
                  : b.holdUntil && b.paymentStatus === "unpaid"
                    ? t("hold.total", { amount: b.totalPrice })
                    : b.paymentStatus === "paid" && b.status === "cancelled"
                      ? cancelledPaidLine(t, b.totalPrice, { refunds: result.refunds ?? [], justCancelled: justCancelled as never, kept, counter: result.counterRefund })
                    : b.paymentStatus === "paid"
                  ? b.paidOnline
                    ? `${t("mine.paid", { amount: b.totalPrice })} · ${t("pay.paidOnline")}`
                    : b.paidVia === "pass" || b.paidVia === "credit"
                      ? `${t("mine.paid", { amount: b.totalPrice })} · ${t(b.paidVia === "pass" ? "bw.paid.pass" : "bw.paid.credit")}`
                      : t("mine.paid", { amount: b.totalPrice })
                  // Cancelled and never paid: nothing is owed, so no "pay at counter" (B307).
                  : b.status === "cancelled"
                    ? t("mine.nothingOwed")
                    : t("mine.unpaid", { amount: b.totalPrice }),
              ],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4">
                <dt className="shrink-0 text-slate-500">{label}</dt>
                <dd className="text-right font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          {/* Still to pay at the counter: how, in the venue's own words, the money going to it directly (B316). */}
          {b.status === "confirmed" && b.paymentStatus !== "paid" && b.totalPrice > 0 && !b.holdUntil && (
            <PaymentNote t={t} venue={result.venue.name} note={result.venue.paymentNote} className="mt-3" />
          )}
          {b.status === "confirmed" && <VenueArrival venue={{ ...result.venue, ...result.venue.arrivalVenue }}
            entryAvailable={result.court.unmanned || !!b.checkInToken || !!b.checkedInAt} />}
          {/* Need help? The venue first: its number, for whatever here says to call it (audit R8 X2-10), and its cancellation terms;
              then reporting a problem to the platform's operator (components/BookingHelp.tsx, lib/support.ts). */}
          <BookingHelp
            t={t}
            venue={result.venue.name}
            contact={result.venue.contact}
            code={b.code}
            terms={
              b.status === "confirmed"
                ? { cutoffHours: result.venue.cancelCutoffHours, lateKeep: result.venue.lateCancelKeep ?? null, giveBack: !!result.venue.lateGiveBack }
                : null
            }
          />
          {result.receiptUrl && (
            <a href={result.receiptUrl} target="_blank" rel="noopener" className="mt-3 inline-block text-sm font-semibold text-brand-700 underline">
              {t("mine.receipt")}
            </a>
          )}
          {result.reviewUrl && (
            <a href={result.reviewUrl} className="mt-3 ml-4 inline-block text-sm font-semibold text-brand-700 underline">
              ★ {t("review.rate")}
            </a>
          )}
          {b.status === "cancelled" && b.classId === null && !b.coachId && !result.coachName &&
            hoursUntilSlot(b.date, b.startHour, result.venue.timeZone ?? region().timeZone) > 0 && (
              <div className="mt-4 rounded-xl border border-slate-200 p-3">
                <Link href={replacementSearchPath(b, result.venue.area)} className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline">
                  {t("plan.replacement")}
                </Link>
                <p className="text-sm text-slate-600">{t("plan.replacementTerms")}</p>
              </div>
            )}
          {/* Book again: for what was played or given up, not for a booking still to come. */}
          {b.classId === null && (b.status === "cancelled" || over) && (
            <div className="mt-3">
              <BookAgain code={b.code} phone={phone} />
            </div>
          )}
          {ownBooking?.whoOwes && (ownBooking.whoOwes.list || b.status === "confirmed") && (
            <WhoOwesYou key={b.id} bookingId={b.id} initial={ownBooking.whoOwes} />
          )}
          {/* A weekly booking ending soon: renewed in one step, as a new weekly booking (components/SeriesRenew.tsx). */}
          {b.seriesCode && b.classId === null && b.status === "confirmed" && (
            <SeriesRenew key={b.code} code={b.code} phone={phone} signedIn={signedIn} open={renewAsked} timeZone={result.venue.timeZone} />
          )}
          {/* One of the account's own courts still to come: a tap from finding players or inviting a group (lib/roll-call.ts). */}
          {signedIn && b.status === "confirmed" && !b.classId && !b.participantId && (mine ?? []).some((m) => m.code === b.code) && (
            <Link href={result.openGameId ? `/games/mine?game=${result.openGameId}` : `/games/host?booking=${encodeURIComponent(b.code)}`} className="mt-3 inline-block text-sm font-semibold text-brand-700 underline" data-testid={result.openGameId ? "manage-booking-game" : "find-players"}>
              👥 {t(result.openGameId ? "bw.manageGame" : "done.findPlayers")}
            </Link>
          )}
          {/* One of the account's own team-sport pitches still to come: look for an opposing team (components/Opponents.tsx). */}
          {signedIn && b.status === "confirmed" && !b.classId && !b.participantId && (mine ?? []).some((m) => m.code === b.code) && (
            <OpponentPanel key={`opp-${b.code}`} code={b.code} sport={b.sport} />
          )}
          {b.status === "confirmed" && (
            <>
              {(result.coachDifferences ?? []).length > 0 && (
                <CoachDifference items={result.coachDifferences!} source={{ code, phone }} payOnline={!!result.payOnline} />
              )}
              {/* Equipment hire and other extras added after booking, until it starts (components/AddExtras.tsx). */}
              <AddExtras key={`extras-${b.code}`} source={{ code: b.code, phone }} />
              {result.movedLesson && (
                <MovedLesson
                  offer={result.movedLesson}
                  zone={result.venue.timeZone ?? region().timeZone}
                  cancel={() =>
                    fetch("/api/bookings/cancel-moved", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, phone, token: managementToken }) })
                  }
                  onCancelled={(booking, refunds) => {
                    setResult({ ...result, booking, movedLesson: null });
                    const lines = refundLines(t, refunds);
                    setRefunded(lines);
                    announce([t("clsb.moved.done"), ...lines].join(" "));
                  }}
                />
              )}
              {b.concessionName && b.concessionCheck !== "refused" && (
                <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  {t(b.concessionCheck === "seen" ? "mine.concessionSeen" : "mine.concession", {
                    name: concessionWords(t, { name: b.concessionName, preset: b.concessionPreset }).name,
                    amount: money(b.concessionOff ?? 0),
                  })}
                </p>
              )}
              <div id="booking-entry" className="scroll-mt-24">
              {result.court.unmanned && result.door?.by === "counter" ? (
                <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700" data-testid="door-counter">
                  {t(result.door.partly ? "door.counterStays" : "door.counter")}
                </p>
              ) : result.court.unmanned ? (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                  <p className="text-sm font-semibold text-amber-900">
                    {t("door.nobodyOn", { court: result.court.name })}
                  </p>
                  <p className="mt-0.5 text-xs text-amber-800">
                    {t("door.hint")}
                  </p>
                  {result.door?.partly && (
                    <p className="mt-1 text-xs text-amber-800" data-testid="door-partly">
                      {t("door.partly")}
                    </p>
                  )}
                  {result.inductionNeeded && (
                    <p className="mt-2 rounded-lg bg-white px-3 py-2 text-xs font-medium text-amber-900" data-testid="door-induction">
                      {t("fx9.door.induction")}
                    </p>
                  )}
                  {door ? (
                    <div className="mt-3 rounded-lg bg-white px-4 py-3 text-center">
                      <div className="font-mono text-3xl font-bold tracking-[0.3em] text-brand-700">
                        {door.accessCode}
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {t("door.yoursUntil", { time: door.until })}
                      </p>
                    </div>
                  ) : null}
                  {door && (
                    <div className="mt-3 rounded-lg border border-amber-300 bg-white px-3 py-2.5">
                      <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">
                        {t("door.emergencyTitle")}
                      </p>
                      <p className="mt-1 text-xs text-slate-700">
                        {t("door.emergencyServices")} <strong>{region().emergencyNumber}</strong>
                        {door.emergencyPhone && (
                          <>
                            {" · "}
                            {t("door.venuePhone")}{" "}
                            <a href={`tel:${door.emergencyPhone}`} className="font-semibold underline">
                              {door.emergencyPhone}
                            </a>
                          </>
                        )}
                      </p>
                      {door.emergencyInfo && (
                        <p className="mt-1 text-xs text-slate-600">{door.emergencyInfo}</p>
                      )}
                      <p className="mt-1.5 text-xs text-slate-500">
                        {door.presentNow <= 1
                          ? t("door.alone")
                          : t("door.withOthers", { n: door.presentNow })}
                      </p>
                    </div>
                  )}
                  {!door && (
                    <button
                      onClick={getDoorCode}
                      disabled={busy}
                      className="mt-3 w-full rounded-lg bg-amber-600 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      {busy ? t("auth.working") : t("door.show")}
                    </button>
                  )}
                  {doorError && (
                    <p className="mt-2 text-xs font-medium text-red-700">{doorError}</p>
                  )}
                </div>
              ) : b.checkedInAt ? (
                <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-center text-xs font-medium text-emerald-700">
                  {t("mine.checkedIn")}
                </p>
              ) : (
                b.checkInToken && <CheckInQr token={b.checkInToken} />
              )}
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2 text-xs font-medium" data-testid="my-booking-share">
                {(() => {
                  const shareInfo = {
                    siteName: t.site,
                    code: b.code,
                    date: b.date,
                    startHour: b.startHour,
                    endHour: b.endHour,
                    courtName: result.court.name,
                    venueName: result.venue.name,
                    venueAddress: result.venue.address,
                    locationCredit: result.venue.arrivalVenue?.locationCredit,
                    timeZone: result.venue.timeZone,
                    totalPrice: b.totalPrice,
                  };
                  return (
                    <>
                      <a
                        href={whatsappShareUrl(shareInfo, t)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg border border-slate-300 py-2 text-center text-slate-700 hover:border-brand-500 hover:text-brand-700"
                      >
                        💬 {t("acct.share")}
                      </a>
                      <CopyButton
                        text={bookingShareText(shareInfo, t)}
                        label={`📋 ${t("share.copyMessage")}`}
                        copiedLabel={t("share.copied")}
                        failedLabel={t("share.copyFailed")}
                        className="rounded-lg border border-slate-300 py-2 text-center text-slate-700 hover:border-brand-500 hover:text-brand-700"
                        manualClassName="col-span-2 block"
                        testId="my-booking-copy"
                      />
                      <a
                        href={googleCalendarUrl(shareInfo)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg border border-slate-300 py-2 text-center text-slate-700 hover:border-brand-500 hover:text-brand-700"
                      >
                        📅 {t("q8b.googleCal")}
                      </a>
                      <button
                        type="button"
                        onClick={() => downloadIcs(shareInfo)}
                        className="rounded-lg border border-slate-300 py-2 text-center text-slate-700 hover:border-brand-500 hover:text-brand-700"
                      >
                        ⬇️ {t("done.icsFile")}
                      </button>
                    </>
                  );
                })()}
              </div>
              {changed && <p role="status" className="mt-3 text-sm font-medium text-brand-700">{changed}</p>}
              {/* Players are in the open game on it: its time changes through the game, which asks them (PLY-07). */}
              {begun && !over && (
                <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700" data-testid="booking-started">
                  {t("mine.startedNoChanges")}
                </p>
              )}
              {!begun && arrived && (
                <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700" data-testid="booking-arrived">
                  {t("mine.arrivedNoChanges")}
                </p>
              )}
              {!frozen && b.classId === null && (result.openGamePlayers ?? 0) > 0 && result.openGameId ? (
                <div className="mt-3">
                  <p className="text-sm text-fg-muted">{t("bw.moveGameNote")}</p>
                  <ButtonLink href={signedIn && (mine ?? []).some((m) => m.code === b.code) ? `/games/mine?game=${result.openGameId}` : `/games?game=${result.openGameId}`} variant="secondary" size="lg" full className="mt-2" data-testid="move-game">
                    {t("bw.moveGame")}
                  </ButtonLink>
                </div>
              ) : null}
              {!frozen && b.classId === null && !((result.openGamePlayers ?? 0) > 0 && result.openGameId) &&
                (changing ? (
                  <div className="mt-3">
                    {/* A lesson moves with its coach, to times they take lessons and are free (lib/store.ts rescheduleOptions). */}
                    {b.coachId && <p className="mb-2 text-xs text-slate-500">{t("fin6.lessonKeepsCoach")}</p>}
                    <ChangeTime
                      booking={b}
                      lastDate={result.venue.lastDate}
                      optionsUrl={optionsUrl}
                      optionsPhone={phone}
                      quote={(o, date) =>
                        fetch("/api/bookings/reschedule", {
                          method: "POST",
                          headers: bookingJsonHeaders(),
                          body: JSON.stringify({ code, phone, date, start: o.startMin, preview: true }),
                        })
                      }
                      submit={(o, date) =>
                        fetch("/api/bookings/reschedule", {
                          method: "POST",
                          headers: bookingJsonHeaders(),
                          body: JSON.stringify({ code, phone, date, start: o.startMin }),
                        })
                      }
                      onDone={async (_booking, message) => {
                        setChanging(false);
                        setChanged(message);
                        // Read it back whole: the court, the price and the check-in code go with it.
                        const res = await fetch(`/api/bookings?code=${encodeURIComponent(code)}`, withBookingManagement(phone, managementToken));
                        if (res.ok) setResult(await readJson(res));
                      }}
                      onClose={() => setChanging(false)}
                    />
                  </div>
                ) : (
                  <button
                    onClick={() => {
                      setChanging(true);
                      setChanged(null);
                    }}
                    disabled={busy}
                    className="mt-3 w-full rounded-lg border border-brand-300 py-2.5 font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-50"
                  >
                    {t("resched.button")}
                  </button>
                ))}
              {/* A class place: can't come is the cancel before the cutoff, a notice to the venue after it (components/CantCome.tsx). */}
              {b.classId !== null && b.status === "confirmed" && (
                <CantCome
                  key={`${code}:${b.status}`}
                  source={{ code, phone }}
                  who={b.participantName ?? null}
                  onCancel={cancel}
                  onDone={async (message) => {
                    setChanged(message);
                    // A place moved to another session (components/PlaceMover.tsx): read it back at its new date and time.
                    const res = await fetch(`/api/bookings?code=${encodeURIComponent(code)}`, withBookingManagement(phone, managementToken));
                    if (res.ok) setResult(await readJson(res));
                  }}
                />
              )}
              {/* Several people on it: one can be taken off, the others staying booked (lib/place-withdrawals.ts). */}
              {!frozen && b.classId === null && (b.participantName || (b.players ?? 1) > 1) && (
                <WithdrawPeople
                  source={{ code, phone }}
                  onDone={async (_booking, message) => {
                    setChanged(message);
                    const res = await fetch(`/api/bookings?code=${encodeURIComponent(code)}`, withBookingManagement(phone, managementToken));
                    if (res.ok) setResult(await readJson(res));
                  }}
                />
              )}
              {cancelRefused && (
                <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" data-testid="cancel-refused">
                  {cancelRefused}
                  <VenueContact t={t} venue={result.venue.name} contact={result.venue.contact} code={b.code} className="mt-1 text-xs text-red-800" />
                </div>
              )}
              {!frozen && !cancelRefused && (
                <button
                  onClick={cancel}
                  disabled={busy}
                  className="mt-3 w-full rounded-lg border border-red-300 py-2.5 font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  {/* Past the cutoff where the venue lets a court be given back, nothing refunded (lib/cancel-policy.ts). */}
                  {result.venue.lateCancelKeep == null &&
                  result.venue.lateGiveBack &&
                  hoursUntilSlot(b.date, b.startHour, zone) < result.venue.cancelCutoffHours
                    ? t("q8a.giveBack")
                    : t("mine.cancelBooking")}
                </button>
              )}
            </>
          )}
          {/* The whole weekly series after this week's own changes and cancel (B306): the one week first, the series last. */}
          {ownBooking && b.seriesCode && b.status === "confirmed" && (
            <div className="mt-3" data-testid="booking-series-management">
              <SeriesCancelControl
                t={t}
                seriesCode={b.seriesCode}
                phone={ownBooking.phone}
                open={seriesOpen}
                onOpen={() => setSeriesOpen(true)}
                onClose={() => setSeriesOpen(false)}
                onDone={(notice) => {
                  setSeriesNotice(notice);
                  backToList();
                  void refreshMine();
                }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
