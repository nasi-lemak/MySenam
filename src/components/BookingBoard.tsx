"use client";
import type { LocationCredit } from "@/lib/independent-location";

import { isSiteBusy, readJson } from "@/lib/read-response";
import { announce } from "@/components/ui/Announcer";
import { newAttemptKey } from "@/lib/attempt-key";
import { ActivityGlyph } from "@/components/Glyph";
import { accountDetour } from "@/lib/phone-detour";
import BookingTermsNotice, { useTermsMemo, type TermsMemo } from "@/components/BookingTermsNotice";
import { Fragment, Suspense, type ReactNode, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Booking, busyness, COUNTER_METHODS, Court, CourtAvailability, hireDeposit, hiredByItem, isHire, isShared, MAX_RECUR_WEEKS, MAX_GROUP_COURTS, Sport, Pass, PublicPolicy, StartOption, VenueClosure, type CounterMethod } from "@/lib/types";
import { headedRows, placesPerBooking } from "@/lib/court-activities";
import { concessionWords } from "@/lib/concessions-shared";
import { concessionOff, creditOverWeeks, priceWithConcession, pricedByQuantity } from "@/lib/pricing";
import { formatMinute, parseClock } from "@/lib/interval";
import { LAUNCH_REASON_PHRASE } from "@/lib/launch-day";
import { addDays, isPastSlot, todayISO } from "@/lib/time";
import { passToOffer, planPassSpends, planTotals } from "@/lib/pass-rules";
import { phoneKey } from "@/lib/phone";
import { CounterLookup, CounterPayButtons, counterNavigation, dayListUrl, fromDesk, takeHandedDetails } from "@/components/CounterDesk";
import { gameHold, gamesUpTo, lengthsUpTo, startLengths, startTakes } from "@/lib/booking-rules";
import PassAllocation, { passCodesOf } from "@/components/PassAllocation";
import WaiverTick from "@/components/WaiverTick";
import { explainGuard } from "@/components/ManagedPeople";
import { NeedsLabel, PeoplePerCourt, takingParam, useManagedPeople, useStartingWho, useTaking, WhoTakesPart, whoBody } from "@/components/WhoTakesPart";
import { customerAnywhere, groupRequest, namedOn, splitByCourt, type CourtOf } from "@/lib/people-per-court";
import type { EligibilityLine } from "@/lib/eligibility";
import type { PickedParticipant } from "@/components/admin/ParticipantPicker";
import { signedInUser } from "@/components/signed-in";
import { useT } from "@/components/Language";
import { errorText, hasPhrase, translateError } from "@/lib/i18n";
import { sportLabel } from "@/lib/i18n";
import type { Phrase, T } from "@/lib/i18n";
import { bookingShareText, directionsUrl, downloadIcs, googleCalendarUrl, icsCalendar, whatsappShareUrl, type BookingShareInfo } from "@/lib/booking-links";
import { CopyButton } from "@/components/ui/CopyButton";
import { choiceSearch } from "@/lib/booking-address";
import CheckInQr from "@/components/CheckInQr";
import type { AppliedCounterPromo } from "@/components/CounterPromoEntry";
import PayOnline from "@/components/PayOnline";

/** The venue's own staff at the counter are given the explanation beside a refusal (contextual help); loaded only then, so a customer's page does not carry it. */
const CounterHelpTip = lazy(() => import("@/components/admin/guide/HelpTip").then((m) => ({ default: m.HelpTip })));
/**
 * Who a booking at the counter is for: staff only, so loaded only then. Statically it brought the staff dashboard's
 * dictionaries in every language (over 600 kB compressed) into every customer's venue page (mobile audit, 25 November 2026).
 */
/** A customer's counter code for a first-time offer (ADR 0110), with its camera reader: staff only, so loaded only then. */
const CounterPromoEntry = lazy(() => import("@/components/CounterPromoEntry"));
const ParticipantPicker = lazy(() => import("@/components/admin/ParticipantPicker").then((m) => ({ default: m.ParticipantPicker })));
import { SplitCost } from "@/components/SplitCost";
import CarryOnWeekly from "@/components/games/CarryOnWeekly";
import AddonPicker, { pickedList, pickedTotal, type OfferedAddon, type Picked } from "@/components/AddonPicker";
import { forgetGuest, rememberedGuest, rememberGuest } from "@/lib/guest-memory";
import { rememberBooking } from "@/lib/device-bookings";
import BookingAs, { accountGives } from "@/components/BookingAs";
import ChatLink from "@/components/ChatLink";
import Dialog from "@/components/Dialog";
import VenueContact from "@/components/VenueContact";
import { StoppedBooking, isStoppedAnswer, type StoppedAnswer } from "@/components/StoppedBooking";
import BookingHelp from "@/components/BookingHelp";
import type { VenueContact as VenueContactInfo } from "@/lib/venue-contact";
import LeaveLink from "@/components/WaitlistLeaveLink";
import MembershipEligibility, { type MemberLine } from "@/components/MembershipEligibility";
import { lengthLabel } from "@/lib/length-label";
import { promoDiscount } from "@/lib/promo-math";
import type { PromoKind } from "@/lib/types";
import { displayClockRange, longDate, money, region, plainAmount, localTimeOf, shortDate } from "@/lib/region";
import { DateStrip } from "@/components/DateStrip";
import { Button, TAP } from "@/components/ui/Button";
import type { LinkChannel } from "@/lib/booking-source";
import "@/lib/phrases/errors";
import "@/lib/phrases/venue";
import { PaymentNote } from "./PaymentNote";

interface Props {
  venueId: number;
  /** For the box asking whether to hear from it. */
  venueName?: string;
  sports: Sport[];
  dates: string[];
  /** A booking to pre-select, e.g. when arriving from a search result: its start and length in minutes. */
  initial?: { sport?: Sport; date?: string; courtId?: number; start?: number; minutes?: number; heading?: string; places?: number; weeks?: number };
  /** The venue's number (and WhatsApp), shown with a refusal that may send them to call it (lib/venue-contact.ts). */
  contact?: VenueContactInfo | null;
  /** How to pay the venue, in its own words (migration 0615): shown on the form where payment is at the counter. */
  payNote?: string | null;
  /** The venue's weekend days (its peak rules), marked on the date strip; Saturday and Sunday unless it keeps others. */
  weekend?: number[];
  /** From a ladder challenge's *Book a court*, for a player in it (lib/ladders.ts `challengeForBookingForm`): whom it is against, as the public sees them. */
  challenge?: ForChallenge | null;
  /**
   * Where the visitor came from, as the page's link said it (`via=`, and the venue's tag `c=`; lib/booking-source.ts):
   * sent with the booking, checked again there, and nothing else. No cookie, nothing about the person.
   */
  source?: { via: LinkChannel | null; tag: string | null } | null;
}

/** A ladder challenge a booking is made for: its id, the opponent's public name, and the ladder's sport (the line shows on a court of that sport). */
interface ForChallenge {
  id: number;
  opponent: string;
  sport: Sport;
}

/** What became of the ladder challenge the booking was made for (lib/ladders.ts `ChallengeBookingOutcome`). */
type ChallengeOutcome = { state: "attached" } | { state: "pending" } | { state: "refused"; code: string; error: string };

/** "Lane" for "lane": a noun at the head of a column. */
function capitalise(word: string): string {
  return word.charAt(0).toLocaleUpperCase() + word.slice(1);
}

/** A selection on the "Any court" row, rather than on a named court. */
const ANY_COURT = -1;

/**
 * What is picked: a court (or any court), a start in minutes of the day, and
 * a length in minutes. The grid is a way of picking it; the booking is the
 * start and length, to the minute.
 */
interface Selection {
  courtId: number;
  start: number;
  length: number;
  /** Sold by the game: how many games; `length` is then the venue's estimate of them (lib/booking-rules.ts `gameHold`). */
  games?: number;
}

/** A policy sold by the game, as `gameHold` takes it; null for one sold by time. */
function gameRules(policy: PublicPolicy | undefined | null): { gameMinutes: number; gameMinutesEach: number; lengthStep: number; maxGames: number } | null {
  if (!policy?.gameMinutes) return null;
  return { gameMinutes: policy.gameMinutes, gameMinutesEach: policy.gameMinutesEach ?? 0, lengthStep: policy.lengthStep, maxGames: policy.maxGames ?? 1 };
}

/** What the server says a booking would cost (/api/quote). */
interface Quote {
  total: number;
  court: number;
  fees: number;
  /** The court's lights for the part of the booking at or after their time (lib/pricing.ts): never discounted. */
  lights?: number;
  billedMinutes: number;
  allowed: boolean;
  error?: string;
  code?: string;
  vars?: Record<string, string | number>;
  others: { courtId: number; total: number; court?: number; allowed: boolean }[];
  /** A promo code checked as the booking will check it (app/api/quote): what it takes off, or why not. */
  promo?: QuotedPromo;
  /** A members-only session: whether each person taking a place is a member on its date (components/MembershipEligibility.tsx). */
  members?: MemberLine[];
  /** A weekly booking (`weeks` asked): each week priced on its own date as the booking will charge it, the first this quote's own (B125). */
  series?: { date: string; total: number; court: number; fees: number; lights?: number; allowed: boolean; promo?: QuotedPromo | null }[];
}

/** A promo code as the quote checked it (`firstTime`: only for a first booking, checked for the signed-in customer). */
type QuotedPromo =
  | { ok: true; code: string; kind: PromoKind; value: number; combinable: boolean; firstTime?: boolean; discount: number }
  | { ok: false; error: string; code?: string; vars?: Record<string, string | number> };

interface Confirmation {
  /** Booked signed in, so on the account: its booking can be opened as a game (set by the form, not the server). */
  signedIn?: boolean;
  booking: Booking;
  bookings: Booking[];
  skipped: { date: string; reason: string }[];
  seriesCode: string | null;
  court: Court;
  venue: { name: string; area: string; timeZone?: string; address?: string | null; lat?: number | null; lng?: number | null; googlePlaceId?: string | null; locationCredit?: LocationCredit | null; paymentNote?: string | null };
  /** Paying from credit or a pass failed: the booking stands unpaid, and why (its code, to say it in the reader's language). */
  walletError?: string | null;
  walletErrorCode?: string | null;
  /** What paid, where credit or a pass did: the pass and what is left on it, or the credit left at the venue. */
  paidWith?: { how: "pass"; name: string; kind: string; remaining: number } | { how: "credit"; balance: number } | null;
  /** Total taken off by a promo code, and why one did not apply. */
  discount?: number;
  promoError?: string | null;
  /** Its code (ONE_DISCOUNT, STK_NOT_COMBINABLE…), to say it in the reader's language. */
  promoErrorCode?: string | null;
  /** The venue takes payment online, so the unpaid part can be paid now. */
  payOnline?: boolean;
  /** Extras on each booking, and why they could not go on. */
  addons?: { name: string; quantity: number; unitPrice: number }[];
  addonError?: { error: string; code?: string; vars?: Record<string, string | number> } | null;
  /** The platform's WhatsApp number, when customers can open the chat for their confirmation. */
  chatNumber?: string | null;
  /** The share the venue takes online to hold the booking, the rest at the counter. */
  depositPercent?: number | null;
  /** Courts booked together: each one's name, by id. */
  courtNames?: Record<number, string>;
  /** The concession price that went on, and what to bring for it; or why it did not. */
  concession?: { name: string; proof: string; preset?: string | null } | null;
  concessionError?: { error: string; code?: string; vars?: Record<string, string | number> } | null;
  /** Charged to a company or school account, on its monthly invoice. */
  account?: { name: string } | null;
  /** A time nobody is on the desk and somebody taking part has not been shown round: told now, not at the door (ADR 0058). */
  inductionNeeded?: boolean;
  /** The booking's own signed link on My Booking (lib/booking-access.ts bookingLinkPath). */
  link?: string | null;
  /** Booked at the counter (set by the form): checked in as it was booked, or why not, and the day list it is on. */
  counter?: { checkedIn: boolean; notIn: string | null; dayList: string };
  /** Made for a ladder challenge: added to it, to be added once paid, or not added and why. */
  ladderChallenge?: ChallengeOutcome | null;
}

/** A concession price the venue offers (lib/concessions.ts). */
interface Concession {
  id: number;
  name: string;
  percent: number;
  proof: string;
  sport: Sport | null;
  offPeakOnly: boolean;
  /** Built in and unchanged: its name and proof in the reader's language (lib/concessions-shared.ts). */
  preset?: string | null;
  /** The whole booking, or one person's place on a booking priced by the place (lib/entitlements.ts). */
  scope?: "booking" | "participant";
}

/**
 * A time's look (ADR 0081), told apart by more than colour: a free one is white
 * with its price; the one picked is lime with a tick in its corner and an ink
 * ring; a taken one is hatched with a dash.
 */
const SLOT_FREE = "bg-white text-slate-900 ring-1 ring-inset ring-brand-300 hover:bg-brand-50 hover:ring-brand-500";
const SLOT_PICKED = "relative bg-accent font-semibold text-on-accent ring-2 ring-slate-900";
const SLOT_TAKEN = "cursor-not-allowed bg-hatch text-slate-500";

/** A key under the grid: a small cell like the grid's own (docs/features/booking.md#on-the-venue-page). */
/** An amount of what a pass holds, in the reader's words: "3 entries", "1 h 30 min". */
function passWords(t: T, pass: Pick<Pass, "kind">, units: number): string {
  return pass.kind === "time" ? lengthLabel(t, units) : t.plural("form.passEntries", units);
}

function LegendCell({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span aria-hidden="true" data-testid="legend-cell" className={`inline-flex h-5 w-8 shrink-0 items-center justify-center rounded-md text-[10px] leading-none ${className}`}>
      {children}
    </span>
  );
}

/** The tick in the corner of the time picked. */
function PickedTick() {
  return (
    <span aria-hidden className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-slate-900 text-[9px] leading-none text-accent">
      ✓
    </span>
  );
}

/** Cell colour by how full a shared facility is — the crowd signal, with the places left written in it. */
const BUSY_STYLES: Record<string, string> = {
  quiet: SLOT_FREE,
  filling: "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-300 hover:bg-amber-100",
  busy: "bg-amber-100 text-amber-900 ring-1 ring-inset ring-amber-400 hover:bg-amber-200",
  full: SLOT_TAKEN,
};

/**
 * The starts on the "Any court" row: every court's, each with the longest any
 * court allows from there, and the lengths any court takes where some court
 * lists them (joining a session on a facility turned over whole).
 */
function anyStarts(availability: CourtAvailability[]): StartOption[] {
  const best = new Map<number, number>();
  const listed = new Set<number>();
  for (const a of availability)
    for (const s of a.starts) {
      best.set(s.minute, Math.max(best.get(s.minute) ?? 0, s.maxLength));
      if (s.lengths) listed.add(s.minute);
    }
  const lengthsAt = (minute: number) =>
    [...new Set(availability.flatMap((a) => a.starts.filter((s) => s.minute === minute).flatMap((s) => startLengths(a.policy, s))))].sort((x, y) => x - y);
  return [...best]
    .sort((x, y) => x[0] - y[0])
    .map(([minute, maxLength]) => (listed.has(minute) ? { minute, maxLength, lengths: lengthsAt(minute) } : { minute, maxLength }));
}

/** The length to start with: the policy's usual one where it fits, else the longest that does. */
function firstLength(policy: PublicPolicy, option: StartOption): number | null {
  const lengths = startLengths(policy, option);
  if (lengths.length === 0) return null;
  return lengths.includes(policy.defaultLength) ? policy.defaultLength : lengths[lengths.length - 1];
}

/**
 * A taken cell can be queued for; a blocked, class-reserved, shut or past one
 * cannot, because no cancellation will ever free it. Past by the venue's clock.
 */
function canQueue(slot: CourtAvailability["slots"][number], date: string, zone: string): boolean {
  if (slot.available || slot.blocked || slot.className || slot.outside || slot.unsupervised) return false;
  return !isPastSlot(date, slot.minute / 60, zone);
}

/**
 * Booked to host a game: "Book a court to host" on /games leads here with `?host=1`, straight or through court search,
 * which carries it on (B127; this is the one place it is read), and the
 * confirmation then leads back to the hosting form with this booking chosen, said as such
 * (docs/features/matchmaking.md#hosting-where-it-starts-and-what-it-costs).
 */
const hostingIntent = () => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("host") === "1";
/**
 * Booked to organise an old game again (*Organise again*, `?again=ID` with `host=1`): the game it came from, carried on to the
 * hosting form so it is filled from that game (docs/features/matchmaking.md#organise-again). Only a number: the form asks the
 * server for that game's settings, which answers only its host.
 */
const againIntent = (): number | null => {
  if (typeof window === "undefined" || !hostingIntent()) return null;
  const id = Number(new URLSearchParams(window.location.search).get("again"));
  return Number.isInteger(id) && id > 0 ? id : null;
};

