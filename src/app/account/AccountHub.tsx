"use client";

import { readJson } from "@/lib/read-response";
import { ActivityGlyph } from "@/components/Glyph";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { addDays, formatHour, hoursUntilSlot, isPastSlot, todayISO } from "@/lib/time";

import type { UserBookingRow } from "@/lib/store";
import type { AccountBooking, AccountSummary } from "@/lib/account-summary";
import { bookingShareText, downloadIcs, googleCalendarUrl, whatsappShareUrl } from "@/lib/booking-links";
import { CopyButton } from "@/components/ui/CopyButton";
import CheckInQr from "@/components/CheckInQr";
import Wallet from "@/components/Wallet";
import MyWaitlist from "@/components/MyWaitlist";
import MyPasses from "@/components/MyPasses";
import EntryPass from "@/components/EntryPass";
import MyMemberships from "@/components/MyMemberships";
import MembershipFreeze from "@/components/MembershipFreeze";
import MyReceipts from "@/components/MyReceipts";
import MyAttendance from "@/components/MyAttendance";
import { ChangePassword } from "@/components/ChangePassword";
import { AccountName } from "@/components/AccountName";
import { BookAgain } from "@/components/BookAgain";
import { PlayerPreferences } from "@/components/PlayerPreferences";
import { MyMatches } from "@/components/MyMatches";
import { PastCompetitions } from "@/components/PastCompetitions";
import { MyVenues } from "@/components/MyVenues";
import { FavouriteVenues } from "@/components/FavouriteVenues";
import { GuestInvites } from "@/components/GuestInvites";
import ManagedPeople from "@/components/ManagedPeople";
import GuardianMessaging from "@/components/GuardianMessaging";
import { useT } from "@/components/Language";
import { SeriesCancel } from "@/components/SeriesCancel";
import { SeriesRenew } from "@/components/SeriesRenew";
import { BookingPayment, HoldNotice, isHeld } from "@/components/BookingPayment";
import { WhoOwesYou } from "@/components/WhoOwesYou";
import { ChangeTime } from "@/components/ChangeTime";
import { WithdrawPeople } from "@/components/WithdrawPeople";
import { MovedLesson } from "@/components/MovedLesson";
import { translateError } from "@/lib/i18n";
import { refundLines, refundStatusLine } from "@/lib/refund-text";
import type { T } from "@/lib/i18n";
import { money, shortDate } from "@/lib/region";
import VenueContact from "@/components/VenueContact";
import { CantCome } from "@/components/CantCome";
import MyMakeups from "@/components/MyMakeups";
import FamilySessions from "@/components/FamilySessions";
import { pastNewestFirst, stillToCome, upcomingSoonestFirst } from "@/lib/booking-order";
import { cancelDialogWords } from "@/lib/cancel-words";
import type { CounterRefundStatus, CustomerCancelPreview } from "@/lib/counter-refunds";
import { CounterRefund } from "@/components/CounterRefund";
import { bookingPaidWords, bookingWhat, bookingWho } from "@/lib/booking-words";
import { StatusPill } from "@/components/StatusPill";
import { Button, ButtonLink, buttonClass } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { FormError } from "@/components/ui/FormError";
import { announce } from "@/components/ui/Announcer";
import { signOut } from "@/components/signed-in";
import { LazySection, SectionNav, useAccountSection, useHashTarget, type HubSection } from "./sections";
import { Agenda } from "./Agenda";
import { ScrollRegion } from "@/components/ui/ScrollRegion";
import "@/lib/phrases/account";

/** Past the free-cancellation cutoff, and what cancelling online does then: the share kept, all of it (giving the court back), or nothing to do online. */
function lateNow(b: UserBookingRow): { late: boolean; keep: number | null; giveBack: boolean } {
  const late = hoursUntilSlot(b.date, b.startHour, b.venueTimeZone) < b.venueCancelCutoffHours;
  const giveBack = b.venueLateCancelKeep === null && b.venueLateGiveBack;
  return { late, keep: b.venueLateCancelKeep ?? (giveBack ? 100 : null), giveBack };
}

/**
 * The customer's personal hub (`/account`; the product redesign audit's section 4, "You"): one page answering "what is
 * coming up for us, what do we hold, who do I book for, and my settings", in that order.
 *
 * - **Coming up**: the agenda (./Agenda.tsx: everything with a time for everybody on the account, in time order, with
 *   clashes for the same person marked); the bookings, classes and lessons of every person on the account, soonest
 *   first, each saying who it is for, what it is and how it is paid; then *Book again* and the places they usually play, the family's sessions,
 *   make-ups, matches, waiting lists and the entry code; past and cancelled bookings folded below.
 * - **Money**: credit by venue, passes (whose place each pays), memberships (what each gives), freezes, receipts and
 *   refunds.
 * - **Family**: the people the account manages, one card each, their messaging, guests and attendance.
 * - **Settings & data**: contact details, the password, approvals, news from venues, a copy of their data, closing it.
 *
 * The top is drawn on the server from one summary (lib/account-summary.ts, FAM-15/SYS-P2): nothing waits for "who is
 * signed in" or the bookings to come back first. Money, Family and Settings fetch their detail only when they come
 * near the screen (or a link opens them), in space kept for them, and are fetched again after a cancellation (FAM-09).
 * Without `initial` (a test, or a client-side navigation that did not draw it) the summary is read once from
 * `GET /api/my/summary`.
 */