export default function BookingBoard({ venueId, venueName = "", sports, dates, initial, contact = null, payNote = null, weekend, challenge = null, source = null }: Props) {
  const t = useT();
  // The venue's booking terms, read once for every form this grid opens (B98): a booking does not change them.
  const termsMemo = useTermsMemo();
  const [sport, setSport] = useState<Sport>(
    initial?.sport && sports.includes(initial.sport) ? initial.sport : sports[0]
  );
  const [date, setDate] = useState<string>(
    initial?.date && dates.includes(initial.date) ? initial.date : dates[0]
  );
  // Applied once, after the first availability load resolves.
  // Opened on today with no day asked for, once today's hours are over everywhere here: tomorrow instead, saying so, rather
  // than a grid of nothing but past hours with no word why. Looked at on the first load only.
  const todayLooked = useRef(Boolean(initial?.date));
  const firstDay = dates[0];
  const nextDay = dates[1] as string | undefined;
  const [movedFromToday, setMovedFromToday] = useState(false);
  const pendingInitial = useRef(
    initial?.courtId && initial.start !== undefined ? { courtId: initial.courtId, start: initial.start, minutes: initial.minutes } : null
  );
  const [availability, setAvailability] = useState<CourtAvailability[] | null>(null);
  // What one of each row is called ("lane", "boat"), by court id, as the server resolved it (app/api/availability).
  const [nouns, setNouns] = useState<Record<number, string>>({});
  // Who is taking part, as chosen on the search page in this tab: each one's status beside what a court asks for.
  const { chosen, people, read: takingRead } = useTaking({ lazy: true });
  const taking = takingParam(chosen);
  const [eligibility, setEligibility] = useState<Partial<Record<"signOff" | "certification", EligibilityLine[]>> | null>(null);
  const [closure, setClosure] = useState<VenueClosure | null>(null);
  const [memberRates, setMemberRates] = useState(false);
  // The venue's clock, which the times and "already passed" go by.
  const [zone, setZone] = useState(region().timeZone);
  // The most weeks one weekly booking may run at this venue.
  const [maxWeeks, setMaxWeeks] = useState(MAX_RECUR_WEEKS);
  // Concession prices offered here.
  const [concessions, setConcessions] = useState<Concession[]>([]);
  // Whether a promo code may go with a concession price here (lib/discounts.ts): never, unless the venue allows it.
  const [stacking, setStacking] = useState<"never" | "promotion">("never");
  // A manager of this venue, who may book outside its rules.
  const [mayOverride, setMayOverride] = useState(false);
  // The venue's own staff, booking at the counter (lib/participant-bookings.ts).
  const [atCounter, setAtCounter] = useState(false);
  // At the counter of a members-only or private venue: a member's or resident's guest may be booked as one.
  const [guestsOfMembers, setGuestsOfMembers] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selection, setSelection] = useState<Selection | null>(null);
  /** Set when a cell chosen from the keyboard opens the form, which then takes focus (components/BookingBoard.tsx `BookingForm`). */
  const formTakesFocus = useRef(false);
  const [error, setError] = useState<string | null>(null);
  // Why the last booking did not go through. Kept apart from a load error,
  // since the grid reloads after a refusal and must not wipe the reason.
  const [bookingError, setBookingError] = useState<string | null>(null);
  // The refusal is one the person puts right in the form (nobody ticked as taking part): no call to the venue under it.
  const [bookingErrorOwn, setBookingErrorOwn] = useState(false);
  // Something else picked: the reason the last try failed no longer applies.
  useEffect(() => setBookingError(null), [selection?.courtId, selection?.start, selection?.length, date]);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  // Where the focus goes once the sheet or the confirmation has closed (WCAG 2.4.3): the time chosen, where it can still
  // take it, else the page's heading; never left on nothing (audit SYS-A5, SYS-A9).
  const focusAfter = useRef<{ cell: string | null; queueToo: boolean } | null>(null);
  const [waitlistSlot, setWaitlistSlot] = useState<{
    court: Court;
    minute: number;
    length: number;
  } | null>(null);
  // A cell that cannot be chosen, tapped: why, said in the page (B265). A phone shows no tooltip, and a disabled
  // button hears no tap, so the tap lands on its cell (the button lets it through) and this says it under the grid.
  const [why, setWhy] = useState<{ date: string; cell: string; text: string } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  // Kinds of kit under one heading, arriving from search: that heading marked on the grid, and in view.
  const focusHeading = initial?.heading?.toLowerCase() ?? null;
  const startAsked = useRef(initial?.start);
  const headingShown = useRef(false);
  const showHeading = useCallback((row: HTMLTableRowElement | null) => {
    if (!row || headingShown.current) return;
    headingShown.current = true;
    row.scrollIntoView?.({ block: "nearest" });
  }, []);

  // Open the grid on the first time there is something to book (or on the
  // time already chosen, arriving from search), not on the venue's opening
  // hour. On a phone only a few columns fit; in the evening those are the
  // morning's, all past and greyed out, and the free ones are off to the right
  // where a first-time visitor will not think to look.
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || !availability || grid.scrollWidth <= grid.clientWidth) return;
    const cells = availability[0]?.slots ?? [];
    const width = availability[0]?.grid ?? 60;
    const firstFree = cells.find((c) => availability.some((a) => a.slots.find((s) => s.minute === c.minute)?.available))?.minute;
    const at = selection?.start ?? startAsked.current;
    startAsked.current = undefined;
    const chosen = at !== undefined ? cells.find((c) => c.minute <= at && at < c.minute + width)?.minute : undefined;
    const target = chosen ?? firstFree;
    if (target === undefined) return;
    const column = grid.querySelector<HTMLElement>(`th[data-minute="${target}"]`);
    const courtNames = grid.querySelector<HTMLElement>("th");
    if (column && courtNames) grid.scrollLeft = Math.max(column.offsetLeft - courtNames.offsetWidth, 0);
    // Only when a new day or sport is loaded, not on every tap of a cell.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availability]);

  const loadAvailability = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/availability?venueId=${venueId}&date=${date}&sport=${sport}${taking ? `&taking=${taking}` : ""}`,
        { cache: "no-store" }
      );
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("board.loadFailed"));
      const courts: CourtAvailability[] = data.availability;
      if (!todayLooked.current) {
        todayLooked.current = true;
        const clock = typeof data.timeZone === "string" ? data.timeZone : region().timeZone;
        const over = courts.length > 0 && courts.every((a) => a.slots.every((s) => isPastSlot(date, (s.minute + a.grid) / 60, clock)));
        if (over && date === firstDay && date === todayISO(clock) && nextDay) {
          setMovedFromToday(true);
          setDate(nextDay);
          return;
        }
      }
      setAvailability(courts);
      setNouns(data.nouns && typeof data.nouns === "object" ? data.nouns : {});
      setEligibility(data.eligibility ?? null);
      setClosure(data.closure ?? null);
      setMemberRates(data.memberRates === true);
      setMayOverride(data.mayOverride === true);
      setAtCounter(data.atCounter === true);
      // A counter device may still hold a customer's details from before the counter stopped keeping them: gone.
      if (data.atCounter === true) forgetGuest();
      setGuestsOfMembers(data.guestsOfMembers === true);
      if (typeof data.timeZone === "string") setZone(data.timeZone);
      if (Number.isInteger(data.seriesWeeks)) setMaxWeeks(data.seriesWeeks);
      setConcessions(Array.isArray(data.concessions) ? data.concessions : []);
      setStacking(data.discountStacking === "promotion" ? "promotion" : "never");

      const pending = pendingInitial.current;
      if (pending) {
        pendingInitial.current = null;
        // The "Any court" row, where there is one: its starts are every court's.
        const anyAsked = pending.courtId === ANY_COURT && (courts.length > 1 || (courts.length > 0 && courts.every((a) => a.policy.laneOnArrival)));
        const court = anyAsked ? courts[0] : courts.find((a) => a.court.id === pending.courtId);
        const option = (anyAsked ? anyStarts(courts) : court?.starts)?.find((s) => s.minute === pending.start);
        if (court && option) {
          const allowed = startLengths(court.policy, option);
          const byGame = gameRules(court.policy);
          // A lane given on arrival is booked as any lane; by the game, one game to start with.
          const courtId = anyAsked || court.policy.laneOnArrival ? ANY_COURT : court.court.id;
          const length = byGame ? gameHold(byGame, 1) : pending.minutes !== undefined && allowed.includes(pending.minutes) ? pending.minutes : firstLength(court.policy, option);
          if (length) setSelection({ courtId, start: option.minute, length, ...(byGame ? { games: 1 } : {}) });
        }
      }
    } catch (e) {
      // Not reached at all (offline, a dropped connection): said as a sentence, never the browser's "Failed to fetch".
      setError(e instanceof TypeError ? t("board.loadOffline") : e instanceof Error ? e.message : t("board.loadFailed"));
      setAvailability(null);
      setClosure(null);
      setMemberRates(false);
    } finally {
      setLoading(false);
    }
  }, [venueId, date, sport, taking, t, firstDay, nextDay]);

  // Once the tab's choice of who is taking part has been read (components/WhoTakesPart.tsx), so the first load asks for them.
  useEffect(() => {
    if (!takingRead) return;
    setSelection(null);
    loadAvailability();
  }, [loadAvailability, takingRead]);

  // The choice, kept in the address (lib/booking-address.ts): a refresh, Back, a sign-in or a link sent on opens it again.
  // Replaced, not pushed, so no navigation and no scroll; left alone until something is chosen, or while a choice
  // from the address is still to be applied.
  const firstChoice = useRef({ sport, date });
  const mirrored = useRef(false);
  const pick = selection ? { courtId: selection.courtId, start: selection.start, minutes: selection.length } : null;
  useEffect(() => {
    if (pendingInitial.current) return;
    if (!mirrored.current && !pick && sport === firstChoice.current.sport && date === firstChoice.current.date) return;
    mirrored.current = true;
    try {
      const search = choiceSearch(window.location.search, { sport, date, pick });
      if (search !== window.location.search) window.history.replaceState(null, "", `${window.location.pathname}${search}${window.location.hash}`);
    } catch {
      // An address that cannot be written: the choice still stands on the page.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the parts of the choice that are in the address
  }, [sport, date, pick?.courtId, pick?.start, pick?.minutes]);
  // Where this choice is, for a link that comes back to it (a sign-in, an account detour).
  const here =
    typeof window === "undefined"
      ? `/venue/${venueId}`
      : `${window.location.pathname}${choiceSearch(window.location.search, { sport, date, pick })}`;

  const hasShared = useMemo(
    () => (availability ?? []).some((a) => a.court.capacity > 1),
    [availability]
  );
  // An activity that asks for somebody qualified on shift, with times nobody is rostered for (lib/rosters.ts).
  const hasUnsupervised = useMemo(() => (availability ?? []).some((a) => a.slots.some((s) => s.unsupervised)), [availability]);

  /**
   * The rows in the order shown: kinds of the same thing under one heading
   * together, where the first of them was, the heading on the first of each.
   */
  const headed = useMemo(() => headedRows(availability ?? []), [availability]);

  /** The width of a column, in minutes: a way of showing the day, not what may be booked. */
  const grid = availability?.[0]?.grid ?? 60;

  /** The cell a selection starts in, as the grid marks its cells (`data-cell`). */
  const cellOf = (sel: Selection | null): string | null => {
    if (!sel || !availability) return null;
    const row = sel.courtId === ANY_COURT ? availability[0] : availability.find((a) => a.court.id === sel.courtId);
    const cell = row?.slots.find((c) => c.minute <= sel.start && sel.start < c.minute + grid);
    return cell ? `${sel.courtId}:${cell.minute}` : null;
  };
  useEffect(() => {
    const want = focusAfter.current;
    if (!want || selection || confirmation || loading) return;
    focusAfter.current = null;
    const cell = want.cell ? gridRef.current?.querySelector<HTMLButtonElement>(`[data-cell="${want.cell}"]`) : null;
    if (cell && !cell.disabled && (want.queueToo || !cell.dataset.queue)) return cell.focus();
    const heading = document.querySelector<HTMLElement>("main h1");
    if (heading) {
      if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
      return heading.focus();
    }
    gridRef.current?.focus();
  }, [selection, confirmation, loading]);

  /** What one of a row is called, in the page's language ("court", "lane"). */
  const nounOf = (courtId: number): string => {
    const key = `noun.${nouns[courtId] ?? "court"}`;
    return t(hasPhrase(key) ? key : "noun.court");
  };
  /** The rows' one noun, where they share one: the grid's column heading and its "Any …" row say it. */
  const sharedNoun = useMemo(() => {
    const all = [...new Set((availability ?? []).map((a) => nouns[a.court.id] ?? "court"))];
    return all.length === 1 ? all[0] : null;
  }, [availability, nouns]);
  const anyNoun = nounOf(availability?.[0]?.court.id ?? 0);
  const anyLabel = t("board.anyCourt", { noun: anyNoun });

  /**
   * A row standing for "whichever court, pick the cheapest". Worth offering
   * only when there is more than one court to choose between.
   */
  // Lanes given on arrival: shown as lanes free at each time, not lane by lane, and booked as any lane (lib/lanes.ts).
  const onArrival = !!availability && availability.length > 0 && availability.every((a) => a.policy.laneOnArrival);
  const anyRow = useMemo(() => {
    if (!availability || (availability.length < 2 && !onArrival)) return null;
    return availability[0].slots.map((cell, i) => {
      const free = availability.map((a) => a.slots[i]).filter((s) => s && s.minute === cell.minute && s.available);
      return {
        minute: cell.minute,
        available: free.length > 0,
        rate: free.length > 0 ? Math.min(...free.map((s) => s.rate)) : 0,
        courts: free.length,
      };
    });
  }, [availability, onArrival]);

  // A taken time whose waiting list may be joined (its + cell): the key says what the + is for.
  const hasQueue = useMemo(
    () =>
      !onArrival &&
      (availability ?? []).some((a) => !a.policy.gameMinutes && a.slots.some((s) => !s.available && !(s.partly && !s.outside) && canQueue(s, date, zone))),
    [availability, date, zone, onArrival]
  );

  /** The starts and rules of the court picked (or of "any court"). */
  const picked = useMemo(() => {
    if (!selection || !availability) return null;
    if (selection.courtId === ANY_COURT) {
      const first = availability[0];
      return first ? { starts: anyStarts(availability), policy: first.policy } : null;
    }
    const a = availability.find((x) => x.court.id === selection.courtId);
    return a ? { starts: a.starts, policy: a.policy } : null;
  }, [selection, availability]);

  const selectedCourt = useMemo(() => {
    if (selection?.courtId === ANY_COURT) {
      // A stand-in so the form below can stay unchanged; the submit path
      // sends venue + sport instead of this id.
      const first = availability?.[0]?.court;
      if (!first) return null;
      // How many it can be for: what every one of them allows, so whichever is
      // picked takes it (players on courts all priced per player, places on
      // resources that all have them), never a number one of them refuses.
      const courts = (availability ?? []).map((a) => a.court);
      const everyShared = courts.every((c) => c.capacity > 1);
      const everyPerPlayer = courts.every((c) => c.capacity === 1 && c.perPlayer);
      const fewestMost = Math.min(...courts.map((c) => placesPerBooking(c)));
      return {
        id: ANY_COURT,
        venueId: first.venueId,
        name: onArrival ? t("bowl.anyLane") : anyLabel,
        sport: first.sport,
        offPeakRate: 0,
        peakRate: 0,
        capacity: everyShared ? Math.min(...courts.map((c) => c.capacity)) : 1,
        perPlayer: everyPerPlayer,
        maxPlayers: everyShared || everyPerPlayer ? fewestMost : null,
      } as Court;
    }
    return availability?.find((a) => a.court.id === selection?.courtId)?.court ?? null;
  }, [availability, selection, t, onArrival, anyLabel]);

  /**
   * Others free for the same start and length, to book with it as one: other
   * whole courts beside a whole court, or other shared resources beside a
   * shared one (another kind of kit, each a fleet of its own). The other kinds
   * under the same heading as the one picked come first.
   */
  const alsoFree = useMemo(() => {
    if (!selection || !availability || selection.courtId === ANY_COURT) return [];
    // By the game, one lane at a time.
    if (selection.games !== undefined) return [];
    const picked = availability.find((a) => a.court.id === selection.courtId)?.court;
    const shared = (picked?.capacity ?? 1) > 1;
    const sameHeading = (c: Court) => !!picked?.heading && c.heading?.toLowerCase() === picked.heading.toLowerCase();
    const free = headed
      .filter((a) => a.court.id !== selection.courtId && (a.court.capacity > 1) === shared)
      .filter((a) => lengthsUpTo(a.policy, selection.length).includes(selection.length))
      .filter((a) => {
        const option = a.starts.find((s) => s.minute === selection.start);
        return option !== undefined && startTakes(option, selection.length);
      })
      .map((a) => a.court);
    return [...free.filter(sameHeading), ...free.filter((c) => !sameHeading(c))];
  }, [selection, availability, headed]);

  /** The columns the selection covers, for showing it, and for what they say (peak, last-minute). */
  const coveredCells = useCallback(
    (courtId: number) => {
      if (!selection || !availability) return [];
      const row = courtId === ANY_COURT ? availability[0] : availability.find((a) => a.court.id === courtId);
      return (row?.slots ?? []).filter((c) => c.minute < selection.start + selection.length && c.minute + grid > selection.start);
    },
    [selection, availability, grid]
  );

  /** The last-minute discount on the time picked, if any: the form says what it is. */
  const lastMinute = useMemo(() => {
    if (!selection) return 0;
    return Math.max(0, ...coveredCells(selection.courtId).map((c) => c.lastMinute ?? 0));
  }, [selection, coveredCells]);

  /**
   * A tap on a cell. On a new court (or nothing picked yet), it picks the
   * first start in that cell, or the latest one before it that runs into it,
   * for the court's usual length. On the court already picked, a cell after
   * the start stretches the booking to end with that cell, as far as the
   * court's lengths and what is free allow; a cell inside it lets it go.
   */
  function tapCell(courtId: number, minute: number, byKeyboard = false) {
    setError(null);
    setWhy(null);
    // Opened from the keyboard (a click with no pointer): focus goes to the form, not left among the grid's other cells.
    if (byKeyboard && !selection) formTakesFocus.current = true;
    const starts = courtId === ANY_COURT ? anyStarts(availability ?? []) : (availability?.find((a) => a.court.id === courtId)?.starts ?? []);
    const policy = (courtId === ANY_COURT ? availability?.[0] : availability?.find((a) => a.court.id === courtId))?.policy;
    if (!policy) return;
    const byGame = gameRules(policy);
    setSelection((prev) => {
      if (prev && prev.courtId === courtId && !byGame) {
        if (minute < prev.start + prev.length && minute + grid > prev.start) return null;
        if (minute >= prev.start + prev.length) {
          const from = starts.find((s) => s.minute === prev.start);
          const allowed = from ? startLengths(policy, from) : lengthsUpTo(policy, prev.length);
          const wanted = minute + grid - prev.start;
          const length = allowed.find((l) => l >= wanted) ?? allowed[allowed.length - 1];
          return length ? { ...prev, length } : prev;
        }
      }
      const option =
        starts.find((s) => s.minute >= minute && s.minute < minute + grid) ??
        [...starts].reverse().find((s) => s.minute < minute && s.minute + s.maxLength > minute);
      if (!option) return prev;
      // By the game: one game to start with, the form taking the players and games (its length follows them).
      if (byGame) return { courtId, start: option.minute, length: gameHold(byGame, prev?.games ?? 1), games: prev?.games ?? 1 };
      const length = firstLength(policy, option);
      return length ? { courtId, start: option.minute, length } : prev;
    });
  }

  /**
   * Why a cell cannot be chosen, as its tooltip and its tap say it (B265): the day closed, the time gone, a class,
   * a launch or tide window, nobody qualified on duty, outside the hours, or taken. A block by staff, or a buffer, is
   * not said: customers are told only that the time is unavailable.
   */
  const whyNot = (slot: { minute: number } & Partial<CourtAvailability["slots"][number]>): string =>
    closure
      ? closure.reason
        ? t("board.whyClosed", { reason: closure.reason })
        : t("board.whyClosedDay")
      : isPastSlot(date, slot.minute / 60, zone)
        ? t("board.whyPast")
        : slot.className
          ? t("board.reservedFor", { name: slot.className })
          : slot.launchReason
            ? t(LAUNCH_REASON_PHRASE[slot.launchReason])
            : slot.unsupervised
              ? t("sv1.slotNoSupervisor")
              : slot.outside
                ? t("board.whyOutside")
                : !slot.blocked && (slot.capacity ?? 0) > 0 && (slot.booked ?? 0) >= (slot.capacity ?? 0)
                  ? t("board.whyBooked")
                  : t("board.unavailable");
  /** A tap on a cell that cannot be chosen: its row, its time and why, under the grid (or at the foot of a phone's screen). */
  const explain = (cell: string, row: string, minute: number, text: string) =>
    setWhy({ date, cell, text: t("board.cellName", { row, time: formatMinute(minute, t.locale), shows: text }) });

  // Short, for the grid: "6PM" in English, "6 PTG" in Malay; Chinese and Tamil as written.
  const startLabel = (minute: number) => {
    const full = formatMinute(minute, t.locale).replace(":00 ", " ");
    return t.locale === "en" ? full.replace(" ", "") : full;
  };

  return (
    <div className="space-y-5">
      {/* Sport tabs */}
      <div className="flex flex-wrap gap-2">
        {sports.map((s) => (
          <button
            key={s}
            onClick={() => setSport(s)}
            className={`min-h-11 rounded-full px-4 py-1.5 text-sm font-medium transition sm:min-h-0 ${
              s === sport
                ? "bg-brand-600 text-white shadow"
                : "bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-brand-400"
            }`}
          >
            <ActivityGlyph sport={s} /> {sportLabel(t, s)}
          </button>
        ))}
      </div>

      {/* Date strip (components/DateStrip.tsx, ADR 0083) */}
      <DateStrip dates={dates} value={date} onChange={setDate} label={t("quick.when")} weekend={weekend} today={dates[0]} />
      {movedFromToday && date === dates[1] && (
        <p role="status" className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-900" data-testid="board-day-over">
          {t("board.dayOver")}
        </p>
      )}

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadAvailability()}
            disabled={loading}
            className="rounded-md border border-red-300 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
          >
            {t("error.retry")}
          </button>
        </div>
      )}
      {/* With the form open, it says why itself, where it is seen (audit R8 X2-6). */}
      {bookingError && !selection && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {bookingError}
          <VenueContact t={t} venue={venueName} contact={contact} />
        </div>
      )}

      {closure && !loading && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <strong>{t("board.closed", { date: shortDate(closure.date, t.locale, true) })}</strong>{" "}
          {t("board.pickAnother")}
          {closure.reason && <div className="mt-0.5 text-amber-700">{closure.reason}</div>}
        </div>
      )}

      {memberRates && !loading && (
        <div className="rounded-lg border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm text-brand-800">
          <strong>{t("board.memberTitle")}</strong> {t("board.memberBody")}
        </div>
      )}

      {/* Availability grid */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">
          {t("board.loading")}
        </div>
      ) : availability && availability.length > 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        {/* The grid scrolls sideways on a phone; its key below does not, so it is read whole at any width (audit DSC-21). */}
        <div ref={gridRef} tabIndex={-1} className="overflow-x-auto rounded-t-xl focus:outline-none" data-testid="board-grid">
          <table className="w-full min-w-[900px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left">
                <th className="sticky left-0 z-10 bg-slate-50 px-3 py-2 font-semibold">
                  {/* Each row's own noun where they share one ("Lane", "Boat"), not always "Court" (audit DSC-09, COM-05). */}
                  {sharedNoun ? capitalise(nounOf(availability[0].court.id)) : t("board.court")}
                </th>
                {availability[0].slots.map((slot) => (
                  <th key={slot.minute} data-minute={slot.minute} className="px-1 py-2 text-center font-medium text-slate-500">
                    {startLabel(slot.minute)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {anyRow && (
                <tr className="border-b border-slate-200 bg-brand-50/40">
                  <td className="sticky left-0 z-10 whitespace-nowrap bg-brand-50 px-3 py-2 font-medium">
                    {onArrival ? t("bowl.anyLane") : anyLabel}
                    <span className="block text-xs font-normal text-slate-600">
                      {onArrival ? t("bowl.anyLaneHint") : t("board.anyCourtHint")}
                    </span>
                  </td>
                  {anyRow.map((slot) => {
                    const isSelected =
                      selection?.courtId === ANY_COURT && slot.minute < selection.start + selection.length && slot.minute + grid > selection.start;
                    const shut = !slot.available && !isSelected;
                    const anyWhy = shut ? (closure || isPastSlot(date, slot.minute / 60, zone) ? whyNot(slot) : t("board.anyNone")) : "";
                    const anyRowName = onArrival ? t("bowl.anyLane") : anyLabel;
                    return (
                      // A disabled cell hears no tap: its cell does, and says why (B265).
                      <td
                        key={slot.minute}
                        className="p-1 text-center"
                        onClick={shut ? () => explain(`${ANY_COURT}:${slot.minute}`, anyRowName, slot.minute, anyWhy) : undefined}
                      >
                        <button
                          data-cell={`${ANY_COURT}:${slot.minute}`}
                          disabled={shut}
                          onClick={(e) => tapCell(ANY_COURT, slot.minute, e.detail === 0)}
                          aria-label={
                            slot.available || isSelected
                              ? t("board.cellName", {
                                  row: onArrival ? t("bowl.anyLane") : anyLabel,
                                  time: formatMinute(slot.minute, t.locale),
                                  shows: onArrival ? slot.courts : slot.rate === 0 ? t("price.free") : plainAmount(slot.rate),
                                })
                              : t("board.cellName", { row: onArrival ? t("bowl.anyLane") : anyLabel, time: formatMinute(slot.minute, t.locale), shows: t("board.anyNone") })
                          }
                          title={
                            slot.available
                              ? onArrival
                                ? t.plural("bowl.lanesFree", slot.courts, { time: formatMinute(slot.minute, t.locale) })
                                : t.plural("board.anyFree", slot.courts, {
                                    time: formatMinute(slot.minute, t.locale),
                                    rate: slot.rate,
                                  })
                              : anyWhy
                          }
                          aria-pressed={isSelected}
                          className={`h-11 w-11 rounded-md text-xs font-medium transition disabled:pointer-events-none sm:h-9 ${
                            isSelected ? SLOT_PICKED : !slot.available ? SLOT_TAKEN : SLOT_FREE
                          }`}
                        >
                          {isSelected && <PickedTick />}
                          {/* Lanes given on arrival: how many are free then, not a price by the hour. */}
                          {slot.available || isSelected ? (onArrival ? slot.courts : slot.rate === 0 ? t("price.free") : plainAmount(slot.rate)) : "—"}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              )}
              {!onArrival && headed.map(({ court, slots, heading, under, policy, launch }) => (
                <Fragment key={court.id}>
                {heading && (
                  // Kinds of the same thing under one heading: "Kayaks", then each kind.
                  <tr
                    className="border-b border-slate-100 bg-slate-50/60"
                    data-testid={`heading-${court.id}`}
                    data-focus={focusHeading === heading.toLowerCase() ? "true" : undefined}
                    ref={focusHeading === heading.toLowerCase() ? showHeading : undefined}
                  >
                    <th
                      scope="rowgroup"
                      colSpan={slots.length + 1}
                      className={`sticky left-0 z-10 px-3 py-1.5 text-left text-xs font-semibold uppercase tracking-wide ${
                        focusHeading === heading.toLowerCase() ? "bg-amber-100 text-amber-900" : "bg-slate-50 text-slate-600"
                      }`}
                    >
                      {heading}
                    </th>
                  </tr>
                )}
                <tr className="border-b border-slate-100 last:border-0">
                  <td className={`sticky left-0 z-10 whitespace-nowrap bg-white py-2 pr-3 font-medium ${under ? "pl-6" : "pl-3"}`}>
                    {court.name}
                    <div className="text-xs font-normal text-slate-500">
                      {court.offPeakRate === 0 && court.peakRate === 0 && !court.lights?.perHour && !(court.rateChanges ?? []).some((change) => !!change.peakLights?.lights?.perHour)
                        ? t("price.free")
                        : t(court.perPlayer ? "board.rateRangePlayer" : "board.rateRange", { from: court.offPeakRate, to: plainAmount(court.peakRate) })}
                      {isShared(court) && ` · ${t("board.places", { n: court.capacity })}`}
                      {isHire(court) && ` · ${t(hiredByItem(court) ? "board.depositEach" : "board.depositLine", { amount: court.deposit })}`}
                    </div>
                    {/* A launch or tide window narrows the day (ADR 0037): where it is, and by when a hire must be back. */}
                    {launch && (
                      <div className="text-xs font-normal text-sky-700" data-testid={`launch-${court.id}`}>
                        {launch.windows.length > 0
                          ? launch.windows
                              .map((w) => {
                                const launchText = t("wtr1.board.launch", { window: `${formatMinute(w.start, t.locale)}–${formatMinute(w.end, t.locale)}` });
                                return launch.returnBuffer > 0 && w.end - launch.returnBuffer > w.start
                                  ? `${launchText}, ${t("wtr1.board.back", { back: formatMinute(w.end - launch.returnBuffer, t.locale) })}`
                                  : launchText;
                              })
                              .join(" · ")
                          : t("wtr1.board.none")}
                      </div>
                    )}
                    {/* What its rules ask for first, as search says it. */}
                    {policy.needs && (
                      <NeedsLabel t={t} needs={policy.needs} lines={eligibility?.[policy.needs]} people={people} variant="line" />
                    )}
                  </td>
                  {slots.map((slot) => {
                    const isSelected =
                      selection?.courtId === court.id && slot.minute < selection.start + selection.length && slot.minute + grid > selection.start;
                    const shared = isShared(court);
                    const left = slot.capacity - slot.booked;
                    const level = busyness(slot.booked, slot.capacity);
                    // By the game, the waiting list (by time) is not offered.
                    const queue = !policy.gameMinutes && canQueue(slot, date, zone);
                    // Partly held: a booking may still start in it, or run into it.
                    const pickable = slot.available || (slot.partly === true && !slot.outside);
                    // What the cell shows, which begins its name (WCAG 2.5.3); its row and time come first in the name.
                    const shows = slot.partly
                      ? "½"
                      : !slot.available
                        ? queue
                          ? "+"
                          : "—"
                        : shared
                          ? String(left)
                          : policy.gameMinutes
                            ? "✓"
                            : slot.rate === 0
                              ? t("price.free")
                              : plainAmount(slot.rate);
                    const badge = slot.available && slot.lastMinute ? t("lm.badge", { n: slot.lastMinute }) : "";
                    const shut = !pickable && !queue && !isSelected;
                    return (
                      // A disabled cell hears no tap: its cell does, and says why (B265).
                      <td
                        key={slot.minute}
                        className="p-1 text-center"
                        onClick={shut ? () => explain(`${court.id}:${slot.minute}`, court.name, slot.minute, whyNot(slot)) : undefined}
                      >
                        <button
                          data-cell={`${court.id}:${slot.minute}`}
                          data-queue={!pickable && !isSelected && queue ? "true" : undefined}
                          disabled={shut}
                          onClick={(e) =>
                            pickable || isSelected
                              ? tapCell(court.id, slot.minute, e.detail === 0)
                              : setWaitlistSlot({ court, minute: slot.minute, length: grid })
                          }
                          aria-label={
                            pickable || isSelected
                              ? t("board.cellName", { row: court.name, time: formatMinute(slot.minute, t.locale), shows: badge ? `${shows} ${badge}` : shows })
                              : queue
                                ? // The + is a button of its own: named by what it shows and what it does, not only by its tooltip (audit COM-11).
                                  t("board.queueName", { row: court.name, time: formatMinute(slot.minute, t.locale), shows })
                                : t("board.cellName", { row: court.name, time: formatMinute(slot.minute, t.locale), shows: t("board.unavailable") })
                          }
                          title={
                            slot.partly
                              ? t("board.partlyHint")
                              : !slot.available
                                ? queue
                                  ? t("board.queueHint")
                                  : whyNot(slot)
                                : shared
                                  ? t("board.sharedSlot", {
                                      time: formatMinute(slot.minute, t.locale),
                                      rate: slot.rate,
                                      left,
                                      capacity: slot.capacity,
                                      level: t(`busy.${level}` as Phrase),
                                    })
                                  : t("board.plainSlot", {
                                      time: formatMinute(slot.minute, t.locale),
                                      rate: slot.rate,
                                    })
                          }
                          aria-pressed={isSelected}
                          className={`h-11 w-11 rounded-md text-xs font-medium transition disabled:pointer-events-none sm:h-9 ${
                            isSelected
                              ? SLOT_PICKED
                              : slot.partly
                                ? "bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-300 hover:bg-brand-100"
                                : !slot.available
                                  ? queue
                                    ? "cursor-pointer bg-hatch text-slate-600 hover:bg-amber-100 hover:bg-none hover:text-amber-800"
                                    : SLOT_TAKEN
                                  : shared
                                    ? BUSY_STYLES[level]
                                    : SLOT_FREE
                          }`}
                        >
                          {isSelected && <PickedTick />}
                          {shows}
                          {badge && (
                            <span className={`block text-[9px] font-semibold leading-none ${isSelected ? "text-on-accent" : "text-amber-700"}`}>
                              {badge}
                            </span>
                          )}
                        </button>
                      </td>
                    );
                  })}
                </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
          {/* Why a tapped cell cannot be chosen (B265): said as it changes, under the grid, and at the foot of a phone's
              screen where the booking sheet would be, the bottom bar kept off while it shows. */}
          <div role="status" data-testid="board-why-region">
            {why && why.date === date && !selection && (
              <div
                data-testid="board-why"
                data-bottom-action
                className="fixed inset-x-3 bottom-3 z-30 flex items-center justify-between gap-3 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm text-slate-800 shadow-lg sm:static sm:inset-auto sm:z-auto sm:rounded-none sm:border-0 sm:border-t sm:border-slate-100 sm:shadow-none"
              >
                <span>{why.text}</span>
                <button
                  type="button"
                  onClick={() => setWhy(null)}
                  className="min-h-11 min-w-11 rounded-md px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50 sm:min-h-0 sm:min-w-0 sm:py-1"
                >
                  {t("board.whyOk")}
                </button>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 px-4 py-2 text-xs text-slate-600" data-testid="board-legend">
            {/* Each key is a small cell drawn as the grid draws its own, wider than tall and with what the cell shows inside, so
                none reads as a checkbox to tick. */}
            <span className="inline-flex items-center gap-1.5">
              {/* What the number in a free cell is: its price, or for lanes given on arrival how many are free. */}
              <LegendCell className="bg-white text-slate-900 ring-1 ring-inset ring-brand-300">{onArrival ? "3" : "12"}</LegendCell>
              {onArrival ? t("board.legendLanes") : t("board.legendCell", { len: lengthLabel(t, grid) })}
            </span>
            {!onArrival && availability.some(({ court }) => !!court.lights?.perHour || (court.rateChanges ?? []).some((change) => !!change.peakLights?.lights?.perHour)) && (
              <span>{t("board.lightsNote")}</span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <LegendCell className="bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-300">12</LegendCell>
              {t("board.legendPartly")}
            </span>
            {hasShared && (
              <span className="inline-flex items-center gap-1.5">
                <LegendCell className="bg-amber-100 text-amber-800 ring-1 ring-inset ring-amber-400">3</LegendCell>
                {t("board.legendShared")}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <LegendCell className="bg-accent font-semibold text-on-accent ring-2 ring-slate-900">✓</LegendCell>
              {t("board.legendSelected")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <LegendCell className="bg-hatch text-slate-500">—</LegendCell>
              {t("board.legendTaken")}
            </span>
            {hasQueue && (
              <span className="inline-flex items-center gap-1.5" data-testid="legend-queue">
                <LegendCell className="bg-hatch text-slate-600">+</LegendCell>
                {t("board.legendQueue")}
              </span>
            )}
            {hasUnsupervised && <span>{t("sv1.slotNoSupervisor")}</span>}
          </div>
        </div>
      ) : error ? null : (
        // Only when the times were read and there are none: a failed read says so above, with Try again (audit DSC-07).
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">
          {t("board.noCourts", { sport: sportLabel(t, sport).toLowerCase() })}
        </div>
      )}

      {/* Booking bar: a bottom sheet on a phone, with room below the grid to scroll every row clear of it. */}
      {selection && selectedCourt && picked && <div aria-hidden="true" className="h-[60vh] sm:hidden" />}
      {selection && selectedCourt && picked && (
        <BookingForm
          t={t}
          venueName={venueName}
          contact={contact}
          payNote={payNote}
          here={here}
          error={bookingError}
          errorOwn={bookingErrorOwn}
          onClose={() => {
            // Escape or the ×: back to the time it was opened from (audit SYS-A9).
            focusAfter.current = { cell: cellOf(selection), queueToo: true };
            setSelection(null);
          }}
          court={selectedCourt}
          date={date}
          startPlaces={initial?.places}
          startWeeks={initial?.weeks}
          challenge={challenge}
          source={source}
          selection={selection}
          starts={picked.starts}
          policy={picked.policy}
          mayOverride={mayOverride && selection.courtId !== ANY_COURT}
          atCounter={atCounter}
          guestsOfMembers={atCounter && guestsOfMembers}
          checkInToday={date === todayISO(zone)}
          onChange={setSelection}
          maxWeeks={maxWeeks}
          alsoFree={alsoFree}
          concessions={concessions.filter(
            (c) =>
              (c.sport === null || c.sport === selectedCourt.sport) &&
              !(c.offPeakOnly && coveredCells(selection.courtId).some((cell) => cell.peak))
          )}
          lastMinute={lastMinute}
          codeWithConcession={stacking === "promotion"}
          onBooked={(c) => {
            setBookingError(null);
            // Opened from the dashboard's day list (`desk=1`): back to it, the new booking picked out, unless the check-in asked for did not go.
            if (c.counter && fromDesk() && !c.counter.notIn) return counterNavigation.to(c.counter.dayList);
            // Once the confirmation closes: the time booked where it can take the focus (not its waiting list), else the heading.
            focusAfter.current = { cell: cellOf(selection), queueToo: false };
            setConfirmation(c);
            setSelection(null);
            loadAvailability();
          }}
          onError={(msg, own) => {
            setBookingError(msg);
            setBookingErrorOwn(own === true);
            loadAvailability();
          }}
          takeFocus={formTakesFocus}
          termsMemo={termsMemo}
        />
      )}

      {waitlistSlot && (
        <SlotWaitlistModal
          t={t}
          court={waitlistSlot.court}
          date={date}
          minute={waitlistSlot.minute}
          length={waitlistSlot.length}
          onClose={() => setWaitlistSlot(null)}
          atCounter={atCounter}
        />
      )}

      {confirmation && (
        <ConfirmationModal t={t} confirmation={confirmation} contact={contact} onClose={() => setConfirmation(null)} />
      )}
    </div>
  );
}

function BookingForm({
  t,
  venueName,
  contact = null,
  payNote = null,
  here,
  error = null,
  errorOwn = false,
  onClose,
  court,
  date,
  startPlaces,
  startWeeks,
  challenge = null,
  source = null,
  selection,
  starts,
  policy,
  mayOverride = false,
  atCounter = false,
  guestsOfMembers = false,
  checkInToday = false,
  onChange,
  maxWeeks = MAX_RECUR_WEEKS,
  alsoFree = [],
  concessions = [],
  lastMinute = 0,
  codeWithConcession = false,
  onBooked,
  onError,
  takeFocus,
  termsMemo,
}: {
  t: T;
  venueName: string;
  /** The venue's number, shown under a refusal (lib/venue-contact.ts). */
  contact?: VenueContactInfo | null;
  /** How to pay the venue, in its own words: shown with the payment part to a customer, not at the counter (B316). */
  payNote?: string | null;
  /** The venue page with this choice in its address (lib/booking-address.ts): where a sign-in or an account detour comes back to. */
  here: string;
  /** Why the last try was refused: said in the form, by the button, and given the focus. */
  error?: string | null;
  /** Closes the form, letting the time go: the sheet's ×. */
  onClose: () => void;
  court: Court;
  date: string;
  /** How many people a search asked room for (`places` in the address): where the form counts places or players, it starts there. */
  startPlaces?: number;
  /** Weeks to repeat, from a weekly game carried on (`weeks` in the address): the repeat starts there, held to the venue's most. */
  startWeeks?: number;
  /** A ladder challenge this booking is for (the venue page's `challenge=`): said in the form, and sent so the booking is attached once confirmed. */
  challenge?: ForChallenge | null;
  /** Where the visitor came from (Props `source`): sent with an online booking, never the counter's. */
  source?: Props["source"];
  selection: Selection;
  /** Where a booking may start on this court, and the longest from each. */
  starts: StartOption[];
  /** What this court allows: lengths, and its usual one. */
  policy: PublicPolicy;
  /** A manager of this venue, who may book outside its rules. */
  mayOverride?: boolean;
  /** The venue's own staff at the counter, who may book for a child the venue knows (lib/participant-bookings.ts). */
  atCounter?: boolean;
  /** At the counter of a members-only or private venue: staff say whether the person is a walk-in customer or a member's or resident's guest (lib/guest-invites.ts). */
  guestsOfMembers?: boolean;
  /** The day booked is today at the venue: the counter may check them in as it books. */
  checkInToday?: boolean;
  onChange: (s: Selection) => void;
  /** The most weeks one weekly booking may run here. */
  maxWeeks?: number;
  /** Other courts free for the same time, to book with this one as one. */
  alsoFree?: Court[];
  /** Concession prices that apply to this time on this court. */
  concessions?: Concession[];
  /** Percent off the time picked, for booking it now. */
  lastMinute?: number;
  /** The venue lets a promo code go with a concession price, where the code allows it (lib/discounts.ts). */
  codeWithConcession?: boolean;
  onBooked: (c: Confirmation) => void;
  /** `own`: a refusal the person puts right in the form, which is shown without the venue's number to call. */
  onError: (msg: string, own?: boolean) => void;
  /** The error shown is one the person puts right here (`onError`'s `own`). */
  errorOwn?: boolean;
  /** True when the form was opened from the keyboard: it takes focus once, on opening, so the next Tab is inside it. */
  takeFocus?: React.MutableRefObject<boolean>;
  /** The venue's booking terms as the grid has read them, for the next form (B98). */
  termsMemo?: TermsMemo;
}) {
  const { start, length } = selection;
  const end = start + length;
  // Online only, on a court of the ladder's sport.
  const forChallenge = !atCounter && challenge && court.sport === challenge.sport ? challenge : null;
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!takeFocus?.current) return;
    takeFocus.current = false;
    formRef.current?.focus();
  }, [takeFocus]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  // At the counter: a walk-in customer (nobody's guest), or a member's or resident's guest, by the host's number.
  const [asGuest, setAsGuest] = useState(false);
  const [hostPhone, setHostPhone] = useState("");
  // News from this venue: asked, never ticked for them (lib/marketing.ts).
  const [marketing, setMarketing] = useState(false);
  const [chosenWeeks, setWeeks] = useState(startWeeks ?? 1);
  // Never more than the venue lets one weekly booking run (known once its rules have loaded).
  const weeks = Math.min(chosenWeeks, maxWeeks);
  // Other courts booked with this one, at the same time.
  const [more, setMore] = useState<number[]>([]);
  // How many from each other shared resource chosen (another kind of kit).
  const [moreCount, setMoreCount] = useState<Record<number, number>>({});
  useEffect(() => {
    setMore([]);
    setMoreCount({});
  }, [court.id, start, length, date]);
  const moreChosen = alsoFree.filter((c) => more.includes(c.id));
  // Other kinds under the same heading as this one ("Kayaks"): offered first, and the list opens on them.
  const kindsUnderHeading = !!court.heading && alsoFree.some((c) => c.heading?.toLowerCase() === court.heading!.toLowerCase());
  const countOf = (c: Court) => moreCount[c.id] ?? 1;
  // A manager booking outside the court's rules: any start, any length; what holds the court still decides.
  const [override, setOverride] = useState(false);
  // A concession price: that share off the court time, shown at the counter.
  const [concessionId, setConcessionId] = useState<number | null>(null);
  const concession = concessions.find((c) => c.id === concessionId) ?? null;
  // How many: players on a court priced per player, or places on a shared
  // facility (people on a gym floor, kayaks from a fleet); the price is for each.
  const shared = court.capacity > 1;
  const mostPlayers = placesPerBooking(court);
  const counted = mostPlayers > 1;
  // From a search for several people (`places`), where this form counts them.
  const [players, setPlayers] = useState(counted && startPlaces ? Math.min(startPlaces, mostPlayers) : shared ? 1 : 2);
  // Sold by the game: how many games (the form below offers those that fit).
  const games = gameRules(policy) ? (selection.games ?? 1) : undefined;

  // People the signed-in adult manages, booked for by them (lib/participant-bookings.ts; ADR 0023):
  // each ticked takes a place, and the adult one too where they take part.
  const [people, setPeople] = useState<{ id: number; displayName: string }[]>([]);
  const { forIds, meToo, choose: chooseWho } = useStartingWho(people);
  // At the counter: children the venue knows with a guardian on this number, chosen by staff.
  const [counterPeople, setCounterPeople] = useState<PickedParticipant[]>([]);
  const [holderToo, setHolderToo] = useState(false);
  const named = atCounter ? counterPeople.map((p) => p.id) : forIds;
  const customerTakesPart = atCounter ? holderToo : meToo;
  // Several courts: who is on which (lib/people-per-court.ts), each person on one, the first court unless moved.
  const [courtOf, setCourtOf] = useState<CourtOf>({});
  const groupIds = moreChosen.length > 0 ? [court.id, ...moreChosen.map((c) => c.id)] : null;
  const split = groupIds ? splitByCourt({ courtIds: groupIds, named, customerTakesPart, courtOf }) : null;
  // On this court: everybody named, or in a group those on it (nobody named there: the party, as many as said).
  const persons = split ? Math.max(1, namedOn(split[0])) : named.length + (named.length === 0 || customerTakesPart ? 1 : 0);
  // Booked only for others: a membership does not price it (docs/features/pricing.md#memberships-and-member-rates).
  const forOthers = named.length > 0 && (split ? !customerAnywhere(split) : !customerTakesPart);
  // The people a booking online names, for its quote: one court, the account's own people.
  const peopleKey =
    !atCounter && !split && named.length > 0 ? `&participantIds=${named.join(",")}${customerTakesPart ? "&customerTakesPart=1" : ""}` : "";
  // A promo code, checked with the price before booking (app/api/quote), so nobody is booked at full price by surprise.
  const [promoCode, setPromoCode] = useState("");
  // A customer's counter code for a first-time offer, as staff looked it up (components/CounterPromoEntry.tsx, ADR 0110):
  // the permission's id, which only this member of staff may quote and book with.
  const [counterPromo, setCounterPromo] = useState<AppliedCounterPromo | null>(null);
  const clearCounterPromo = useCallback(() => setCounterPromo(null), []);
  const proofAllowed = Boolean(atCounter && weeks === 1 && !groupIds && named.length === 0 && court.id !== ANY_COURT && !concession && !asGuest);
  const proofAsked = proofAllowed && counterPromo ? String(counterPromo.permissionId) : "";
  const proofPhone = proofAsked ? phone.trim() : "";
  const promoAsked = !concession || codeWithConcession ? promoCode.trim() : "";
  // The price, as the server will charge it: worked out there, shown before booking.
  const [quote, setQuote] = useState<Quote | null>(null);
  const moreKey = moreChosen.map((c) => (c.capacity > 1 ? `${c.id}:${countOf(c)}` : String(c.id))).join(",");
  useEffect(() => {
    let live = true;
    setQuote(null);
    // The activity too: a court booked for several is priced for the one picked.
    const where = court.id === ANY_COURT ? `venueId=${court.venueId}&sport=${court.sport}` : `courtId=${court.id}&sport=${court.sport}`;
    const timer = setTimeout(() => {
      fetch(
        `/api/quote?${where}&date=${date}&start=${start}${games !== undefined ? `&games=${games}` : `&end=${end}`}${counted ? `&players=${players}` : ""}${moreKey ? `&also=${moreKey}` : ""}${
          // A weekly booking: every week priced on its own date (a dated price change, a peak week), as the booking will be.
          weeks > 1 ? `&weeks=${weeks}` : ""
        }${
          // Who takes part, so each person's own membership prices their place as the booking will (lib/entitlements.ts).
          peopleKey ? peopleKey : forOthers ? "&forOthers=1" : ""
        }${promoAsked ? `&promoCode=${encodeURIComponent(promoAsked)}` : ""}`,
        { cache: "no-store", ...(proofAsked && promoAsked && /^[+0-9 -]{7,20}$/.test(proofPhone) ? { headers: { "x-counter-promo-permission": proofAsked, "x-counter-promo-phone": proofPhone } } : {}) }
      )
        .then((res) => readJson(res))
        .then((data) => live && typeof data.total === "number" && setQuote({ others: [], ...data }))
        .catch(() => {});
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [court.id, court.venueId, court.sport, counted, date, start, end, games, players, moreKey, forOthers, peopleKey, promoAsked, weeks, proofAsked, proofPhone]);
  // A concession for one person's place (lib/entitlements.ts): whose, among those taking part; off their place's share alone.
  const onePlace = concession?.scope === "participant";
  const whoCanHave: { id: number | null; name: string }[] = [
    ...(customerTakesPart || named.length === 0 ? [{ id: null, name: t("ent.form.mine") }] : []),
    ...named.map((id) => ({ id, name: (atCounter ? counterPeople.find((p) => p.id === id) : people.find((p) => p.id === id))?.displayName ?? "" })),
  ];
  const [concessionFor, setConcessionFor] = useState<number | null | undefined>(undefined);
  const concessionPerson = whoCanHave.some((w) => w.id === concessionFor) ? concessionFor! : (whoCanHave[0]?.id ?? null);
  const percentOff = onePlace ? 0 : (concession?.percent ?? 0);
  const placeOff = onePlace && quote && pricedByQuantity(court) ? ((quote.court / Math.max(1, players)) * (concession?.percent ?? 0)) / 100 : 0;
  // A code is off each court's time after its concession (lib/discounts.ts), by the booking's own arithmetic; one that
  // does not go with the concession chosen is refused here as the booking would refuse it.
  const usable = (p: QuotedPromo | null | undefined) => (promoAsked && p?.ok && (!concession || p.combinable) ? p : null);
  const refusalOf = (p: QuotedPromo | null | undefined): string | null =>
    !p ? null : !p.ok ? translateError(t, p) : concession && !p.combinable ? t("err.STK_NOT_COMBINABLE") : null;
  // A weekly booking: the code as the server checked each week (its own date, and its turn for the code's uses), so a
  // week it will not cover is priced and named without it before booking (lib/store.ts `quotePromoWeeks`).
  const seriesQuoted = weeks > 1 && quote?.series?.length === weeks ? quote.series : null;
  const bookedWeeks = seriesQuoted ? seriesQuoted.map((w, i) => ({ w, i })).filter(({ w, i }) => i === 0 || w.allowed) : null;
  const weekCode = (i: number) => usable(seriesQuoted ? seriesQuoted[i]?.promo : quote?.promo);
  // The code as it stands: on one booking, the quote's; on a weekly one, the first week it covers (none: the first week's refusal).
  const codeOk = bookedWeeks ? (bookedWeeks.map(({ i }) => weekCode(i)).find((c) => c !== null) ?? null) : usable(quote?.promo);
  const codeRefusal: string | null = !promoAsked || !quote?.promo ? null : codeOk ? null : refusalOf(seriesQuoted ? (seriesQuoted[0]?.promo ?? quote.promo) : quote.promo);
  const firstCode = bookedWeeks ? weekCode(0) : codeOk;
  const promoOff = firstCode && quote
    ? [
        quote.court - concessionOff(quote.court, percentOff) - placeOff,
        ...quote.others.filter((o) => more.includes(o.courtId)).map((o) => (o.court ?? o.total) - concessionOff(o.court ?? o.total, percentOff)),
      ].reduce(
        (sum, base) => sum + promoDiscount(firstCode, base),
        0
      )
    : 0;
  // A concession is off each court's time, not its setup and cleanup fees or its lights, rounded as the booking is charged
  // (lib/pricing.ts `priceWithConcession`, which the server's concession uses too); another court's fees and lights are
  // what its total holds beyond its court time.
  const othersPriced = (quote?.others ?? [])
    .filter((o) => more.includes(o.courtId))
    .reduce((sum, o) => sum + priceWithConcession({ court: o.court ?? o.total, fees: o.total - (o.court ?? o.total), lights: 0 }, percentOff), 0);
  const totalPrice = quote
    ? Math.round((priceWithConcession({ court: quote.court, fees: quote.fees, lights: quote.lights ?? 0 }, percentOff) - placeOff + othersPriced - promoOff) * 100) / 100
    : null;
  /** What the code takes off one week's court time, after its concession, as above (none where it does not cover that week). */
  const placeOffOn = (part: { court: number }) => (onePlace && pricedByQuantity(court) ? ((part.court / Math.max(1, players)) * (concession?.percent ?? 0)) / 100 : 0);
  const codeOffOn = (part: { court: number }, code: QuotedPromo | null): number =>
    code?.ok ? promoDiscount(code, part.court - concessionOff(part.court, percentOff) - placeOffOn(part)) : 0;
  /** This court's own price for one week's quote, with the concession and that week's code: how one week differs from another. */
  const courtPriced = (part: { court: number; fees: number; lights?: number }, code: QuotedPromo | null): number =>
    priceWithConcession({ court: part.court, fees: part.fees, lights: part.lights ?? 0 }, percentOff) - placeOffOn(part) - codeOffOn(part, code);
  const optionAt = starts.find((s) => s.minute === start);
  const lengths = optionAt ? startLengths(policy, optionAt) : lengthsUpTo(policy, length);
  // Sold by the game: the games that fit from this start for these players, and the lane held for them follows.
  const byGame = gameRules(policy);
  const gamePlayers = counted ? players : 1;
  const gameChoices = byGame ? gamesUpTo(byGame, gamePlayers, optionAt?.maxLength ?? Infinity) : [];
  useEffect(() => {
    if (!byGame) return;
    const fit = gameChoices.length > 0 ? gameChoices : [selection.games ?? 1];
    const g = fit.includes(selection.games ?? 1) ? (selection.games ?? 1) : fit[fit.length - 1];
    const held = gameHold(byGame, g, gamePlayers);
    if (g !== selection.games || held !== selection.length) onChange({ ...selection, games: g, length: held });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputed when what decides it changes
  }, [byGame?.gameMinutes, gamePlayers, selection.start, selection.games, selection.length, optionAt?.maxLength]);
  const [balance, setBalance] = useState<number | null>(null);
  const [payFromWallet, setPayFromWallet] = useState(false);
  // The price the server answered with when it differed from the one shown, once the customer has read it and pressed Book again.
  const [acceptedTotal, setAcceptedTotal] = useState<number | null>(null);
  const [passCode, setPassCode] = useState("");
  const [myPasses, setMyPasses] = useState<Pass[]>([]);
  // The promo code and the pass fold behind one link, for most have neither; open when the account holds a pass, once
  // something is typed in either, or when asked for (docs/features/booking.md#on-the-venue-page).
  const [codesAsked, setCodesAsked] = useState(false);
  const codesShown = codesAsked || myPasses.length > 0 || promoCode !== "" || passCode !== "";
  const promoField = useRef<HTMLInputElement>(null);
  const passField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (codesAsked) (promoField.current ?? passField.current)?.focus();
  }, [codesAsked]);
  // Which pass pays for whom (components/PassAllocation.tsx): one for the whole booking, or each person's own for their place.
  const [passChoice, setPassChoice] = useState<string[]>([]);
  // Whether the customer has chosen for themselves (a pass, another, or none): the form then stops choosing for them.
  const [passTouched, setPassTouched] = useState(false);
  // The passes to pay with: those chosen from the account's, or a code typed by a guest.
  const passCodes = myPasses.length > 0 ? passCodesOf(passChoice) : passCode.trim() !== "" ? [passCode.trim()] : [];
  // Company or school accounts here this customer may charge to (lib/accounts.ts).
  const [accounts, setAccounts] = useState<{ id: number; name: string }[]>([]);
  const [chargeTo, setChargeTo] = useState<number | null>(null);
  // The venue's waiver, where it has one (lib/waivers.ts).
  const [agreeWaiver, setAgreeWaiver] = useState(false);
  const [skipConflicts, setSkipConflicts] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  // Known to be signed out (not merely not known yet): offered a sign-in, for their credit and passes.
  const [signedOut, setSignedOut] = useState(false);
  const [remembered, setRemembered] = useState<string | null>(null);
  // Whether the account gives a name and a phone, to book as (components/BookingAs.tsx); null while asked.
  const [known, setKnown] = useState<boolean | null>(null);
  const [picked, setPicked] = useState<Picked>({});
  const [offered, setOffered] = useState<OfferedAddon[]>([]);
  const extras = pickedTotal(offered, picked);
  const withExtras = totalPrice === null ? null : Math.round((totalPrice + extras) * 100) / 100;
  const hasExtras = pickedList(picked).length > 0;
  const promoOffered = !concession || codeWithConcession;
  const passOffered = chargeTo === null && !hasExtras;
  // The places a pass may pay for, as the plan reads them (lib/pass-rules.ts), and what the booking takes.
  const passPlaces = whoCanHave.map((w) => ({ placeId: null, customer: w.id === null, participantId: w.id, name: w.id === null ? name || w.name : w.name }));
  const passPlayers = counted ? players : 1;
  // The pass the form chooses for the customer (ADR 0097): the one ending soonest that pays for the whole booking by itself,
  // for every week of it, on this booking's own number. Not at the counter, not with another court, extras or an account.
  const offer =
    !atCounter && passOffered && moreChosen.length === 0
      ? passToOffer(myPasses, {
          venueId: court.venueId,
          sport: court.sport,
          lastDate: addDays(date, 7 * (Math.max(1, weeks) - 1)),
          minutes: length,
          weeks,
          places: passPlaces,
          players: passPlayers,
          soldByPlace: pricedByQuantity(court),
          bookerName: name,
          phone,
          samePhone: (a, b) => phoneKey(a) === phoneKey(b),
        })
      : null;
  const offerCode = offer?.pass.code ?? "";
  useEffect(() => {
    if (passTouched || atCounter) return;
    setPassChoice(offerCode ? [offerCode] : []);
  }, [offerCode, passTouched, atCounter]);
  // What the chosen pass (or each person's) spends, and whether that pays for the whole booking: then nothing is to pay.
  const chosenPasses = passCodes.map((c) => myPasses.find((p) => p.code === c)).filter((p): p is Pass => !!p);
  const chosenPlan =
    passOffered && chosenPasses.length > 0 && chosenPasses.length === passCodes.length
      ? planPassSpends({ passes: chosenPasses, places: passPlaces, players: passPlayers, minutes: length, soldByPlace: pricedByQuantity(court), bookerName: name })
      : null;
  const chosenTotals = chosenPlan?.ok ? planTotals(chosenPlan.spends.map((s) => ({ ...s, units: s.units * Math.max(1, weeks) }))) : [];
  const lastDate = addDays(date, 7 * (Math.max(1, weeks) - 1));
  const paidByPass =
    moreChosen.length === 0 && chosenTotals.length > 0 && chosenTotals.every((x) => x.enough && x.pass.expiresOn >= lastDate) ? chosenTotals : null;
  // What is left to pay once the pass pays: nothing; otherwise the total.
  const payable = paidByPass ? 0 : withExtras;
  // A weekly booking's weeks, each at the price the booking will charge on its own date (B125): this week's total, moved by
  // what that week's court time, fees and lights come to against this week's (the server's quote for each date, never a
  // rule of ours). A later week its rules do not take is not booked, so not charged. Null until every week is priced.
  // A code on a weekly booking: on the weeks the server says it covers only, each week's own discount (9d).
  const weekLines =
    bookedWeeks && withExtras !== null && quote
      ? bookedWeeks.map(({ w, i }) => ({
          date: w.date,
          total: i === 0 ? withExtras : Math.round((withExtras + courtPriced(w, weekCode(i)) - courtPriced(quote, firstCode)) * 100) / 100,
          off: codeOffOn(w, weekCode(i)),
          // Why the code does not cover this week, where it was asked and does not.
          notCovered: promoAsked && !weekCode(i) ? (refusalOf(w.promo) ?? t("form.promoWeekNotChecked")) : null,
        }))
      : null;
  const weekTotals = weekLines ? weekLines.map((l) => l.total) : null;
  const seriesTotal = weekTotals ? Math.round(weekTotals.reduce((sum, w) => sum + w, 0) * 100) / 100 : null;
  const seriesPriceKey = weekLines?.map(l => `${l.date}:${Math.round(l.total * 100)}`).join(",") ?? "";
  const seriesPromoOff = weekLines ? Math.round(weekLines.reduce((sum, l) => sum + l.off, 0) * 100) / 100 : 0;
  // What the credit ticked pays of those weeks: week by week in order, each whole or not at all; null where no credit is used.
  const creditUsed = chargeTo === null && (hasExtras || passCodes.length === 0) && payFromWallet && balance !== null && balance > 0;
  const seriesCredit = creditUsed && weekTotals && withExtras !== null && withExtras > 0 ? creditOverWeeks(weekTotals, balance!) : null;
  const creditWeeks = seriesCredit?.covered ?? null;

  // Prefill contact details: from the account, or from this device's last booking.
  useEffect(() => {
    signedInUser()
      .then((user) => {
        if (!user) {
          setSignedOut(true);
          setKnown(false);
          // At the counter the device is the venue's: one customer's details are never offered to the next.
          const guest = atCounter ? null : rememberedGuest();
          if (guest) {
            setName((v) => v || guest.name);
            setPhone((v) => v || guest.phone);
            setEmail((v) => v || guest.email);
            setRemembered(guest.name);
          }
          // Signed out: no wallet and no passes to ask about (asking was a refused request with every guest's form).
          return null;
        }
        setSignedIn(true);
        setName((v) => v || user.name);
        setPhone((v) => v || user.phone);
        setEmail((v) => v || user.email);
        setKnown(accountGives(user));
        fetch(`/api/my/accounts?venueId=${court.venueId}`, { cache: "no-store" })
          .then((res) => (res.ok ? readJson(res) : null))
          .then((data) => data && setAccounts(data.accounts))
          .catch(() => {});
        fetch("/api/my/people", { cache: "no-store" })
          .then((res) => (res.ok ? readJson(res) : null))
          .then((data) => data && setPeople(data.people))
          .catch(() => {});
        // The wallet and the passes together, not one after the other: each is a round trip on mobile data.
        return Promise.all([
          fetch(`/api/my/wallet?venueId=${court.venueId}`, { cache: "no-store" })
            .then((res) => (res?.ok ? readJson(res) : null))
            .catch(() => null),
          fetch("/api/my/passes", { cache: "no-store" })
            .then((res) => (res?.ok ? readJson(res) : null))
            .catch(() => null),
        ]);
      })
      .then((both) => {
        if (!both) return;
        const [wallet, data] = both;
        if (wallet) setBalance(wallet.balance);
        if (!data) return;
        // Only passes that could actually pay for this court.
        setMyPasses(
          (data.passes as Pass[]).filter(
            (p) =>
              !p.unusableReason &&
              p.venueId === court.venueId &&
              (p.sport === null || p.sport === court.sport)
          )
        );
      })
      // Not known after all: the fields, as for a guest.
      .catch(() => setKnown((k) => k ?? false));
  }, [court.venueId, court.sport, atCounter]);

  // At the counter, opened from the staff booking sheet's *Full booking form*: the name, number and email typed there,
  // handed over in this tab and never in the address (CounterDesk.tsx `handOverDetails`), taken once.
  useEffect(() => {
    if (!atCounter || !fromDesk()) return;
    const handed = takeHandedDetails(court.venueId);
    if (!handed) return;
    setName((v) => v || handed.name);
    setPhone((v) => v || handed.phone);
    setEmail((v) => v || handed.email);
  }, [court.venueId, atCounter]);

  // A place for each person named, at least (a place is never shared by two people).
  useEffect(() => {
    if (counted && players < persons) setPlayers(Math.min(persons, mostPlayers));
  }, [counted, persons, players, mostPlayers]);
  // On another shared resource of a group, likewise for those put on it.
  const splitKey = split ? split.map((c) => `${c.courtId}:${namedOn(c)}`).join(",") : "";
  useEffect(() => {
    if (!split) return;
    const short = moreChosen.filter((c) => c.capacity > 1 && countOf(c) < namedOn(split.find((x) => x.courtId === c.id)!));
    if (short.length > 0)
      setMoreCount((was) => ({
        ...was,
        ...Object.fromEntries(short.map((c) => [c.id, Math.min(placesPerBooking(c), namedOn(split.find((x) => x.courtId === c.id)!))])),
      }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [splitKey]);

  // At the counter, what the last refusal lets staff do (lib/counter-policy.ts): take payment now (no-show
  // strikes, the guest limit), override it for this booking (a manager, where the venue allows), or ask a manager.
  const [counterOffer, setCounterOffer] = useState<{ payNow: boolean; policy: string | null; overridable: boolean; askManager: boolean; hard?: boolean; reasonMin?: number } | null>(null);
  const [counterExtra, setCounterExtra] = useState<{ paidAtCounter?: CounterMethod; overridePolicies?: string[]; overrideReason?: string; overrideWindow?: boolean; windowReason?: string }>({});
  // No method chosen until staff choose one: nothing is put down as cash by default (B78).
  const [payVia, setPayVia] = useState<CounterMethod | "">("");
  const [overrideWhy, setOverrideWhy] = useState("");
  // At the counter, today: checked in as soon as it is booked (a walk-in about to play).
  const [checkInNow, setCheckInNow] = useState(false);
  useEffect(() => {
    setCounterOffer(null);
    setCounterExtra({});
    setAcceptedTotal(null);
  }, [court.id, start, length, date, phone, weeks, asGuest, hostPhone, promoCode, counterPromo, concession?.id, withExtras, seriesPriceKey, skipConflicts, peopleKey, concessionPerson, players]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // At the counter the form's own button is *Book unpaid*: a method chosen for an earlier try is not carried into it.
    await send(atCounter ? { ...counterExtra, paidAtCounter: undefined } : counterExtra);
  }

  // A refusal is given the focus, so a screen reader says it and a phone scrolls the sheet to it.
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  // One key for this choice, sent with every try of it (lib/booking-attempts.ts): an answer lost on the way back and the
  // booking sent again finds the booking already made instead of making a second one (audit DSC-01). A new choice of
  // court, day, start or length is a new attempt with a new key.
  const attemptKey = useRef<string>(newAttemptKey());
  useEffect(() => {
    attemptKey.current = newAttemptKey();
  }, [court.id, start, length, date]);
  // The request did not get an answer (offline, a dropped connection, a proxy's error page): nothing here says it was booked,
  // the form keeps what was typed, and Try again sends the same attempt (audit DSC-07, DSC-08).
  const [notReached, setNotReached] = useState(false);
  // A request with this key that stopped after booking (B150): which bookings are theirs and how they stand, not an error line.
  const [stopped, setStopped] = useState<{ answer: StoppedAnswer; link: string | null } | null>(null);
  const lastExtra = useRef<typeof counterExtra>({});
  const notReachedRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (notReached) notReachedRef.current?.focus();
  }, [notReached]);

  async function send(extra: typeof counterExtra) {
    if (!atCounter && forIds.length === 0 && !meToo) {
      onError(t("pbk.nobody"), true);
      return;
    }
    if (counterPromo && (!proofAllowed || !promoAsked || !codeOk?.firstTime || withExtras === null)) {
      onError(t("err.PROMO_COUNTER_PROOF"));
      return;
    }
    lastExtra.current = extra;
    setNotReached(false);
    setStopped(null);
    setSubmitting(true);
    try {
      let res: Response;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the answer's shape is read field by field below
      let data: any;
      try {
        res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attemptKey: attemptKey.current,
          // ANY_COURT means "you pick": send the venue and sport instead.
          ...(court.id === ANY_COURT
            ? { venueId: court.venueId, sport: court.sport }
            : { courtId: court.id, sport: court.sport }),
          date,
          start,
          // By the game, how many; the lane is held for the venue's estimate of them.
          ...(games !== undefined ? { games } : { end }),
          ...(override ? { override: true } : {}),
          name,
          phone,
          email,
          weeks,
          skipConflicts,
          // The total the customer was shown, in cents: refused with the price now where it is another (nothing is kept).
          // Not for weeks (each week is priced on its own date), a court picked for them, or a concession (worked out there to the sen).
          ...(acceptedTotal !== null
            ? { expectedTotal: acceptedTotal }
            : weeks === 1 && court.id !== ANY_COURT && !concession && withExtras !== null
              ? { expectedTotal: Math.round(withExtras * 100) }
              : {}),
          // A weekly booking: each week's price as shown, by date, so that no week is charged above it (a code that does not
          // cover a week was shown so). The any-court quote is a price ceiling, not a court guarantee.
          // Whole-booking, all-day concessions use the same rounding as the server; off-peak and
          // individual-place concessions still need a date/person-specific server preview.
          ...(weeks > 1 && (!concession || (!onePlace && !concession.offPeakOnly)) && weekLines
            ? { expectedWeeks: Object.fromEntries(weekLines.map((l) => [l.date, Math.round(l.total * 100)])) }
            : {}),
          // On an account, paid on its invoice: not from credit or a pass.
          payFromWallet: chargeTo === null && (hasExtras || passCodes.length === 0) && payFromWallet,
          // One pass for the whole booking, or one person's own pass for each place (lib/pass-rules.ts).
          payWithPasses: chargeTo === null && !hasExtras && passCodes.length > 0 ? passCodes : undefined,
          ...(chargeTo !== null ? { chargeTo } : {}),
          ...(agreeWaiver ? { agreeWaiver: true } : {}),
          // On several courts, each court's own people; otherwise everybody on this one.
          ...(groupIds
            ? groupRequest({
                courtIds: groupIds,
                named,
                customerTakesPart,
                courtOf,
                places: Object.fromEntries(moreChosen.filter((c) => c.capacity > 1).map((c) => [c.id, countOf(c)])),
              })
            : named.length > 0
              ? { participantIds: named, customerTakesPart }
              : {}),
          // Not sent where it would be refused at once: a concession chosen where the venue gives one discount at a time.
          promoCode: ((!concession || codeWithConcession) && promoCode.trim()) || undefined,
          ...(proofAsked && promoAsked ? { counterPromoPermission: counterPromo!.permissionId } : {}),
          addons: pickedList(picked),
          marketing: email.trim() !== "" && marketing,
          ...(concession
            ? onePlace
              ? { placeConcessions: [{ participantId: concessionPerson, concessionId: concession.id }] }
              : { concessionId: concession.id }
            : {}),
          ...(counted ? { players } : {}),
          // At the counter: paid as it is booked, or a manager's override with its reason.
          ...(atCounter ? extra : {}),
          // At the counter: the person is a member's or resident's guest, not a walk-in customer.
          ...(atCounter && guestsOfMembers && asGuest && hostPhone.trim() !== "" ? { guestOf: hostPhone.trim() } : {}),
          // For a ladder challenge: attached to it once confirmed, through the same checks as its code (lib/ladders.ts `settleChallengeBooking`).
          ...(forChallenge ? { ladderChallengeId: forChallenge.id } : {}),
          // Where the visitor came from (lib/booking-source.ts): online only; the counter's is known by who books.
          ...(!atCounter && source?.via ? { via: source.via } : {}),
          ...(!atCounter && source?.tag ? { tag: source.tag } : {}),
        }),
        });
        data = await readJson(res);
      } catch {
        // No answer at all, or one that is not the app's on a success: whether it booked is not known here.
        setNotReached(true);
        return;
      }
      // An answer that is not the app's (a deploy's restart, an overloaded proxy): as unknown as no answer.
      if (!res.ok && isSiteBusy(data)) {
        setNotReached(true);
        return;
      }
      // This attempt's key went with other details (a number changed after a lost answer): the next try is a new attempt.
      if (!res.ok && data?.code === "ATTEMPT_KEY_TAKEN") attemptKey.current = newAttemptKey();
      // Booked before and stopped (or still being finished): said booking by booking, with what to do and not to book again.
      if (!res.ok && isStoppedAnswer(data?.stopped)) {
        setStopped({ answer: data.stopped, link: typeof data.link === "string" ? data.link : null });
        return;
      }
      if (atCounter)
        setCounterOffer(
          !res.ok && (data?.payNow === true || data?.overridable === true || data?.askManager === true || data?.hard === true)
            ? {
                payNow: data.payNow === true,
                policy: typeof data.policy === "string" ? data.policy : null,
                overridable: data.overridable === true,
                askManager: data.askManager === true,
                // A launch or tide window's refusal: the advisory window a manager may override with a reason, or a hard one (ADR 0046).
                ...(data.policy === "launch_window" ? { hard: data.hard === true, reasonMin: typeof data.reasonMin === "number" ? data.reasonMin : 15 } : {}),
              }
            : null
        );
      // Back to this very selection (any court too) once the phone or the games played are sorted out.
      if (!res.ok && accountDetour(data, here)) return;
      if (!res.ok && typeof data?.code === "string" && (data.code.startsWith("GUARD_") || data.code.startsWith("PBK_"))) throw new Error(explainGuard(t, data));
      // The price is not the one shown: nothing was booked or charged. The customer reads the new one, and pressing Book again accepts it.
      if (!res.ok && data?.code === "PRICE_CHANGED" && typeof data?.vars?.cents === "number") setAcceptedTotal(data.vars.cents);
      if (!res.ok) throw new Error(translateError(t, data) || t("form.failed"));
      if (!signedIn && !atCounter) {
        rememberGuest({ name, phone, email });
        // Listed on My Booking on this device, by its own link, with nothing typed again (lib/device-bookings.ts).
        if (typeof data.link === "string" && data.booking?.date)
          rememberBooking({ code: data.booking.code, date: data.booking.date, link: data.link, venue: data.venue?.name });
      }
      // At the counter: checked in as it is booked where asked (the desk's own check-in, refused as any is), and the day list it is on.
      let counter: Confirmation["counter"];
      if (atCounter && data?.booking?.code) {
        let notIn: string | null = null;
        if (checkInNow && checkInToday && weeks === 1) {
          const inRes = await fetch("/api/admin/check-in", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code: data.booking.code }),
          });
          if (!inRes.ok) notIn = t("fd.done.notIn", { reason: translateError(t, await readJson(inRes)) || t("form.failed") });
        }
        counter = { checkedIn: checkInNow && checkInToday && weeks === 1 && notIn === null, notIn, dayList: dayListUrl(data.booking.date, data.booking.code) };
      }
      onBooked({ ...data, signedIn, ...(counter ? { counter } : {}) });
    } catch (err) {
      onError(err instanceof Error ? err.message : t("form.failed"));
    } finally {
      setSubmitting(false);
    }
  }

  const phoneField = (
    <label className="flex flex-col text-xs font-medium text-slate-500">
      {t("form.phone")}
      <input
        required
        type="tel"
        inputMode="tel"
        autoComplete={atCounter ? "off" : "tel"}
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        placeholder={t("auth.phonePlaceholder")}
        className={`mt-1 w-36 rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-900 focus:border-brand-500 focus:outline-none ${TAP}`}
      />
    </label>
  );

  return (
    <form
      ref={formRef}
      tabIndex={-1}
      onSubmit={submit}
      // Escape closes the sheet, as the ×, and the focus goes back to the time (audit SYS-A9). A dialog inside it stops its own.
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        e.preventDefault();
        onClose();
      }}
      aria-label={t("q8b.form.label")}
      data-testid="booking-form"
      // Keeps the customer's bottom bar off while it is open (components/BottomNav.tsx, app/globals.css).
      data-bottom-action
      // A bottom sheet on a phone, scrolling inside and no taller than 60% of the screen, so the grid stays in
      // reach above it (audit R8 X2-6); on a wider screen it sits under the grid. Above the grid's sticky court
      // names either way, which would otherwise draw over it.
      className="fixed inset-x-0 bottom-0 z-30 max-h-[60vh] overflow-y-auto rounded-t-2xl border-t border-brand-200 bg-white p-4 pb-0 shadow-[0_-8px_24px_rgba(15,23,42,0.18)] sm:sticky sm:inset-x-auto sm:bottom-4 sm:z-20 sm:max-h-none sm:overflow-visible sm:rounded-xl sm:border sm:pb-4 sm:shadow-lg"
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[12rem] flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="font-semibold text-brand-700">{court.heading ? `${court.heading} · ${court.name}` : court.name}</div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("q8b.form.close")}
              title={t("q8b.form.close")}
              className="-mr-2 -mt-2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-2 text-xl leading-none text-slate-500 hover:bg-slate-100 hover:text-slate-800 sm:-mr-1 sm:-mt-1 sm:min-h-0 sm:min-w-0"
            >
              ×
            </button>
          </div>
          <div className="text-sm text-slate-600">
            {shortDate(date, t.locale, true)} · {displayClockRange(start, end)} ·{" "}
            {games !== undefined ? t.plural("bowl.gamesCount", games) : lengthLabel(t, length)} ·{" "}
            <span className="font-semibold text-slate-900">
              {withExtras === null ? t("quote.loading") : withExtras === 0 ? t("price.free") : `${money(withExtras)}`}
            </span>
          </div>
          {forChallenge && (
            <div className="text-xs font-medium text-brand-700" data-testid="for-challenge">
              {t("ofc2.lb.form.for", { name: forChallenge.opponent })}
              <span className="block font-normal text-slate-500">{t("ofc2.lb.form.note")}</span>
            </div>
          )}
          {quote && quote.fees > 0 && <div className="text-xs text-slate-500">{t("quote.fees", { amount: quote.fees })}</div>}
          {/* The court's lights, a line of their own: no code, concession or member's price takes anything off them. */}
          {quote && (quote.lights ?? 0) > 0 && (
            <div className="text-xs text-slate-500" data-testid="quote-lights">
              {t("lt.quote.lights", { amount: money(quote.lights!) })}
            </div>
          )}
          {quote && quote.billedMinutes !== length && quote.billedMinutes > 0 && (
            <div className="text-xs text-slate-500">{t("quote.billed", { len: lengthLabel(t, quote.billedMinutes) })}</div>
          )}
          {quote && !quote.allowed && !override && (
            <div className="text-xs font-medium text-amber-700">
              {translateError(t, quote)}
              {atCounter && (
                <span className="ml-2 inline-block align-middle">
                  <Suspense fallback={null}>
                    <CounterHelpTip place="counter.quote" venueId={court.venueId} />
                  </Suspense>
                </span>
              )}
            </div>
          )}
          {quote?.members && !atCounter && <MembershipEligibility lines={quote.members} date={date} onFollow={onClose} />}
          {remembered && (
            <button
              type="button"
              onClick={() => {
                forgetGuest();
                setRemembered(null);
                setName("");
                setPhone("");
                setEmail("");
              }}
              className="text-xs text-slate-500 underline"
            >
              {t("guest.notYou", { name: remembered })}
            </button>
          )}
          {isHire(court) && (
            <div className="text-xs text-amber-700">
              {/* A deposit for each item hired (lib/types.ts `hireDeposit`): what the counter will hold for the number chosen. */}
              {hiredByItem(court) && players > 1
                ? t("form.depositEach", { amount: court.deposit, total: hireDeposit(court, players), n: players })
                : t("form.depositNote", { amount: court.deposit })}
            </div>
          )}
        </div>
        <TimePicker
          t={t}
          selection={selection}
          starts={starts}
          lengths={lengths}
          override={override}
          onChange={onChange}
          games={byGame ? (gameChoices.length > 0 ? gameChoices : [selection.games ?? 1]) : undefined}
        />
        {/* Signed in, one line says who it books as; at the counter staff type the customer's own. */}
        <BookingAs t={t} known={atCounter ? false : known} name={name} phone={phone} email={email}>
          {/* At the counter the number comes first: it finds the venue's own customer (components/CounterDesk.tsx). */}
          {atCounter && phoneField}
          <label className="flex flex-col text-xs font-medium text-slate-500">
            {t("form.name")}
            <input
              required
              minLength={2}
              autoComplete={atCounter ? "off" : "name"}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("auth.namePlaceholder")}
              className={`mt-1 w-40 rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-900 focus:border-brand-500 focus:outline-none ${TAP}`}
            />
          </label>
          {!atCounter && phoneField}
          <label className="flex flex-col text-xs font-medium text-slate-500">
            {t("form.emailOptional")}
            <input
              type="email"
              autoComplete={atCounter ? "off" : "email"}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t("auth.emailPlaceholder")}
              className={`mt-1 w-44 rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-900 focus:border-brand-500 focus:outline-none ${TAP}`}
            />
          </label>
        </BookingAs>
        {atCounter && (
          <CounterLookup
            t={t}
            venueId={court.venueId}
            phone={phone}
            onUse={(c) => {
              setName(c.name);
              setPhone(c.phone);
              setEmail(c.email);
            }}
          />
        )}
        {more.length === 0 && signedOut && !atCounter && (
          // A weekly booking needs an account (SERIES_NEEDS_ACCOUNT): a guest is offered the sign-in, not a choice refused after the form.
          <p className="flex flex-col text-xs font-medium text-slate-500" data-testid="weekly-sign-in">
            {t("form.repeat")}
            <a href={`/login?next=${encodeURIComponent(here)}`} className={`mt-1 inline-flex items-center text-sm font-medium text-brand-700 underline ${TAP}`}>
              {t("err.SERIES_NEEDS_ACCOUNT")}
            </a>
          </p>
        )}
        {more.length === 0 && !(signedOut && !atCounter) && (
        <label className="flex flex-col text-xs font-medium text-slate-500">
          {t("form.repeat")}
          <select
            value={weeks}
            onChange={(e) => setWeeks(Number(e.target.value))}
            className={`mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-900 focus:border-brand-500 focus:outline-none ${TAP}`}
          >
            <option value={1}>{t("form.justOnce")}</option>
            {Array.from({ length: maxWeeks - 1 }, (_, i) => i + 2).map((w) => (
              <option key={w} value={w}>
                {t("form.weekly", { n: w })}
              </option>
            ))}
          </select>
        </label>
        )}
      </div>
      {atCounter && guestsOfMembers && (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span className="font-medium">{t("gc8.form.who")}</span>
          <label className="flex items-center gap-1">
            <input type="radio" name="gc8-who" checked={!asGuest} onChange={() => setAsGuest(false)} className="accent-brand-600" />
            {t("gc8.form.walkIn")}
          </label>
          <label className="flex items-center gap-1">
            <input type="radio" name="gc8-who" checked={asGuest} onChange={() => setAsGuest(true)} className="accent-brand-600" />
            {t("gc8.form.guest")}
          </label>
          {asGuest && (
            <>
              {/* The member's number, typed at the counter: the browser never fills in the staff member's own. */}
              <label className="flex items-center gap-1 font-medium">
                {t("gc8.form.hostPhone")}
                <input
                  required
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  value={hostPhone}
                  onChange={(e) => setHostPhone(e.target.value)}
                  className="w-36 rounded-md border border-slate-300 px-2 py-1 text-sm font-normal text-slate-900"
                />
              </label>
              <span className="text-slate-500">{t("gc8.form.note")}</span>
            </>
          )}
        </div>
      )}
      {atCounter && counterOffer && (
        <div className="mt-2 space-y-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-slate-700">
          {counterOffer.payNow && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{t("r9.form.payNow")}</span>
              <label className="flex items-center gap-1">
                {t("r9.form.payVia")}
                <select value={payVia} onChange={(e) => setPayVia(e.target.value as CounterMethod | "")} className="rounded-md border border-slate-300 px-1 py-0.5 text-xs">
                  <option value="">{t("einv.choose")}</option>
                  {COUNTER_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {t(`r9.form.via.${m}`)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={submitting || payVia === ""}
                onClick={() => {
                  if (payVia === "") return;
                  const next = { ...counterExtra, paidAtCounter: payVia };
                  setCounterExtra(next);
                  void send(next);
                }}
                className="rounded-md bg-accent px-2 py-1 font-semibold text-on-accent disabled:opacity-50"
              >
                {t("r9.form.payNowBook")}
              </button>
            </div>
          )}
          {counterOffer.policy === "launch_window" && counterOffer.hard && <p className="font-medium">{t("safe1.form.hard")}</p>}
          {counterOffer.policy === "launch_window" && counterOffer.overridable && <p>{t("safe1.form.offer", { min: counterOffer.reasonMin ?? 15 })}</p>}
          {counterOffer.overridable && counterOffer.policy && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{t("r9.form.override")}</span>
              <input
                value={overrideWhy}
                onChange={(e) => setOverrideWhy(e.target.value)}
                placeholder={t("r9.form.overrideReason")}
                aria-label={t("r9.form.overrideReason")}
                maxLength={300}
                className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1 text-xs"
              />
              <button
                type="button"
                disabled={submitting || overrideWhy.trim().length < (counterOffer.policy === "launch_window" ? (counterOffer.reasonMin ?? 15) : 5)}
                onClick={() => {
                  // A window is overridden by its own field and reason (lib/window-overrides.ts); the venue's policies by name.
                  const next =
                    counterOffer.policy === "launch_window"
                      ? { ...counterExtra, overrideWindow: true, windowReason: overrideWhy.trim() }
                      : {
                          ...counterExtra,
                          overridePolicies: [...new Set([...(counterExtra.overridePolicies ?? []), counterOffer.policy!])],
                          overrideReason: overrideWhy.trim(),
                        };
                  setCounterExtra(next);
                  void send(next);
                }}
                className="rounded-md bg-amber-600 px-2 py-1 font-semibold text-white disabled:opacity-50"
              >
                {t("r9.form.overrideBook")}
              </button>
            </div>
          )}
          {counterOffer.askManager && <p>{t("r9.form.askManager")}</p>}
        </div>
      )}
      {counted && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <label className="flex items-center gap-2">
            {t(shared ? "form.places" : "form.players")}
            {mostPlayers > 30 ? (
              // A venue that lets one booking take dozens: a number, not a list of them.
              <input
                type="number"
                min={1}
                max={mostPlayers}
                value={players}
                onChange={(e) => setPlayers(Math.max(1, Math.min(mostPlayers, Math.floor(Number(e.target.value)) || 1)))}
                className="w-20 rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-900"
              />
            ) : (
              <select
                value={players}
                onChange={(e) => setPlayers(Number(e.target.value))}
                className="rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-900"
              >
                {Array.from({ length: mostPlayers }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            )}
          </label>
          {quote && pricedByQuantity(court) && (
            <span className="text-slate-500">{t(shared ? "form.placesNote" : "form.playersNote", { n: players, price: money(quote.court / players) })}</span>
          )}
        </div>
      )}
      {concessions.length > 0 && (
        <div className="mt-2 text-xs text-slate-600">
          <label className="flex flex-wrap items-center gap-2">
            {t("form.price")}
            <select
              value={concessionId ?? ""}
              onChange={(e) => setConcessionId(e.target.value === "" ? null : Number(e.target.value))}
              className="rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-900"
            >
              <option value="">{t("form.standardPrice")}</option>
              {concessions.map((c) => (
                <option key={c.id} value={c.id}>
                  {t("form.concessionOption", { name: concessionWords(t, c).name, pct: c.percent })}
                </option>
              ))}
            </select>
          </label>
          {onePlace && whoCanHave.length > 1 && (
            <label className="mt-1 flex flex-wrap items-center gap-2">
              {t("ent.form.whose")}
              <select
                value={concessionPerson === null ? "" : String(concessionPerson)}
                onChange={(e) => setConcessionFor(e.target.value === "" ? null : Number(e.target.value))}
                className="rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-900"
              >
                {whoCanHave.map((w) => (
                  <option key={w.id ?? "me"} value={w.id === null ? "" : String(w.id)}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {onePlace && <p className="mt-1 text-slate-500">{t("ent.form.placeOnly")}</p>}
          {concession && <p className="mt-1 font-medium text-amber-800">{t("form.concessionProof", { proof: concessionWords(t, concession).proof })}</p>}
        </div>
      )}
      {alsoFree.length > 0 && weeks === 1 && !hasExtras && (
        <details className="mt-2 text-xs text-slate-600" open={more.length > 0 || kindsUnderHeading}>
          <summary className="cursor-pointer font-medium text-brand-700">
            {kindsUnderHeading && court.heading
              ? t("pre.alsoKindsOf", { heading: court.heading })
              : t(shared ? "form.alsoBookKinds" : "form.alsoBook")}
          </summary>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
            {alsoFree.map((c) => {
              const price = quote?.others.find((o) => o.courtId === c.id)?.total;
              return (
                <label key={c.id} className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    className="accent-brand-600"
                    checked={more.includes(c.id)}
                    // The most courts booked together, this one included.
                    disabled={!more.includes(c.id) && more.length + 1 >= MAX_GROUP_COURTS}
                    onChange={(e) => setMore(e.target.checked ? [...more, c.id] : more.filter((id) => id !== c.id))}
                  />
                  {c.name}
                  {c.capacity > 1 && more.includes(c.id) && (
                    <input
                      type="number"
                      min={1}
                      max={placesPerBooking(c)}
                      value={countOf(c)}
                      aria-label={t("form.howMany", { name: c.name })}
                      data-testid={`more-count-${c.id}`}
                      onChange={(e) => setMoreCount({ ...moreCount, [c.id]: Math.max(1, Math.min(placesPerBooking(c), Number(e.target.value) || 1)) })}
                      className="w-12 rounded border border-slate-300 px-1 py-0.5"
                    />
                  )}
                  {price !== undefined && ` · ${price === 0 ? t("price.free") : money(price)}`}
                </label>
              );
            })}
          </div>
          <p className="mt-1 text-slate-500">{t("form.alsoBookNote")}</p>
        </details>
      )}
      {mayOverride && (
        <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} className="accent-brand-600" />
          {t("form.override")}
        </label>
      )}
      {more.length === 0 && (
      <AddonPicker
        t={t}
        query={`${court.id === ANY_COURT ? `venueId=${court.venueId}&sport=${court.sport}` : `courtId=${court.id}`}&date=${date}&start=${start}&end=${end}`}
        picked={picked}
        onChange={setPicked}
        onList={setOffered}
      />
      )}
      {!atCounter && (
        <WhoTakesPart
          t={t}
          people={people}
          ids={forIds}
          meToo={meToo}
          onChange={chooseWho}
        />
      )}
      {atCounter && (
        <Suspense fallback={null}>
          <ParticipantPicker
            venueId={court.venueId}
            phone={phone}
            guardianName={name}
            many={{
              values: counterPeople,
              holderTakesPart: holderToo,
              onChange: (values, holder) => {
                setCounterPeople(values);
                setHolderToo(holder);
              },
            }}
          />
        </Suspense>
      )}
      {groupIds && (
        <PeoplePerCourt
          t={t}
          courts={[court, ...moreChosen].map((c) => ({ id: c.id, name: c.name }))}
          people={atCounter ? counterPeople : people.filter((p) => forIds.includes(p.id))}
          customer={customerTakesPart}
          customerLabel={t(atCounter ? "pbk2.holder" : "pbk2.me")}
          courtOf={courtOf}
          onChange={setCourtOf}
        />
      )}
      {/* Shown unless everybody this booking is for has agreed already (ADR 0085). */}
      <WaiverTick
        venueId={court.venueId}
        venueName={venueName}
        checked={agreeWaiver}
        onChange={setAgreeWaiver}
        self={customerTakesPart || named.length === 0}
        people={atCounter ? [] : named}
      />
      {accounts.length > 0 && (
        <label className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
          {t("form.whoPays")}
          <select
            value={chargeTo ?? ""}
            onChange={(e) => setChargeTo(e.target.value === "" ? null : Number(e.target.value))}
            className={`rounded-md border border-slate-300 px-2 py-1 text-sm text-slate-900 ${TAP}`}
          >
            <option value="">{t("form.payMyself")}</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {t("form.onAccount", { name: a.name })}
              </option>
            ))}
          </select>
        </label>
      )}
      {chargeTo === null && balance !== null && balance > 0 && (hasExtras || passCodes.length === 0) && (
        <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={payFromWallet}
            onChange={(e) => setPayFromWallet(e.target.checked)}
            className="accent-brand-600"
          />
          {t("form.payFromCredit", { amount: balance })}
        </label>
      )}
      {/* A weekly booking: what the weeks come to, and what the credit ticked will pay of it. Credit pays a week whole or not
          at all, week by week in order (lib/store.ts payBookingFromWallet), so it may pay for some weeks and not the rest
          (audit FAM-20), each week at its own price (B125). Said, not changed. */}
      {weeks > 1 && seriesTotal !== null && weekTotals !== null && !paidByPass && (
        <div className="mt-2 text-xs text-slate-700" data-testid="series-total">
          <p>{t("form.seriesTotal", { weeks, total: money(seriesTotal) })}</p>
          {creditWeeks !== null && (
            <p className={`mt-0.5 font-medium ${creditWeeks >= weekTotals.length ? "text-emerald-800" : "text-amber-800"}`} data-testid="series-credit">
              {creditWeeks >= weekTotals.length
                ? t("form.creditCovers", { weeks: weekTotals.length })
                : creditWeeks === 0
                  ? t("form.creditNone", { balance: money(balance ?? 0), week: money(Math.min(...weekTotals)) })
                  : t("form.creditPart", { balance: money(balance ?? 0), covered: creditWeeks, weeks: weekTotals.length, left: money(seriesCredit?.left ?? 0) })}
            </p>
          )}
        </div>
      )}

      {/* How to pay the venue, in its own words, to a customer (staff at the counter take the payment themselves; B316). */}
      {!atCounter && <PaymentNote t={t} venue={venueName} note={payNote} className="mt-2" />}
      {/* One discount at a time unless the venue allows a code with a concession price, and the code does (lib/discounts.ts). */}
      {concession && !codeWithConcession && <p className="mt-2 text-xs text-slate-500">{t("stk.form.oneDiscount")}</p>}
      {/* One disclosure for the promo code and the pass together (audit DSC-23): it opens both fields where it is, and closes
          them again while nothing is typed in them. An account holding a pass that pays here sees them open, with no link. */}
      {(promoOffered || passOffered) && myPasses.length === 0 && promoCode === "" && passCode === "" && (
        <button
          type="button"
          onClick={() => setCodesAsked((open) => !open)}
          aria-expanded={codesShown}
          aria-controls="booking-codes"
          className="mt-2 min-h-9 pointer-coarse:min-h-11 text-xs font-medium text-brand-700 underline"
          data-testid="codes-ask"
        >
          {promoOffered && passOffered ? t("form.codesAsk") : promoOffered ? t("form.promoLabel") : t("form.passLabel")}
        </button>
      )}
      <div id="booking-codes">
      {codesShown && promoOffered && (
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <label htmlFor="promo-code">{t("form.promoLabel")}</label>
        <input
          id="promo-code"
          ref={promoField}
          value={promoCode}
          onChange={(e) => { setPromoCode(e.target.value.toUpperCase()); setCounterPromo(null); }}
          placeholder="RAYA20"
          className={`w-32 rounded-md border border-slate-300 px-2 py-1 font-mono focus:border-brand-500 focus:outline-none ${TAP}`}
        />
        {/* A first-time offer on the customer's counter code: one court, one date, their own place (ADR 0110). */}
        {atCounter && (proofAllowed ? (
          <Suspense fallback={null}>
            <CounterPromoEntry
              venueId={court.venueId}
              applied={counterPromo}
              onApplied={(applied) => { setPromoCode(applied.promo.code); setCounterPromo(applied); }}
              onCleared={clearCounterPromo}
            />
          </Suspense>
        ) : counterPromo ? (
          <span className="basis-full text-xs text-slate-600">{t("cpromo.singleOnly")}</span>
        ) : null)}
        {promoAsked !== "" &&
          (codeRefusal !== null ? (
            <span role="alert" className="basis-full text-red-700" data-testid="promo-refused">
              {codeRefusal} {t("q8a.promo.fix")}
            </span>
          ) : codeOk && weekLines ? (
            // A weekly booking: what the code takes off over the weeks it covers, and each week it does not, with why (9d).
            <div className="basis-full text-emerald-700" data-testid="promo-weeks">
              {t("form.promoWeeks", { code: codeOk.code, amount: money(seriesPromoOff), covered: weekLines.filter((l) => !l.notCovered).length, weeks: weekLines.length })}
              {weekLines.some((l) => l.notCovered) && (
                <ul className="mt-0.5 list-disc pl-4 text-amber-800" data-testid="promo-weeks-not">
                  {weekLines
                    .filter((l) => l.notCovered)
                    .map((l) => (
                      <li key={l.date}>{t("form.promoWeekNot", { date: shortDate(l.date, t.locale, true), reason: l.notCovered! })}</li>
                    ))}
                </ul>
              )}
            </div>
          ) : codeOk ? (
            <span className="text-emerald-700" data-testid="promo-applied">
              {t("q8a.promo.applied", { code: codeOk.code, amount: money(Math.round(promoOff * 100) / 100) })}
            </span>
          ) : (
            <span className="text-slate-500">{t("q8a.promo.checking")}</span>
          ))}
        {concession && <span className="text-slate-500">{t("stk.form.codeWithConcession")}</span>}
        {/* A first-time code: said before booking, checked against the signed-in account (docs/features/pricing.md#first-time-codes). */}
        {codeOk?.firstTime && (
          <span className="basis-full text-slate-500" data-testid="promo-first-time">
            {t("form.promoFirstTime")}
          </span>
        )}
      </div>
      )}

      {/* A pass settles the whole booking: entries or minutes of court time, by
          its own rule — court time only, so not a booking with extras. Not on an
          account, which pays on its invoice. */}
      {chargeTo !== null ? null : hasExtras ? (
        (myPasses.length > 0 || passCode.trim() !== "") && (
          <p className="mt-2 text-xs text-slate-500">{t("err.PASS_NOT_FOR_EXTRAS")}</p>
        )
      ) : !codesShown ? null : (
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <span>{t("form.passLabel")}</span>
        {myPasses.length > 0 ? (
          <PassAllocation
            places={whoCanHave.map((w) => ({ placeId: null, customer: w.id === null, participantId: w.id, name: w.id === null ? name || w.name : w.name }))}
            passes={myPasses}
            players={counted ? players : 1}
            minutes={length}
            weeks={weeks}
            soldByPlace={pricedByQuantity(court)}
            bookerName={name}
            codes={passChoice}
            onChange={(codes) => {
              setPassTouched(true);
              setPassChoice(codes);
            }}
            words={{
              title: t("stk.pass.title"),
              whole: t("form.passLabel"),
              each: t("stk.pass.each"),
              none: t("form.passNone"),
              option: (p) =>
                p.kind === "time" ? t("stk.pass.optionTime", { name: p.name, len: lengthLabel(t, p.remaining) }) : t("stk.pass.option", { name: p.name, n: p.remaining }),
              uses: (p, units) =>
                p.kind === "time"
                  ? t("stk.pass.usesTime", { len: lengthLabel(t, units), left: lengthLabel(t, p.remaining) })
                  : t("stk.pass.uses", { n: units, left: p.remaining }),
              short: t("stk.pass.short"),
              ready: t("stk.pass.ready"),
              explain: (plan) =>
                plan.code === "PASS_TOO_LONG" ? t("form.passTooLong", { len: lengthLabel(t, plan.maxMinutes) }) : errorText(t, plan.code, plan.vars),
            }}
          />
        ) : (
          <input
            ref={passField}
            aria-label={t("form.passLabel")}
            value={passCode}
            onChange={(e) => setPassCode(e.target.value.toUpperCase())}
            placeholder="PS-XXXXXX"
            className={`w-36 rounded-md border border-slate-300 px-2 py-1 font-mono focus:border-brand-500 focus:outline-none ${TAP}`}
          />
        )}
      </div>
      )}
      </div>
      {/* The pass that pays, before anything is spent (ADR 0097): what it uses, what is left after, until when, and nothing to pay. */}
      {paidByPass && chosenPasses.length === 1 && !atCounter && (
        <div className="mt-2 rounded-lg border border-accent bg-accent-soft px-3 py-2 text-sm" data-testid="pass-use">
          <div className="font-semibold text-slate-900">{t("form.passUse", { name: paidByPass[0].pass.name })}</div>
          <div className="mt-0.5 text-xs text-slate-700">
            {t("form.passUseDetail", {
              uses: passWords(t, paidByPass[0].pass, paidByPass[0].units),
              after: passWords(t, paidByPass[0].pass, paidByPass[0].pass.remaining - paidByPass[0].units),
              date: longDate(paidByPass[0].pass.expiresOn, t.locale),
            })}
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-900">{t("form.passToPay", { amount: money(0) })}</span>
            <button
              type="button"
              onClick={() => {
                setPassTouched(true);
                setPassChoice([]);
              }}
              className="font-medium text-brand-700 underline"
              data-testid="pass-pay-another-way"
            >
              {t("form.passOtherWay")}
            </button>
          </div>
        </div>
      )}
      {/* Signed out: their credit and passes are on their account, a sign-in away, and back to this choice. */}
      {signedOut && !atCounter && (
        <p className="mt-2 text-xs">
          <a href={`/login?next=${encodeURIComponent(here)}`} className={`inline-flex items-center font-medium text-brand-700 underline ${TAP}`} data-testid="sign-in-for-credit">
            {t("bf1.form.signIn")}
          </a>
        </p>
      )}
      {weeks > 1 && (
        <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={skipConflicts}
            onChange={(e) => setSkipConflicts(e.target.checked)}
            className="accent-brand-600"
          />
          {t("form.skipTaken")}
        </label>
      )}
      {lastMinute > 0 && <p className="mt-2 text-xs font-medium text-amber-800">⏱ {t("lm.note", { n: lastMinute })}</p>}
      {email.trim() !== "" && (
        <label className="mt-2 flex items-start gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} className="mt-0.5 accent-brand-600" />
          {t("mkt.optIn", { venue: venueName })}
        </label>
      )}
      <div className="mt-3">
        <BookingTermsNotice venueId={court.venueId} sport={court.sport} memo={termsMemo} />
      </div>
      {/* Why the last try was refused, here by the button where it is seen, and read out (audit R8 X2-6). */}
      {error && (
        <div ref={errorRef} tabIndex={-1} role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 focus:outline-none">
          {error}
          {atCounter && (
            <span className="ml-2 inline-block align-middle">
              <Suspense fallback={null}>
                <CounterHelpTip place="counter.refusal" venueId={court.venueId} />
              </Suspense>
            </span>
          )}
          {!errorOwn && <VenueContact t={t} venue={venueName} contact={contact} className="mt-1 text-xs text-red-800" />}
        </div>
      )}
      {stopped && <StoppedBooking t={t} stopped={stopped.answer} link={stopped.link} />}
      {notReached && (
        <div
          ref={notReachedRef}
          tabIndex={-1}
          role="alert"
          data-testid="booking-not-reached"
          className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 focus:outline-none"
        >
          <p className="font-medium">{t("form.notReached")}</p>
          <p className="mt-1">{t("form.notReachedRetry")}</p>
          <p className="mt-1">
            <a href="/my-booking" target="_blank" rel="noopener" className="font-medium underline">
              {t("form.notReachedCheck")}
            </a>
          </p>
          <Button variant="secondary" size="lg" className="mt-2" busy={submitting} busyLabel={t("form.booking")} onClick={() => void send(lastExtra.current)}>
            {t("error.retry")}
          </Button>
        </div>
      )}
      {/* Last, after everything still to choose (who takes part, the waiver, a code, the terms), with the price it will be.
          On a phone a footer kept at the foot of the sheet, with the total, so Book is in reach without scrolling the form. */}
      <div
        data-testid="booking-footer"
        data-bottom-action
        className="sticky bottom-0 z-10 -mx-4 mt-3 flex flex-wrap items-center gap-3 border-t border-slate-200 bg-white px-4 pb-6 pt-3 sm:static sm:mx-0 sm:justify-end sm:border-0 sm:bg-transparent sm:p-0"
      >
        <div className="min-w-0 sm:hidden" data-testid="booking-footer-total">
          {/* A weekly booking: the weeks together, not one week's price under "Total" (audit FAM-20). */}
          <div className="text-xs text-slate-500">{seriesTotal !== null && !paidByPass ? t("form.totalWeeks", { weeks }) : t("done.total")}</div>
          <div className="font-semibold text-slate-900">
            {payable === null || (weeks > 1 && !paidByPass && seriesTotal === null)
              ? // A weekly booking's weeks still being priced: never one week's price as the total.
                t("quote.loading")
              : paidByPass
                ? money(0)
                : payable === 0
                  ? t("price.free")
                  : money(seriesTotal ?? payable)}
          </div>
        </div>
        {/* At the counter: paid as it is booked, by the method pressed (never one assumed), or booked unpaid; checked in now, where asked. */}
        {atCounter && (
          <div className="flex flex-wrap items-center gap-3">
            {checkInToday && weeks === 1 && (
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <input type="checkbox" checked={checkInNow} onChange={(e) => setCheckInNow(e.target.checked)} className="accent-brand-600" />
                {t("fd.form.checkInNow")}
              </label>
            )}
            {(withExtras ?? 0) > 0 && chargeTo === null && (
              <CounterPayButtons
                t={t}
                disabled={submitting || withExtras === null || (quote !== null && !quote.allowed && !override) || codeRefusal !== null}
                onPay={(via, form) => {
                  if (form && !form.reportValidity()) return;
                  void send({ ...counterExtra, paidAtCounter: via });
                }}
              />
            )}
          </div>
        )}
        <button
          type="submit"
          disabled={submitting || withExtras === null || (quote !== null && !quote.allowed && !override) || codeRefusal !== null}
          className="min-h-11 flex-1 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent transition hover:bg-accent-hover disabled:opacity-50 sm:flex-none"
        >
          {submitting
            ? t("form.booking")
            : withExtras === null
              ? // No price yet (it is being worked out): never "RM0".
                t("search.book")
              : paidByPass && !atCounter
              ? t("form.bookWithPass")
              : weeks > 1
              ? // A weekly booking: what the weeks come to, each at its own date's price (B125), never the first week's
                // price a week (B140); the weeks alone while they are being priced, or where a pass pays for them.
                seriesTotal !== null && !paidByPass
                ? t(atCounter ? "fd.form.bookWeeksUnpaid" : "form.bookWeeks", { weeks, amount: seriesTotal })
                : t(atCounter ? "fd.form.bookWeeksUnpaidNoPrice" : "form.bookWeeksNoPrice", { weeks })
              : t(atCounter ? "fd.form.bookUnpaid" : "form.book", { amount: withExtras ?? 0 })}
        </button>
      </div>
    </form>
  );
}

/**
 * The start and length of a booking, picked in the form: the court's starts
 * and lengths by default, or any minute and length for a manager booking
 * outside the rules. A long list of starts (a court taking bookings at any
 * minute) is typed rather than scrolled.
 */
function TimePicker({
  t,
  selection,
  starts,
  lengths,
  override,
  onChange,
  games,
}: {
  t: T;
  selection: Selection;
  starts: StartOption[];
  lengths: number[];
  override: boolean;
  onChange: (s: Selection) => void;
  /** Sold by the game: the numbers of games that fit, offered in place of a length (the form works the length out). */
  games?: number[];
}) {
  // 44 pixels tall on a phone and any touch screen (B97, `TAP`), as the rest of the booking path.
  const field = `mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-900 focus:border-brand-500 focus:outline-none ${TAP}`;
  const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  // Typed: "18:07", read as a minute of the day this booking's day (past midnight stays after it).
  const typed = (text: string) => {
    const m = parseClock(text);
    if (m === null) return null;
    return selection.start >= 1440 && m < 240 ? m + 1440 : m;
  };
  const freeStart = override || starts.length > 96;
  const freeLength = override || lengths.length > 48;
  return (
    <>
      <label className="flex flex-col text-xs font-medium text-slate-500">
        {t("board.start")}
        {freeStart ? (
          <input
            type="time"
            step={60}
            value={clock(selection.start)}
            onChange={(e) => {
              const m = typed(e.target.value);
              if (m === null) return;
              const option = starts.find((s) => s.minute === m);
              const takes = option ? lengths.filter((l) => l <= selection.length && startTakes(option, l)) : [];
              const length = override || !option ? selection.length : startTakes(option, selection.length) ? selection.length : (takes[takes.length - 1] ?? Math.min(selection.length, option.maxLength));
              onChange({ ...selection, start: m, length });
            }}
            className={field}
          />
        ) : (
          <select
            value={selection.start}
            onChange={(e) => {
              const m = Number(e.target.value);
              const option = starts.find((s) => s.minute === m);
              const fits = option ? lengths.filter((l) => startTakes(option, l)) : [];
              onChange({ ...selection, start: m, length: fits.includes(selection.length) ? selection.length : (fits[fits.length - 1] ?? selection.length) });
            }}
            className={field}
          >
            {starts.map((s) => (
              <option key={s.minute} value={s.minute}>
                {formatMinute(s.minute, t.locale)}
              </option>
            ))}
          </select>
        )}
      </label>
      {games ? (
        <label className="flex flex-col text-xs font-medium text-slate-500">
          {t("bowl.games")}
          <select value={selection.games ?? 1} onChange={(e) => onChange({ ...selection, games: Number(e.target.value) })} className={field}>
            {games.map((g) => (
              <option key={g} value={g}>
                {t.plural("bowl.gamesCount", g)}
              </option>
            ))}
          </select>
          <span className="mt-0.5 font-normal text-slate-500">{t("bowl.estimate", { len: lengthLabel(t, selection.length) })}</span>
        </label>
      ) : (
      <label className="flex flex-col text-xs font-medium text-slate-500">
        {t("board.length")}
        {freeLength ? (
          <input
            type="number"
            min={1}
            max={1440}
            value={selection.length}
            onChange={(e) => {
              const l = Number(e.target.value);
              if (Number.isInteger(l) && l > 0) onChange({ ...selection, length: l });
            }}
            className={`${field} w-24`}
            aria-describedby="length-minutes"
          />
        ) : (
          <select value={selection.length} onChange={(e) => onChange({ ...selection, length: Number(e.target.value) })} className={field}>
            {lengths.map((l) => (
              <option key={l} value={l}>
                {lengthLabel(t, l)}
              </option>
            ))}
          </select>
        )}
        {freeLength && (
          <span id="length-minutes" className="mt-0.5 font-normal text-slate-500">
            {t("board.inMinutes")}
          </span>
        )}
      </label>
      )}
    </>
  );
}

function ConfirmationModal({
  t,
  confirmation,
  contact = null,
  onClose,
}: {
  t: T;
  confirmation: Confirmation;
  /** The venue's number and WhatsApp, for *Need help with this booking?* (components/BookingHelp.tsx). */
  contact?: VenueContactInfo | null;
  onClose: () => void;
}) {
  const { booking, bookings, skipped, seriesCode, court, venue } = confirmation;
  // Several courts at the same time, booked as one: listed by court, each with its own code.
  const isGroup = bookings.length > 1 && seriesCode === null && !!booking.groupCode;
  const courtName = (id: number) => confirmation.courtNames?.[id] ?? court.name;
  const isSeries = (bookings.length > 1 || seriesCode !== null) && !isGroup;
  const seriesTotal = bookings.reduce((sum, b) => sum + b.totalPrice, 0);
  const unpaid = bookings.filter((b) => b.paymentStatus === "unpaid");
  const unpaidTotal = unpaid.reduce((sum, b) => sum + b.totalPrice, 0);
  // Held until paid, at a venue that asks for payment online to hold it.
  const holdUntil = bookings.find((b) => b.holdUntil)?.holdUntil ?? null;
  const paymentLine = paymentWords(t, confirmation, isSeries || isGroup ? seriesTotal : booking.totalPrice, holdUntil);
  // Who it is for, where it names somebody other than the customer: said, so a guardian booking for a child sees whom.
  const forNames = [...new Set(bookings.map((b) => b.participantName).filter((n): n is string => !!n))].join(", ");
  const shareInfo = {
    siteName: t.site,
    code: seriesCode ?? booking.code,
    date: booking.date,
    startHour: booking.startHour,
    endHour: booking.endHour,
    courtName: court.name,
    venueName: venue.name,
    ...(venue.address ? { venueAddress: venue.address, locationCredit: venue.locationCredit } : {}),
    timeZone: venue.timeZone,
    totalPrice: isSeries || isGroup ? seriesTotal : booking.totalPrice,
  };
  // Directions to the venue, by its pin or address, as the other pages a booking is confirmed on offer them.
  const directions = directionsUrl({ lat: venue.lat ?? null, lng: venue.lng ?? null, address: venue.address ?? null, googlePlaceId: venue.googlePlaceId });
  // A weekly booking's calendar file has every session in it, each with its own code and price.
  const calendar: BookingShareInfo[] = isSeries
    ? bookings.map((b) => ({ ...shareInfo, code: b.code, date: b.date, startHour: b.startHour, endHour: b.endHour, totalPrice: b.totalPrice }))
    : [shareInfo];
  return (
    <Dialog labelledBy="booking-done-title" describedBy={isGroup ? undefined : "booking-done-code"} onClose={onClose} className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
        <div className="text-center">
          <div className="text-4xl" aria-hidden="true">{holdUntil ? "⏳" : "✅"}</div>
          <h2 id="booking-done-title" className="mt-2 text-xl font-bold">
            {holdUntil
              ? t("hold.title")
              : isSeries
                ? t("done.seriesTitle", { n: bookings.length })
                : isGroup
                  ? t("done.groupTitle", { n: bookings.length })
                  : t("done.title")}
          </h2>
          {holdUntil ? (
            <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">
              {t("hold.body", { time: localTimeOf(holdUntil, venue.timeZone, t.locale) })}
            </p>
          ) : isGroup ? null : (
            <p className="mt-1 text-sm text-slate-600">
              {t("done.body", {
                what: isSeries ? t("done.theSeries") : t("done.theBooking"),
              })}
            </p>
          )}
          {/* At the counter: checked in as booked, or why not, and the booking in the day list (components/CounterDesk.tsx). */}
          {confirmation.counter && (
            <div className="mt-3 space-y-1 text-sm" data-testid="counter-done">
              {confirmation.counter.checkedIn && <p className="font-medium text-emerald-700">{t("fd.done.checkedIn")}</p>}
              {confirmation.counter.notIn && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">{confirmation.counter.notIn}</p>}
              <a href={confirmation.counter.dayList} className="inline-block font-semibold text-brand-700 underline">
                {t("fd.done.dayList")}
              </a>
            </div>
          )}
          {!isGroup && (
            <>
              <div id="booking-done-code" className="mt-4 rounded-xl bg-brand-50 py-4 text-3xl font-bold tracking-widest text-brand-700">
                {seriesCode ?? booking.code}
              </div>
              <p className="mt-1">
                <CopyButton text={seriesCode ?? booking.code} label={t("share.copyCode")} copiedLabel={t("share.copied")} failedLabel={t("share.copyFailed")} testId="booking-done-copy-code" />
              </p>
            </>
          )}
          {forNames && <p className="mt-2 text-sm font-medium text-slate-700">{t("guard.forLine", { name: forNames })}</p>}
          {/* Made for a ladder challenge: added to it now, once paid, or not, and why; the booking stands either way. */}
          {confirmation.ladderChallenge && (
            <p
              data-testid="challenge-outcome"
              role={confirmation.ladderChallenge.state === "refused" ? "alert" : undefined}
              className={`mt-2 rounded-lg px-3 py-2 text-sm ${confirmation.ladderChallenge.state === "refused" ? "border border-amber-200 bg-amber-50 text-amber-900" : "text-slate-700"}`}
            >
              {confirmation.ladderChallenge.state === "attached"
                ? t("ofc2.lb.done.attached")
                : confirmation.ladderChallenge.state === "pending"
                  ? t("ofc2.lb.done.pending")
                  : t("ofc2.lb.done.refused", { why: translateError(t, confirmation.ladderChallenge) })}
            </p>
          )}
        </div>
        <dl className="mt-5 space-y-1.5 text-sm">
          {[
            [t("done.venue"), `${venue.name} (${venue.area})`],
            [t("done.court"), isGroup ? bookings.map((b) => courtName(b.courtId)).join(", ") : court.name],
            ...(isSeries
              ? ([] as [string, string][])
              : ([[t("done.date"), shortDate(booking.date, t.locale, true)]] as [string, string][])),
            [t("done.time"), displayClockRange(booking.startMin, booking.endMin)],
            ...((booking.players ?? 1) > 1 ? ([[t("done.players"), String(booking.players)]] as [string, string][]) : ([] as [string, string][])),
            ...(confirmation.addons?.length
              ? ([
                  [
                    t("done.extras"),
                    confirmation.addons.map((a) => `${a.quantity} × ${a.name} (${money(a.unitPrice)})`).join(", "),
                  ],
                ] as [string, string][])
              : ([] as [string, string][])),
            ...(confirmation.discount
              ? ([[t("done.promoDiscount"), `− ${money(confirmation.discount)}`]] as [string, string][])
              : ([] as [string, string][])),
            [
              t("done.total"),
              (isSeries || isGroup ? seriesTotal : booking.totalPrice) === 0
                ? t("price.free")
                : holdUntil
                  ? t("hold.total", { amount: isSeries || isGroup ? seriesTotal : booking.totalPrice })
                  : money(isSeries || isGroup ? seriesTotal : booking.totalPrice),
            ],
            // How it was paid, or where it is to be paid: never "pay at the counter" for what credit or a pass paid (audit FAM-05).
            ...(paymentLine ? ([[t("done.payment"), paymentLine]] as [string, string][]) : ([] as [string, string][])),
            ...(isHire(court)
              ? ([
                  [
                    t("done.deposit"),
                    hiredByItem(court) && (booking.players ?? 1) > 1
                      ? t("done.depositEachValue", { amount: court.deposit, total: hireDeposit(court, booking.players), n: booking.players ?? 1 })
                      : t("done.depositValue", { amount: court.deposit }),
                  ],
                ] as [string, string][])
              : ([] as [string, string][])),
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4">
              <dt className="text-slate-500">{label}</dt>
              <dd className="text-right font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        {confirmation.walletError && (
          <p role="alert" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            {t("pwp.walletNotUsed", {
              reason: translateError(t, { error: confirmation.walletError, code: confirmation.walletErrorCode ?? undefined }),
              amount: isSeries || isGroup ? seriesTotal : booking.totalPrice,
            })}
          </p>
        )}
        {confirmation.promoError && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {t("done.promoRejected", { reason: translateError(t, { error: confirmation.promoError, code: confirmation.promoErrorCode ?? undefined }) })}
          </p>
        )}
        {confirmation.account && (
          <p className="mt-3 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800">{t("done.onAccount", { name: confirmation.account.name })}</p>
        )}
        {/* Something still to pay at the counter: how, in the venue's own words (B316); not where staff booked it there. */}
        {!confirmation.counter && !confirmation.account && !holdUntil && unpaid.some((b) => b.totalPrice > 0) && (
          <PaymentNote t={t} venue={venue.name} note={venue.paymentNote} className="mt-3" />
        )}
        {confirmation.inductionNeeded && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900" data-testid="done-induction">
            {t("fx9.door.induction")}
          </p>
        )}
        {confirmation.concession && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            {t("done.concession", concessionWords(t, confirmation.concession))}
          </p>
        )}
        {confirmation.concessionError && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {t("done.concessionRejected", { reason: translateError(t, confirmation.concessionError) })}
          </p>
        )}
        {confirmation.addonError && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {t("done.addonRejected", { reason: translateError(t, confirmation.addonError) })}
          </p>
        )}
        {isGroup && (
          <div className="mt-4 rounded-lg border border-brand-200 bg-brand-50 p-3 text-sm">
            <div className="font-semibold text-slate-700">{t("done.groupCodes")}</div>
            <ul className="mt-1 space-y-0.5">
              {bookings.map((b) => (
                <li key={b.id} className="flex justify-between gap-3">
                  <span>{courtName(b.courtId)}</span>
                  <span className="font-mono font-semibold text-brand-700">
                    {b.code} <span className="font-sans text-xs font-normal text-slate-500">· {b.totalPrice === 0 ? t("price.free") : money(b.totalPrice)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {isSeries && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
            <div className="font-semibold text-slate-700">{t("done.sessions")}</div>
            <ul className="mt-1 space-y-0.5">
              {bookings.map((b) => (
                <li key={b.id} className="flex justify-between">
                  <span>📅 {shortDate(b.date, t.locale, true)}</span>
                  <span className="font-mono text-xs text-slate-500">
                    {b.code} · {b.totalPrice === 0 ? t("price.free") : `${money(b.totalPrice)}`}
                  </span>
                </li>
              ))}
              {skipped.map((s) => (
                <li key={s.date} className="flex justify-between text-slate-500">
                  <span>📅 {shortDate(s.date, t.locale, true)}</span>
                  <span className="text-xs">{t("done.skipped", { reason: s.reason })}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {confirmation.payOnline && unpaid.length > 0 && unpaidTotal > 0 && (
          <PayOnline codes={unpaid.map((b) => b.code)} phone={booking.phone} amount={unpaidTotal} held={holdUntil !== null} depositPercent={confirmation.depositPercent ?? null} />
        )}
        {confirmation.payOnline && !isSeries && !isGroup && holdUntil === null && booking.paymentStatus === "unpaid" && booking.totalPrice > 0 && (
          <SplitCost code={booking.code} phone={booking.phone} total={booking.totalPrice} venueName={confirmation.venue.name} date={booking.date} sport={booking.sport} bookingLink={confirmation.link} />
        )}
        {/* A weekly booking that carries on one of the host's weekly games (a renewal, say): carried on in one tap (B301). */}
        {confirmation.signedIn && isSeries && seriesCode && !booking.classId && !booking.participantId && <CarryOnWeekly seriesCode={seriesCode} />}
        {/* The court booked on the account: a tap from finding players or inviting a group, each answering in or out. */}
        {confirmation.signedIn && !booking.classId && !booking.participantId && !isGroup && (
          <a
            href={`/games/host?booking=${encodeURIComponent(booking.code)}${againIntent() ? `&again=${againIntent()}` : ""}`}
            className={`mt-4 block rounded-lg px-3 py-2 text-center text-sm font-semibold ${
              // Booked to host a game ("Book a court to host" on /games, `?host=1`): the way on, said as such.
              hostingIntent() ? "min-h-11 bg-primary text-white hover:bg-primary-hover" : "border border-brand-200 bg-brand-50 text-brand-800 hover:bg-brand-100"
            }`}
            data-testid="find-players"
          >
            👥 {hostingIntent() ? t("done.hostThis") : t("done.findPlayers")}
          </a>
        )}
        <ChatLink t={t} number={confirmation.chatNumber} code={seriesCode ?? booking.code} />
        {!isSeries && booking.checkInToken && <CheckInQr token={booking.checkInToken} />}
        <div className="mt-5 grid grid-cols-2 gap-2 text-xs font-medium" data-testid="booking-done-share">
          <a
            href={whatsappShareUrl(shareInfo, t)}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg border border-slate-300 py-2 text-center text-slate-700 hover:border-brand-500 hover:text-brand-700"
          >
            📤 {t("done.share")}
          </a>
          {/* The same message, for Telegram, Messenger or a text: what WhatsApp would send, and nothing more. */}
          <CopyButton
            text={bookingShareText(shareInfo, t)}
            label={`📋 ${t("share.copyMessage")}`}
            copiedLabel={t("share.copied")}
            failedLabel={t("share.copyFailed")}
            className="rounded-lg border border-slate-300 py-2 text-center text-slate-700 hover:border-brand-500 hover:text-brand-700"
            manualClassName="col-span-2 block"
            testId="booking-done-copy"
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
            onClick={() => downloadCalendar(calendar, shareInfo.code)}
            className="rounded-lg border border-slate-300 py-2 text-center text-slate-700 hover:border-brand-500 hover:text-brand-700"
          >
            ⬇️ {t("done.icsFile")}
          </button>
          {directions && (
            <a
              href={directions}
              target="_blank"
              rel="noopener noreferrer"
              className="col-span-2 rounded-lg border border-slate-300 py-2 text-center text-slate-700 hover:border-brand-500 hover:text-brand-700"
            >
              🧭 {t("venue.directions")}
            </a>
          )}
        </div>
        {/* The booking itself, on My Booking by its own signed link: to change, cancel or pay it later. */}
        {confirmation.link && (
          <a
            href={confirmation.link}
            className="mt-3 block w-full rounded-lg border border-brand-300 py-2.5 text-center font-semibold text-brand-700 hover:bg-brand-50"
          >
            {t("bf1.done.view")}
          </a>
        )}
        {/* A guest on their own phone: an account keeps their bookings together; /register fills in the name and number this
            phone remembers (lib/guest-memory.ts), and My Booking adds this booking to it by its link. Never at the counter. */}
        {!confirmation.signedIn && !confirmation.counter && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-left text-sm" data-testid="done-make-account">
            <p className="font-semibold text-slate-800">{t("done.accountTitle")}</p>
            <p className="mt-0.5 text-slate-600">{t("done.accountBody")}</p>
            <a href={`/login?mode=register&next=${encodeURIComponent("/my-booking")}`} className="mt-2 inline-block font-semibold text-brand-700 underline">
              {t("done.accountCta")}
            </a>
          </div>
        )}
        {/* Need help? The venue first, with its cancellation terms; then reporting a problem to the platform (lib/support.ts). Not at the counter. */}
        {!confirmation.counter && (
          <BookingHelp t={t} venue={venue.name} contact={contact} code={booking.code} venueId={court.venueId} sport={court.sport} />
        )}
        <button
          onClick={onClose}
          className="mt-3 w-full rounded-lg bg-brand-600 py-2.5 font-semibold text-white hover:bg-brand-700"
        >
          {t("done.close")}
        </button>
    </Dialog>
  );
}

/**
 * The confirmation's *Payment* line: how what was booked was paid (from credit at the venue, with what is left; with a pass,
 * with what is left on it; online; at the counter), or where it is still to be paid. Nothing where nothing is owed (free),
 * where the hold above says it, or on a company's account, which its own line says.
 */
function paymentWords(t: T, c: Confirmation, total: number, holdUntil: string | null): string | null {
  if (total === 0 || holdUntil || c.account) return null;
  const owing = c.bookings.filter((b) => b.totalPrice > 0);
  const paid = owing.filter((b) => b.paymentStatus === "paid");
  const unpaid = owing.filter((b) => b.paymentStatus !== "paid");
  const sum = (list: Booking[]) => Math.round(list.reduce((n, b) => n + b.totalPrice, 0) * 100) / 100;
  if (paid.length === 0) return c.payOnline ? t("done.toPayOnline") : t("done.toPayCounter");
  if (unpaid.length > 0) return t("done.partPaid", { paid: money(sum(paid)), left: money(sum(unpaid)) });
  const via = paid[0].paidVia ?? null;
  const used = c.paidWith ?? null;
  if (via === "credit")
    return used?.how === "credit" ? t("done.paidCreditLeft", { venue: c.venue.name, amount: money(used.balance) }) : t("done.paidCredit", { venue: c.venue.name });
  if (via === "pass") {
    if (used?.how !== "pass") return t("done.paidPass", { name: "" }).trim();
    return used.kind === "time"
      ? t("done.paidPassTime", { name: used.name, len: lengthLabel(t, used.remaining) })
      : t.plural("done.paidPassLeft", used.remaining, { name: used.name });
  }
  if (via === "online") return t("done.paidOnline");
  return via ? t("done.paidCounter") : null;
}

/** One booking's calendar file, or a weekly booking's with every session in it (lib/booking-links.ts icsCalendar). */
function downloadCalendar(list: BookingShareInfo[], code: string) {
  if (list.length === 1) return downloadIcs(list[0]);
  const url = URL.createObjectURL(new Blob([icsCalendar(list)], { type: "text/calendar" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `mysenam-${code}.ics`;
  a.click();
  URL.revokeObjectURL(url);
}

function SlotWaitlistModal({
  t,
  court,
  date,
  minute,
  length,
  onClose,
  atCounter = false,
}: {
  t: T;
  court: Court;
  date: string;
  /** The time wanted: from this minute of the day, this long. */
  minute: number;
  length: number;
  onClose: () => void;
  /** The venue's staff at the counter: nobody's details are offered from this device. */
  atCounter?: boolean;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [position, setPosition] = useState<number | null>(null);
  // The private link that takes this entry off the list again (lib/store.ts leaveWaitlistByToken).
  const [leaveToken, setLeaveToken] = useState<string | null>(null);
  // Who the place is for: the entry keeps them, and an offer is booked for them (lib/participant-bookings.ts).
  const [signedIn, setSignedIn] = useState(false);
  const people = useManagedPeople(signedIn);
  const { forIds, meToo, choose: chooseWho } = useStartingWho(people);
  // Whether the account gives a name and a phone, to join as (components/BookingAs.tsx); null while asked.
  const [known, setKnown] = useState<boolean | null>(null);

  useEffect(() => {
    signedInUser()
      .then((user) => {
        if (!user) {
          setKnown(false);
          const guest = atCounter ? null : rememberedGuest();
          if (guest) {
            setName((v) => v || guest.name);
            setPhone((v) => v || guest.phone);
            setEmail((v) => v || guest.email);
          }
          return;
        }
        setSignedIn(true);
        setName((v) => v || user.name);
        setPhone((v) => v || user.phone);
        setEmail((v) => v || user.email);
        setKnown(accountGives(user));
      })
      .catch(() => setKnown(false));
  }, [atCounter]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courtId: court.id,
          date,
          start: minute,
          end: minute + length,
          name,
          phone,
          email,
          ...whoBody(forIds, meToo),
        }),
      });
      const data = await readJson(res);
      if (!res.ok && typeof data?.code === "string" && (data.code.startsWith("GUARD_") || data.code.startsWith("PBK_"))) throw new Error(explainGuard(t, data));
      if (!res.ok) throw new Error(translateError(t, data) || t("queue.failed"));
      setPosition(data.position);
      setLeaveToken(typeof data.leaveToken === "string" ? data.leaveToken : null);
      // The dialog turns to the place on the list without moving the focus: said, as its heading and first line say it.
      announce(`${t("queue.onTitle")} ${t("queue.onBody", { position: data.position, court: court.name, time: formatMinute(minute, t.locale) })}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("queue.failed"));
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";

  return (
    <Dialog labelledBy="slot-waitlist-title" onClose={onClose}>
        {position !== null ? (
          <div className="text-center">
            <div className="text-4xl" aria-hidden="true">⏳</div>
            <h2 id="slot-waitlist-title" className="mt-2 text-xl font-bold">{t("queue.onTitle")}</h2>
            <p className="mt-1 text-sm text-slate-600">
              {t("queue.onBody", {
                position,
                court: court.name,
                time: formatMinute(minute, t.locale),
              })}
            </p>
            {forIds.length > 0 && (
              <p className="mt-2 text-sm font-medium text-slate-700">
                {t("guard.forLine", {
                  name: [...(meToo ? [t("pbk2.me")] : []), ...people.filter((p) => forIds.includes(p.id)).map((p) => p.displayName)].join(", "),
                })}
              </p>
            )}
            <p className="mt-3 text-xs text-slate-500">
              {t("queue.onNote")}
            </p>
            {leaveToken && <LeaveLink t={t} token={leaveToken} />}
            {/* Signed in, every list they are on is on My Booking, with a place offered to claim (components/MyWaitlist.tsx). */}
            {signedIn && (
              <a href="/my-booking#waitlist" className="mt-2 block text-sm font-medium text-brand-700 underline">
                {t("bf1.queue.mine")}
              </a>
            )}
            <button
              onClick={onClose}
              className="mt-5 w-full rounded-lg bg-brand-600 py-2.5 font-semibold text-white hover:bg-brand-700"
            >
              {t("done.close")}
            </button>
          </div>
        ) : (
          <>
            <h2 id="slot-waitlist-title" className="text-lg font-bold">{court.name}</h2>
            <p className="mt-1 text-sm text-slate-600">
              {shortDate(date, t.locale, true)} · {displayClockRange(minute, minute + length)}
            </p>
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {t("queue.taken")}
            </p>
            <form onSubmit={submit} className="mt-4 space-y-3">
              <BookingAs t={t} known={known} name={name} phone={phone} email={email} className="space-y-3">
                <label className="block text-sm font-medium text-slate-700">
                  {t("form.name")}
                  <input required minLength={2} autoComplete={atCounter ? "off" : "name"} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} data-autofocus />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  {t("form.phone")}
                  <input required type="tel" inputMode="tel" autoComplete={atCounter ? "off" : "tel"} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t("auth.phonePlaceholder")} className={inputClass} />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  {t("form.emailOptional")}
                  <input type="email" autoComplete={atCounter ? "off" : "email"} value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
                </label>
              </BookingAs>
              <WhoTakesPart
                t={t}
                people={people}
                ids={forIds}
                meToo={meToo}
                onChange={chooseWho}
              />
              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 rounded-lg border border-slate-300 py-2 text-sm font-medium text-slate-600 hover:border-slate-400"
                >
                  {t("queue.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 rounded-lg bg-brand-600 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  {busy ? t("queue.joining") : t("queue.join")}
                </button>
              </div>
            </form>
          </>
        )}
    </Dialog>
  );
}