export default function AccountHub({ initial = null, listVenue = false, staffWorkspace = false }: { initial?: AccountSummary | null; listVenue?: boolean; staffWorkspace?: boolean }) {
  const router = useRouter();
  const t = useT();
  const [summary, setSummary] = useState<AccountSummary | null>(initial);
  const [error, setError] = useState<string | null>(null);
  // What a cancel, a change of time or a withdrawal did: on the booking it concerns while that is still listed, else above the list.
  const [notice, setNotice] = useState<{ text: string; bookingId: number | null } | null>(null);
  // Bumped after a change that moves money (a cancellation): the money sections read theirs again (FAM-09).
  const [moneyKey, setMoneyKey] = useState(0);
  const [confirmDialog, ask] = useConfirm();
  const say = (text: string | null, bookingId: number | null = null) => {
    setNotice(text ? { text, bookingId } : null);
    if (text) announce(text);
  };

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/my/summary", { cache: "no-store" });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("acct.loadFailed"));
      if (data?.user) setSummary(data as AccountSummary);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("acct.loadFailed"));
    }
  }, [router, t]);

  useEffect(() => {
    if (!initial) void load();
  }, [initial, load]);

  // A link to a place on this page (`#people`, `#waitlist`, `#attendance-…`) lands on it once it is drawn.
  const activeSection = useAccountSection();
  const [visitedComingUp, setVisitedComingUp] = useState(false);
  useEffect(() => {
    if (activeSection === "coming-up") setVisitedComingUp(true);
  }, [activeSection]);
  useHashTarget(activeSection);

  /** Read again after a change: the bookings and headlines, and (money moved) the money sections. */
  const reload = useCallback(
    (moneyMoved = false) => {
      void load();
      if (moneyMoved) setMoneyKey((k) => k + 1);
    },
    [load]
  );


  /** The series whose weeks are being chosen to cancel (components/SeriesCancel.tsx). */
  const [seriesOpen, setSeriesOpen] = useState<{ code: string; phone: string } | null>(null);
  function cancelSeries(seriesCode: string, phone: string) {
    setError(null);
    setSeriesOpen({ code: seriesCode, phone });
  }

  /**
   * Cancel one booking, asked first in a dialog that says what happens, from the cancellation's own preview (FAM-07,
   * PLY-06): where the money goes by how it was paid, what the venue keeps of a late one, and the open game it calls off.
   */
  async function cancel(b: AccountBooking) {
    const terms = lateNow(b);
    const keep = terms.keep;
    const late = keep !== null && terms.late;
    const askLate = late && keep > 0 && b.paymentStatus === "paid" && b.totalPrice > 0;
    // Late and unpaid: no fee, but a strike against the number, where the venue counts them.
    const strike = late && b.paymentStatus !== "paid" && b.venueStrikeLimit !== null;
    let preview: CustomerCancelPreview | null = null;
    // Refused (past the cutoff with no late cancelling, started, arrived): said on its card, by the venue's number, never asked as a
    // confirm the cancellation would then refuse (lib/store.ts `customerCancelCheck`).
    let refused: string | null = null;
    try {
      const seen = await fetch("/api/my/bookings/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: b.id, preview: true }),
      });
      if (seen.ok) preview = ((await readJson(seen)) as { preview?: CustomerCancelPreview }).preview ?? null;
      else if (seen.status < 500) refused = translateError(t, await readJson(seen)) || t("mine.cancelFailed");
    } catch {
      // The venue's terms alone, then.
    }
    if (refused) {
      say(refused, b.id);
      return;
    }
    const words = cancelDialogWords(t, { preview, strike, giveBack: terms.giveBack, askLate, keepPercent: keep, venue: b.venueName });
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
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/my/bookings/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: b.id }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("mine.cancelFailed"));
      // All of what was paid kept (a court given back late): nothing goes back, and it says so.
      const keptAll = data.kept >= b.totalPrice;
      const lines = [...(data.kept > 0 ? [t(keptAll ? "u8.keptAll" : "mine.lateCancelDone", { kept: money(data.kept) })] : []), ...refundLines(t, data.refunds)];
      say(lines.length > 0 ? lines.join(" ") : t("hub.cancelled"));
      reload(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("mine.cancelFailed"));
    }
  }

  if (!summary) {
    return (
      <div className="min-h-[60vh] rounded-xl border border-line bg-surface p-10 text-center text-fg-muted" role="status">
        {error ?? t("classes.loading")}
      </div>
    );
  }

  const { user, phone, gender, bookings, refunds, hostable, money: headlines, family } = summary;
  // Paid at the counter: where it stands, by booking (an older summary may not carry it).
  const counterRefunds = summary.counterRefunds ?? [];
  // Soonest first, the next one at the top; past and cancelled ones below, newest first (lib/booking-order.ts).
  const upcoming = upcomingSoonestFirst(bookings.filter(stillToCome));
  const past = pastNewestFirst(bookings.filter((b) => !stillToCome(b)));
  // Class places cancelled whose session is still to come: one given up for that session can be taken back from its own card while
  // nobody has been offered it (components/CantCome.tsx, lib/class-place-releases.ts); the card shows nothing for any other cancellation.
  const givenUp = upcomingSoonestFirst(bookings.filter((b) => b.classId !== null && b.status === "cancelled" && !isPastSlot(b.date, b.endHour, b.venueTimeZone ?? undefined)));
  // A weekly series of court time is listed once (B315): its next week, with the weeks after it folded under it, and its
  // renewal there (components/SeriesRenew.tsx takes any week of the series). Classes' and anything else's rows stand alone.
  const entries: { first: AccountBooking; rest: AccountBooking[] }[] = [];
  const entryOfSeries = new Map<string, { first: AccountBooking; rest: AccountBooking[] }>();
  for (const b of upcoming) {
    const key = b.seriesCode && b.classId === null ? b.seriesCode.toUpperCase() : null;
    const entry = key ? entryOfSeries.get(key) : undefined;
    if (entry) entry.rest.push(b);
    else {
      const made = { first: b, rest: [] as AccountBooking[] };
      entries.push(made);
      if (key) entryOfSeries.set(key, made);
    }
  }
  // A notice for a booking still listed is shown on its card; one for a booking gone from the list (cancelled), above the list.
  const noticeOnCard = notice?.bookingId != null && upcoming.some((b) => b.id === notice.bookingId) ? notice.bookingId : null;
  // Book again, from the latest of what they played: one per venue and activity, three at most (COM-09).
  const again: AccountBooking[] = [];
  for (const b of past)
    if (b.status === "confirmed" && b.classId === null && !again.some((a) => a.venueId === b.venueId && a.sport === b.sport) && again.length < 3) again.push(b);

  const sections: HubSection[] = [
    { id: "overview", label: t("hub.accountSubtitle") },
    { id: "settings", label: t("hub.settings") },
    { id: "saved-venues", label: t("hub.savedVenues") },
    { id: "money", label: t("hub.money") },
    { id: "family", label: t("hub.family") },
    { id: "coming-up", label: t("hub.comingUp") },
  ];
  const moneyLines = moneyHeadline(t, headlines);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-4 sm:p-5">
        <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary-soft text-lg font-bold text-primary">
          {Array.from(user.name.trim())[0]?.toLocaleUpperCase() || "?"}
        </span>
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-bold text-fg">{t("acct.greeting", { name: user.name })}</h1>
          <p className="text-sm text-fg-muted">{t("hub.accountSubtitle")}</p>
        </div>
      </header>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
        <SectionNav t={t} sections={sections} active={activeSection} />
        <div className="min-w-0 space-y-6">
      <FormError id="account-error" message={error} />
      {confirmDialog}

      {activeSection === "overview" && (
        <section id="overview" aria-labelledby="overview-title" className="scroll-mt-4 space-y-4" data-testid="account-overview">
          <h2 id="overview-title" className="text-xl font-bold text-fg">{t("hub.accountSubtitle")}</h2>
          <div className="rounded-xl border border-line bg-surface p-4">
            <h3 className="font-semibold text-fg">{t("hub.details")}</h3>
            <p className="mt-1 break-words text-sm text-fg-muted">{user.email}</p>
            <Link href="#settings" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline">{t("hub.settings")}</Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-line bg-surface p-4">
              <Link href="#money" className="inline-flex min-h-11 items-center font-semibold text-primary underline">{t("hub.money")}</Link>
              <p className="text-sm text-fg-muted">{moneyLines.length ? moneyLines.join(" · ") : t("hub.moneyNone")}</p>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4">
              <Link href="#family" className="inline-flex min-h-11 items-center font-semibold text-primary underline">{t("hub.family")}</Link>
              <p className="text-sm text-fg-muted">{family.people > 0 ? t("hub.familyCount", { n: family.people }) : t("hub.familyNone")}{family.toAnswer > 0 ? ` · ${t("hub.familyToAnswer", { n: family.toAnswer })}` : ""}</p>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <ButtonLink href="/my-booking" variant="secondary" size="lg">{t("nav.myBooking")}</ButtonLink>
            <ButtonLink href="/play" variant="secondary" size="lg">{t("nav.play")}</ButtonLink>
          </div>
        </section>
      )}
      {/* Mount the activity dashboard on demand; keep it mounted after visiting to retain in-progress controls. */}
      {(activeSection === "coming-up" || visitedComingUp) && (
      <section id="coming-up" hidden={activeSection !== "coming-up"} aria-labelledby="coming-up-title" className="scroll-mt-4 space-y-4">
        <h2 id="coming-up-title" className="text-xl font-bold text-fg">
          {t("hub.comingUp")}
        </h2>
        {notice && noticeOnCard === null && <Notice text={notice.text} />}
        {/* Everything coming up with a time, for everybody on the account, in time order, clashes marked (PLY-13): from the summary. */}
        <Agenda t={t} items={summary.agenda ?? []} />
        {seriesOpen && (
          <SeriesCancel
            key={seriesOpen.code}
            t={t}
            seriesCode={seriesOpen.code}
            phone={seriesOpen.phone}
            onClose={() => setSeriesOpen(null)}
            onDone={(data) => {
              setSeriesOpen(null);
              const lines = [
                ...refundLines(t, data.refunds as Parameters<typeof refundLines>[1]),
                ...(data.left ?? []).map((w) => t("series.leftOne", { date: w.date })),
              ];
              say(lines.length > 0 ? lines.join(" ") : null);
              reload(true);
            }}
          />
        )}
        {upcoming.length === 0 ? (
          (summary.agenda ?? []).length === 0 ? (
            <div className="rounded-xl border border-line bg-surface p-6 sm:p-8" data-testid="account-activity-empty">
              <h3 className="text-lg font-bold text-fg">{t(bookings.length === 0 ? "hub.firstActivity" : "acct.noneUpcoming")}</h3>
              <p className="mt-1 max-w-xl text-sm text-fg-muted">{t("hub.activityEmptyBody")}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <ButtonLink href="/" variant="primary" size="lg">{t("acct.bookOne")}</ButtonLink>
                <ButtonLink href="/games" variant="secondary" size="lg">{t("home.mode.game")}</ButtonLink>
                <ButtonLink href="/classes" variant="secondary" size="lg">{t("home.mode.class")}</ButtonLink>
              </div>
            </div>
          ) : (
            <p className="text-sm text-fg-muted">{t("acct.noneUpcoming")} <Link href="/" className="font-medium text-primary underline">{t("acct.bookOne")}</Link></p>
          )
        ) : (
          <div className="space-y-3">
            {(summary.agenda ?? []).length > 0 && <h3 className="text-lg font-bold text-fg">{t("acct.upcoming")}</h3>}
          <div className="grid gap-4 sm:grid-cols-2" data-testid="coming-up-bookings">
            {entries.map(({ first, rest }) => {
              const card = (b: AccountBooking, renew: boolean) => (
                <BookingCard
                  key={b.id}
                  t={t}
                  booking={b}
                  notice={noticeOnCard === b.id ? notice?.text : undefined}
                  onCancel={() => void cancel(b)}
                  onCancelSeries={b.seriesCode ? () => cancelSeries(b.seriesCode!, b.phone) : undefined}
                  renew={renew}
                  hostable={hostable.includes(b.code)}
                  onRenewed={() => reload(true)}
                  onChanged={(message) => {
                    say(message, b.id);
                    reload(true);
                  }}
                />
              );
              if (rest.length === 0) return card(first, first.seriesCode !== null && first.classId === null);
              return (
                <div key={first.id} className="space-y-2">
                  {card(first, true)}
                  {/* Unfolded where a notice is for one of the weeks inside. */}
                  <details className="rounded-xl border border-line bg-surface" data-testid={`series-weeks-${first.seriesCode}`} open={rest.some((b) => b.id === noticeOnCard) || undefined}>
                    <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-medium text-primary">
                      {t.plural("acct.seriesMore", rest.length, { date: shortDate(rest[rest.length - 1].date, t.locale, true) })}
                    </summary>
                    <div className="space-y-3 px-2 pb-2">{rest.map((b) => card(b, false))}</div>
                  </details>
                </div>
              );
            })}
          </div>
          </div>
        )}

        {givenUp.length > 0 && (
          <div data-testid="given-up-places">
            {givenUp.map((b) => (
              <CantCome
                key={b.id}
                source={{ bookingId: b.id }}
                who={b.participantName ?? null}
                heading={`${bookingWhat(t, b)} · ${shortDate(b.date, t.locale, true)} · ${formatHour(b.startHour, t.locale)}`}
                onDone={(message) => {
                  say(message);
                  reload(true);
                }}
              />
            ))}
          </div>
        )}

        {/* Book again and where they usually play, before anything else on the page (COM-09): from their own history. */}
        {again.length > 0 && (
          <div className="rounded-xl border border-line bg-surface p-4" data-testid="book-again">
            <h3 className="text-base font-bold text-fg">{t("hub.bookAgain")}</h3>
            <ul className="mt-2 divide-y divide-line">
              {again.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="text-sm text-fg">
                    <ActivityGlyph sport={b.sport} /> {b.venueName} · {b.courtName}
                    <span className="block text-fg-muted">{t("hub.lastPlayed", { date: shortDate(b.date, t.locale, true) })}</span>
                  </span>
                  <BookAgain code={b.code} />
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Their personal entry code for a venue's door or turnstile, where one takes it (components/EntryPass.tsx, ADR 0090). */}
        <EntryPass />
        {/* The children this account is a guardian of: their sessions, whoever booked them (components/FamilySessions.tsx). */}
        <FamilySessions linksOnly />
        {/* Make-ups earned by an absence told in advance, the account's own and its children's (components/MyMakeups.tsx). */}
        <MyMakeups linksOnly />
        {/* Their matches in tournaments, leagues, ladders and team leagues, soonest first (components/MyMatches.tsx). */}
        <MyMatches />
        {/* Competitions entered and not over (a tournament entry, a box league or ladder place) are on Play, under *Your
            play*; here are their matches once drawn, and below the past ones (docs/features/booking.md#bookings-on-the-account). */}
        <p className="text-sm text-fg-muted" data-testid="competitions-on-play">
          {t("hub.competitionsOnPlay")}{" "}
          <Link href="/play#your-competitions" className="font-medium text-primary underline">
            {t("hub.competitionsOnPlayLink")}
          </Link>
        </p>
        <Link href="/play#your-plans" className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline" data-testid="account-plans-on-play">{t("poll.myPlans")} · {t("nav.play")} →</Link>
        <MyWaitlist linksOnly />

        {past.length > 0 && <PastBookings t={t} past={past} counterRefunds={counterRefunds} />}
        {/* Tournaments, box-league seasons and team leagues that are over, the latest first (components/PastCompetitions.tsx). */}
        <PastCompetitions />
      </section>
      )}

      <LazySection id="saved-venues" active={activeSection === "saved-venues"} title={t("hub.savedVenues")} anchors={["favourites", "your-usual"]} reserve={180}>
        <div className="space-y-6">
          <FavouriteVenues />
          <MyVenues />
          <Link id="your-usual" href="/" prefetch={false} className="inline-flex min-h-11 items-center gap-1 scroll-mt-4 text-sm font-medium text-primary underline" data-testid="account-routine-on-home">
            <span id="your-usual-title" className="scroll-mt-4">{t("usual.title")}</span> · {t("error.home")} <span aria-hidden>→</span>
          </Link>
        </div>
      </LazySection>

      {/* What they hold: credit by venue, passes, memberships, receipts. */}
      <LazySection
        id="money"
        active={activeSection === "money"}
       
        title={t("hub.money")}
        reserve={240 + headlines.credit.length * 32 + headlines.passes * 180 + headlines.memberships * 150 + (headlines.receipts > 0 ? 200 : 0)}
        headline={
          moneyLines.length > 0 ? (
            <p className="text-base text-fg" data-testid="money-headline">
              {moneyLines.join(" · ")}
            </p>
          ) : (
            <p className="text-sm text-fg-muted" data-testid="money-headline">
              {t("hub.moneyNone")}
            </p>
          )
        }
      >
        <div key={moneyKey} className="space-y-6">
          <Wallet />
          <MyPasses />
          <MyMemberships />
          <MembershipFreeze />
          <MyReceipts />
          {(refunds.length > 0 || counterRefunds.length > 0) && (
            <section data-testid="account-refunds">
              <h3 className="text-lg font-bold">{t("refund.title")}</h3>
              <ul className="mt-3 space-y-2">
                {/* Paid at the counter: each booking's, named by when and where rather than by its code alone. */}
                {counterRefunds.map((r) => {
                  const b = bookings.find((x) => x.id === r.bookingId);
                  if (!b) return null;
                  return (
                    <li key={`counter-${r.bookingId}`} className="text-sm text-fg">
                      <span className="block text-xs text-fg-muted">
                        {t("crf.forBooking", { what: `${b.venueName} · ${bookingWhat(t, b)}`, date: shortDate(b.date, t.locale, true), time: formatHour(b.startHour, t.locale) })}
                      </span>
                      <CounterRefund t={t} status={r} venue={b.venueName} contact={b.venueContact} code={b.code} />
                    </li>
                  );
                })}
                {refunds.map((r) => {
                  const line = refundStatusLine(t, r);
                  const codes = bookings.filter((b) => r.bookingIds.includes(b.id)).map((b) => b.code);
                  return (
                    <li
                      key={r.paymentId}
                      className={`rounded-lg border px-3 py-2 text-sm ${line.late ? "border-amber-300 bg-warning-soft text-warning" : "border-line bg-surface text-fg"}`}
                    >
                      {codes.length > 0 && <span className="mr-2 font-mono text-xs text-fg-muted">{t("refund.forBooking", { code: codes.join(", ") })}</span>}
                      {line.text}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      </LazySection>

      {/* Who they book for: one card per person, the consequential choices in a sheet; forms folded until asked for. */}
      <LazySection
        id="family"
        active={activeSection === "family"}
       
        title={t("hub.family")}
        anchors={["people", "attendance", "pmy-guardian"]}
        reserve={family.people > 0 ? 220 + family.people * 260 : 180}
        headline={
          <p className="text-sm text-fg-muted" data-testid="family-headline">
            {family.people > 0 ? t("hub.familyCount", { n: family.people }) : t("hub.familyNone")}
            {family.toAnswer > 0 ? ` · ${t("hub.familyToAnswer", { n: family.toAnswer })}` : ""}
          </p>
        }
      >
        <div className="space-y-6">
          <ManagedPeople />
          <GuardianMessaging />
          <GuestInvites />
          <MyAttendance />
        </div>
      </LazySection>

      {/* Their details, password, approvals, news and data: kept apart from what they came to do. */}
      <LazySection id="settings" active={activeSection === "settings"} title={t("hub.settings")} anchors={["profile", "sporting-preferences"]} reserve={520}>
        <div className="space-y-6">
          <div className="rounded-xl border border-line bg-surface p-4 sm:p-5">
            <Profile t={t} user={user} phone={phone} gender={gender} onName={(name) => setSummary((s) => (s ? { ...s, user: { ...s.user, name } } : s))} />
          </div>
          <div className="rounded-xl border border-line bg-surface p-4 sm:p-5">
            <ChangePassword endpoint="/api/my/password" />
          </div>
          {listVenue && <PlayerPreferences />}
          <Link href="/account/approvals" className={`${buttonClass({ variant: "secondary", size: "lg" })} w-full justify-between`}>
            {t("apr.accountLink")} <span aria-hidden>→</span>
          </Link>
          <div className="rounded-xl border border-line bg-surface p-4 sm:p-5">
            <VenueNews t={t} />
          </div>
          <div className="rounded-xl border border-line bg-surface p-4 sm:p-5">
            <YourData t={t} />
          </div>
          {(staffWorkspace || listVenue) && (
            <div className="rounded-xl border border-line bg-surface p-4 sm:p-5" data-testid="account-venue-entry">
              <h3 className="font-semibold text-fg">{t(staffWorkspace ? "hub.venueWorkspace" : "hub.venueOwner")}</h3>
              <p className="mt-1 text-sm text-fg-muted">{t(staffWorkspace ? "hub.venueWorkspaceHint" : "hub.venueOwnerHint")}</p>
              <Link href={staffWorkspace ? "/admin" : "/list-your-venue"} className={`${buttonClass({ variant: "secondary", size: "lg" })} mt-3`}>
                {t(staffWorkspace ? "hub.openVenueWorkspace" : "nav.listVenue")}
              </Link>
            </div>
          )}
          <Button variant="secondary" size="lg" onClick={() => void signOut()}>{t("acct.signOut")}</Button>
        </div>
      </LazySection>
        </div>
      </div>
    </div>
  );
}

/** Credit by venue ("Arena credit RM50"), passes and memberships, as one line of headlines from the summary. */
function moneyHeadline(t: T, m: AccountSummary["money"]): string[] {
  const lines = m.credit
    .filter((c) => c.balance > 0)
    .map((c) => (c.venueName ? t("hub.creditAt", { venue: c.venueName, amount: money(c.balance) }) : t("hub.creditAny", { amount: money(c.balance) })));
  if (m.passes > 0) lines.push(m.passes === 1 ? t("hub.passOne") : t("hub.passes", { n: m.passes }));
  if (m.memberships > 0) lines.push(m.memberships === 1 ? t("hub.membershipOne") : t("hub.memberships", { n: m.memberships }));
  return lines;
}

/** Their name, email, phone (and whether it is checked) and the self-description they gave, each with its way to change but the email. */
function Profile({ t, user, phone, gender, onName }: { t: T; user: AccountSummary["user"]; phone: AccountSummary["phone"]; gender: string | null; onName: (name: string) => void }) {
  const link = buttonClass({ variant: "link", size: "lg" });
  return (
    <section aria-labelledby="profile-title">
      <h3 id="profile-title" className="text-lg font-bold">
        {t("hub.details")}
      </h3>
      <dl className="mt-2 space-y-1 text-base">
        <AccountName t={t} name={user.name} onChanged={onName} />
        <div className="flex flex-wrap items-center gap-x-2">
          <dt className="text-fg-muted">{t("auth.email")}</dt>
          <dd>{user.email}</dd>
        </div>
        <div className="flex flex-wrap items-center gap-x-2">
          <dt className="text-fg-muted">{t("auth.phone")}</dt>
          <dd className="flex flex-wrap items-center gap-x-2">
            {user.phone ? (
              <>
                {user.phone}
                {phone?.verified ? (
                  <StatusPill tone="success">{t("phone.checked")}</StatusPill>
                ) : phone?.checks ? (
                  <Link href="/account/phone" className={link}>
                    {t("phone.checkIt")}
                  </Link>
                ) : null}
              </>
            ) : (
              <Link href="/account/phone" className={link}>
                {t("phone.add")}
              </Link>
            )}
          </dd>
        </div>
        {gender && (
          <div className="flex flex-wrap items-center gap-x-2">
            <dt className="text-fg-muted">{t("about.label")}</dt>
            <dd className="flex flex-wrap items-center gap-x-2">
              {t(`about.${gender as "woman" | "man" | "unsaid"}`)}
              <Link href="/account/about" className={link}>
                {t("about.change")}
              </Link>
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}

/** Past and cancelled bookings, folded: newest first, each with *Rate your visit* and *Book again* where they apply. */
function PastBookings({ t, past, counterRefunds }: { t: T; past: AccountBooking[]; counterRefunds: CounterRefundStatus[] }) {
  return (
    <details className="rounded-xl border border-line bg-surface px-4 py-2" data-testid="past-section">
      <summary className="flex min-h-11 cursor-pointer items-center text-base font-semibold text-fg">
        {t("hub.pastCount", { n: past.length })}
      </summary>
      <ScrollRegion label={t("hub.pastCount", { n: past.length })} className="mt-2 pb-2">
        {/* On a phone each row stacks as a small card (no sideways scrolling to find the status or Book again); from the
            small breakpoint it is a table. One set of rows either way. */}
        <table className="block w-full text-sm sm:table sm:min-w-[560px]" data-testid="past-bookings">
          <thead className="hidden sm:table-header-group">
            <tr className="border-b border-line bg-canvas text-left text-xs uppercase tracking-wide text-fg-muted">
              {(["acct.colCode", "acct.colCourt", "acct.colDate", "acct.colTime", "acct.colTotal", "acct.colStatus"] as const).map((h) => (
                <th key={h} className="px-3 py-2 font-semibold">
                  {t(h)}
                </th>
              ))}
              <th>
                <span className="sr-only">{t("hub.actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody className="block sm:table-row-group">
            {past.map((b) => {
              const who = bookingWho(t, b);
              return (
                <Fragment key={b.id}>
                <tr className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-3 last:border-0 sm:table-row sm:p-0">
                  <td className="font-mono text-xs text-fg-muted sm:table-cell sm:px-3 sm:py-2 sm:text-sm">{b.code}</td>
                  <td className="order-first basis-full font-medium sm:order-none sm:table-cell sm:basis-auto sm:px-3 sm:py-2 sm:font-normal">
                    <ActivityGlyph sport={b.sport} /> {bookingWhat(t, b)}
                    {who && <span className="block text-fg-muted">{who}</span>}
                  </td>
                  <td className="whitespace-nowrap sm:table-cell sm:px-3 sm:py-2">{shortDate(b.date, t.locale, true)}</td>
                  <td className="whitespace-nowrap sm:table-cell sm:px-3 sm:py-2">
                    {formatHour(b.startHour, t.locale)} – {formatHour(b.endHour, t.locale)}
                  </td>
                  <td className="sm:table-cell sm:px-3 sm:py-2">{b.totalPrice === 0 ? t("price.free") : `${money(b.totalPrice)}`}</td>
                  <td className="sm:table-cell sm:px-3 sm:py-2">
                    <StatusPill tone={b.status === "confirmed" ? "success" : "neutral"}>{b.status === "confirmed" ? t("acct.played") : t("acct.cancelledLower")}</StatusPill>
                    {/* Paid at the counter: where the money stands, in a line (the whole of it under Refunds). */}
                    {counterRefunds
                      .filter((r) => r.bookingId === b.id)
                      .map((r) => (
                        <CounterRefund key={r.bookingId} t={t} status={r} venue={b.venueName} compact />
                      ))}
                  </td>
                  <td className="basis-full sm:table-cell sm:basis-auto sm:px-3 sm:py-2 sm:text-right">
                    <span className="inline-flex flex-wrap items-center gap-3">
                      <Link href={`/my-booking?code=${encodeURIComponent(b.code)}`} prefetch={false} className={buttonClass({ variant: "link", size: "lg" })}>{t("nav.myBooking")}</Link>
                      {b.reviewUrl && (
                        <a href={b.reviewUrl} className={buttonClass({ variant: "link", size: "lg" })}>
                          {t("review.rate")}
                        </a>
                      )}
                      {b.classId === null && <BookAgain code={b.code} />}
                      {/* A game they opened on it: the same game again, booked afresh and the form filled from it. */}
                      {b.classId === null && b.status === "confirmed" && b.openGameId ? <BookAgain game={b.openGameId} /> : null}
                    </span>
                  </td>
                </tr>
                {/* Their own list of who owes them for it, after the game too, and said to need updating once cancelled
                    (lib/share-lists.ts): one kept is always here; a new one is offered for the last fortnight's bookings only. */}
                {b.whoOwes && (b.whoOwes.list || b.date >= addDays(todayISO(b.venueTimeZone), -14)) && (
                  <tr className="block border-b border-line pb-3 last:border-0 sm:table-row">
                    <td colSpan={7} className="block sm:table-cell sm:px-3 sm:pb-3">
                      <WhoOwesYou bookingId={b.id} initial={b.whoOwes} />
                    </td>
                  </tr>
                )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </ScrollRegion>
    </details>
  );
}

/** Venues this account asked for news from, each with a way to stop (lib/marketing.ts). */
function VenueNews({ t }: { t: T }) {
  const [consents, setConsents] = useState<{ id: number; venueName: string; email: string; consentedAt: string; withdrawnAt: string | null }[] | null>(null);
  useEffect(() => {
    fetch("/api/my/marketing", { cache: "no-store" })
      .then((r) => readJson(r))
      .then((d) => setConsents(d.consents ?? []))
      .catch(() => setConsents([]));
  }, []);
  if (consents === null) return null;
  return (
    <section>
      <h3 className="text-lg font-bold">{t("mkt.acctTitle")}</h3>
      <div className="mt-3 rounded-xl border border-line bg-surface p-5 text-sm shadow-sm">
        {consents.length === 0 ? (
          <p className="text-fg-muted">{t("mkt.acctNone")}</p>
        ) : (
          <ul className="divide-y divide-line">
            {consents.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <span className="font-medium">{c.venueName}</span>{" "}
                  <span className="text-fg-muted">
                    · {c.email} · {c.withdrawnAt ? t("mkt.acctStopped") : t("mkt.acctSince", { date: shortDate(c.consentedAt.slice(0, 10), t.locale, true) })}
                  </span>
                </span>
                {!c.withdrawnAt && (
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={async () => {
                      const res = await fetch("/api/my/marketing", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ id: c.id }),
                      });
                      if (res.ok) setConsents((await readJson(res)).consents);
                    }}
                  >
                    {t("mkt.acctStop")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/**
 * The two things a person is entitled to do with their own data: take a copy,
 * and be forgotten.
 */
function YourData({ t }: { t: T }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");

  async function close() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/my/erase", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: typed }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("data.closeFailed"));
      window.location.href = "/";
    } catch (err) {
      setError(err instanceof Error ? err.message : t("data.closeFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h3 className="text-lg font-bold">{t("data.title")}</h3>
      <div className="mt-3 rounded-xl border border-line bg-surface p-5 shadow-sm">
        <p className="text-sm text-fg-muted">
          {t("data.intro1")}{" "}
          <a href="/privacy" className="font-medium text-primary underline">
            {t("data.privacyLink")}
          </a>
          .
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          <a href="/api/my/data" className={buttonClass({ variant: "secondary", size: "lg" })}>
            {t("data.download")}
          </a>
          {!confirming && (
            <Button variant="danger" size="lg" onClick={() => setConfirming(true)}>
              {t("data.close")}
            </Button>
          )}
        </div>

        {confirming && (
          <div className="mt-4 rounded-lg border border-red-200 bg-danger-soft p-4">
            <p className="text-sm font-semibold text-danger">{t("data.irreversible")}</p>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-sm text-danger">
              <li>
                {t("data.point1")} {t("d8b.data.money")}
              </li>
              <li>{t("data.point2")}</li>
              <li>{t("data.point3")}</li>
              <li>{t("data.point4")}</li>
            </ul>
            <p className="mt-2 text-sm text-danger">{t("data.owedFirst")}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={t("data.typeDelete")}
                aria-label={t("data.typeDelete")}
                className="min-h-11 w-40 rounded-md border border-red-300 px-3 py-1.5 text-base focus:border-red-500 focus:outline-none"
              />
              <Button variant="danger" size="lg" onClick={close} disabled={typed !== "DELETE"} busy={busy} busyLabel={t("data.closing")}>
                {t("data.close")}
              </Button>
              <Button
                variant="secondary"
                size="lg"
                onClick={() => {
                  setConfirming(false);
                  setTyped("");
                }}
              >
                {t("data.keep")}
              </Button>
            </div>
            <FormError id="close-account-error" message={error} className="mt-2" />
          </div>
        )}
      </div>
    </section>
  );
}

/** What was just done, said where it applies and brought into view: never at the top of a long page, out of sight. */
function Notice({ text, className = "" }: { text: string; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    ref.current?.scrollIntoView?.({ block: "nearest", behavior: still ? "auto" : "smooth" });
  }, [text]);
  return (
    <p ref={ref} role="status" data-testid="booking-notice" className={`rounded-lg border border-line bg-canvas px-4 py-3 text-sm text-fg ${className}`}>
      {text}
    </p>
  );
}

function BookingCard({
  t,
  booking: b,
  notice,
  onCancel,
  onCancelSeries,
  onChanged,
  renew,
  onRenewed,
  hostable = false,
}: {
  t: T;
  booking: AccountBooking;
  /** A game can be opened on it now (lib/games.ts hostableBookings): offered as "Open this booking to players". */
  hostable?: boolean;
  /** The week a weekly series is listed by (its next): its renewal, where it is offered (components/SeriesRenew.tsx). */
  renew?: boolean;
  onRenewed?: () => void;
  /** What was just done to this booking (a change of time, somebody taken off), said on it. */
  notice?: string;
  onCancel: () => void;
  onCancelSeries?: () => void;
  /** Somebody was taken off it (lib/place-withdrawals.ts): what happened, to show, and the list read again. */
  onChanged?: (message: string) => void;
}) {
  const shareInfo = {
    code: b.code,
    date: b.date,
    startHour: b.startHour,
    endHour: b.endHour,
    courtName: b.courtName,
    venueName: b.venueName,
    venueAddress: b.venueAddress,
    timeZone: b.venueTimeZone,
    totalPrice: b.totalPrice,
  };
  // Held until paid online (lib/holds.ts): said so, never "confirmed" or "pay at the counter" while it runs.
  const held = isHeld(b);
  const [changing, setChanging] = useState(false);
  const terms = lateNow(b);
  // Started (still listed until it ends): nothing to change or cancel online, so neither is offered.
  const begun = hoursUntilSlot(b.date, b.startHour, b.venueTimeZone) <= 0;
  const who = bookingWho(t, b);
  // Players are in the open game on it: its time moves through the game, which asks them (PLY-07; lib/game-moves.ts).
  const gameMoves = !!b.openGameId && (b.openGamePlayers ?? 0) > 0;
  return (
    <div id={`booking-${b.id}`} className="scroll-mt-4 rounded-xl border border-line bg-surface p-5 shadow-sm" data-testid={`booking-card-${b.code}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {/* Who it is for, where that is somebody the account books for (a child; ADR 0023), then what it is. */}
          {who && <p className="text-base font-bold text-fg">{who}</p>}
          <p className={who ? "text-base text-fg" : "text-base font-bold text-fg"}>
            <ActivityGlyph sport={b.sport} /> {bookingWhat(t, b)}
          </p>
        </div>
        <span data-testid="booking-pill-wrap" className="shrink-0">
          <StatusPill tone={held ? "warning" : "success"}>
            <span data-testid="booking-pill">{held ? t("hold.pill") : t("mine.confirmed")}</span>
          </StatusPill>
        </span>
      </div>
      {notice && <Notice text={notice} className="mt-3" />}
      <div className="mt-2 space-y-1 text-sm text-fg-muted">
        <p className="font-medium text-fg">
          {shortDate(b.date, t.locale, true)} · {formatHour(b.startHour, t.locale)} – {formatHour(b.endHour, t.locale)}
        </p>
        <p>
          {b.venueName} ({b.venueArea})
        </p>
        <p className="font-medium text-fg" data-testid="booking-paid">
          {b.totalPrice === 0 || held ? bookingPaidWords(t, b) : `${money(b.totalPrice)} · ${bookingPaidWords(t, b)}`}
        </p>
        {b.openGameId ? (
          <p>
            <Link href={`/games/mine?game=${b.openGameId}`} className="font-medium text-primary underline" data-testid={`carries-game-${b.code}`}>
              {(b.openGamePlayers ?? 0) > 0 ? t("bw.gamePlayers", { n: b.openGamePlayers ?? 0 }) : t("bw.game")}
            </Link>
          </p>
        ) : null}
        {b.seriesCode && <p className="font-mono text-xs">{t("hub.series", { code: b.seriesCode })}</p>}
        <p className="font-mono text-xs">{b.code}</p>
        {/* Its number, for whatever here says to call the venue (audit R8 X2-10). */}
        <VenueContact t={t} venue={b.venueName} contact={b.venueContact} code={b.code} className="text-fg-muted" />
      </div>
      <Link href={`/my-booking?code=${encodeURIComponent(b.code)}`} prefetch={false} className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary underline" data-testid={`manage-booking-${b.code}`}>{t("nav.myBooking")} <span aria-hidden="true">›</span></Link>
      <HoldNotice booking={b} timeZone={b.venueTimeZone} />
      {/* Unpaid reservations keep their payment path visible, including an expiring hold. */}
      <BookingPayment booking={b} phone={b.phone} payOnline={!!b.payOnline} depositPercent={b.depositPercent ?? null} venueName={b.venueName} openGameId={b.openGameId ?? null} />
      {b.checkedInAt && <p className="mt-3 rounded-lg bg-success-soft px-3 py-2 text-center text-sm font-medium text-success">{t("mine.checkedIn")}</p>}
      {/* A lesson the venue moved: cancelling it with everything back, the customer's own act (lib/lesson-venue-moves.ts). */}
      {onChanged && b.movedLesson && (
        <MovedLesson
          offer={b.movedLesson}
          zone={b.venueTimeZone}
          cancel={() => fetch("/api/my/bookings/cancel-moved", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookingId: b.id }) })}
          onCancelled={() => onChanged(t("clsb.moved.done"))}
        />
      )}
      {/* My Booking is the main destination; keep the existing account actions available
          during the management-parity transition, without showing every tool at once. */}
      <details className="mt-3 border-t border-line pt-2" data-testid="account-booking-actions">
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-fg">{t("hub.actions")}</summary>
        <div className="space-y-2">
      {b.whoOwes && <WhoOwesYou bookingId={b.id} initial={b.whoOwes} />}
      {!b.checkedInAt && b.checkInToken && <CheckInQr token={b.checkInToken} />}
      {/* Another time, as My Booking moves it: by its code and the phone it was booked with; with players in its game, through the game. */}
      {onChanged && !begun && b.classId === null && gameMoves && (
        <div className="mt-3">
          <p className="text-sm text-fg-muted">{t("bw.moveGameNote")}</p>
          <ButtonLink href={`/games/mine?game=${b.openGameId}`} variant="secondary" size="lg" full className="mt-2" data-testid={`move-game-${b.code}`}>
            {t("bw.moveGame")}
          </ButtonLink>
        </div>
      )}
      {onChanged &&
        !begun &&
        b.classId === null &&
        !gameMoves &&
        (changing ? (
          <div className="mt-3">
            {b.coachId && <p className="mb-2 text-sm text-fg-muted">{t("fin6.lessonKeepsCoach")}</p>}
            <ChangeTime
              booking={b}
              lastDate={b.lastDate}
              optionsUrl={(date) => `/api/bookings/reschedule?code=${encodeURIComponent(b.code)}&date=${date}`}
              optionsPhone={b.phone}
              quote={(o, date) =>
                fetch("/api/bookings/reschedule", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ code: b.code, phone: b.phone, date, start: o.startMin, preview: true }),
                })
              }
              submit={(o, date) =>
                fetch("/api/bookings/reschedule", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ code: b.code, phone: b.phone, date, start: o.startMin }),
                })
              }
              onDone={(_booking, message) => {
                setChanging(false);
                onChanged(message);
              }}
              onClose={() => setChanging(false)}
            />
          </div>
        ) : (
          <Button variant="secondary" size="lg" full className="mt-3" onClick={() => setChanging(true)}>
            {t("resched.button")}
          </Button>
        ))}
      {/* The host's way in to finding players, only where opening a game on it would be accepted (docs/features/matchmaking.md#hosting-and-joining). */}
      {hostable && !b.openGameId && (
        <ButtonLink href={`/games/host?booking=${encodeURIComponent(b.code)}`} variant="quiet" size="lg" full className="mt-2" data-testid={`open-to-players-${b.code}`}>
          {t("games.openThisBooking")}
        </ButtonLink>
      )}
      {/* A class place: can't come is the cancel before the cutoff, a notice to the venue after it (components/CantCome.tsx). */}
      {onChanged && b.classId !== null && <CantCome source={{ bookingId: b.id }} who={b.participantName ?? null} onCancel={onCancel} onDone={onChanged} />}
      {/* Several people on it: one can be taken off, the others staying booked. */}
      {onChanged && !begun && b.classId === null && (b.participantName || (b.players ?? 1) > 1) && (
        <WithdrawPeople source={{ bookingId: b.id }} onDone={(_booking, message) => onChanged(message)} />
      )}
      {/* Cancel: asked first in a dialog that says what happens (FAM-07); once it has started, not offered. */}
      {begun && <p className="mt-2 text-sm text-fg-muted" data-testid="booking-started">{t("mine.startedNoChanges")}</p>}
      <div className={`mt-2 grid gap-2 ${onCancelSeries ? "sm:grid-cols-2" : ""}`}>
        {!begun && (
          <Button variant="danger" size="lg" full onClick={onCancel}>
            {/* Past the cutoff where the venue lets a court be given back, nothing refunded (lib/cancel-policy.ts). */}
            {terms.late && terms.giveBack ? t("q8a.giveBack") : t("mine.cancelBooking")}
          </Button>
        )}
        {onCancelSeries && (
          <Button variant="danger" size="lg" full onClick={onCancelSeries}>
            {t("acct.cancelWholeSeries")}
          </Button>
        )}
      </div>
      {renew && <SeriesRenew code={b.code} phone={b.phone} signedIn={true} timeZone={b.venueTimeZone ?? undefined} onRenewed={onRenewed} />}
      {/* Sharing and calendars: under More, so the card keeps one main and one other action in sight. */}
      <details className="mt-3">
        <summary className={`${buttonClass({ variant: "quiet", size: "lg" })} cursor-pointer`}>{t("hub.shareMore")}</summary>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <a href={whatsappShareUrl(shareInfo, t)} target="_blank" rel="noopener noreferrer" className={buttonClass({ variant: "secondary", size: "md" })}>
            {t("acct.share")}
          </a>
          {/* The same message for any other app: Telegram, Messenger, a text message. */}
          <CopyButton
            text={bookingShareText(shareInfo, t)}
            label={t("share.copyMessage")}
            copiedLabel={t("share.copied")}
            failedLabel={t("share.copyFailed")}
            className={buttonClass({ variant: "secondary", size: "md" })}
          />
          <a href={googleCalendarUrl(shareInfo)} target="_blank" rel="noopener noreferrer" className={buttonClass({ variant: "secondary", size: "md" })}>
            {t("acct.calendar")}
          </a>
          <Button variant="secondary" size="md" onClick={() => downloadIcs(shareInfo)}>
            .ics
          </Button>
        </div>
      </details>
        </div>
      </details>
    </div>
  );
}
