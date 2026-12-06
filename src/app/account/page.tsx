"use client";

import { readJson } from "@/lib/read-response";
import { ActivityGlyph } from "@/components/Glyph";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatHour, hoursUntilSlot } from "@/lib/time";

import type { User } from "@/lib/auth";
import type { PhoneStatus } from "@/lib/phone-check";
import type { UserBookingRow } from "@/lib/store";
import { downloadIcs, googleCalendarUrl, whatsappShareUrl } from "@/lib/booking-links";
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
import { BookAgain } from "@/components/BookAgain";
import { YourUsual } from "@/components/YourUsual";
import { MyMatches } from "@/components/MyMatches";
import { PastCompetitions } from "@/components/PastCompetitions";
import { MyVenues } from "@/components/MyVenues";
import { GuestInvites } from "@/components/GuestInvites";
import ManagedPeople from "@/components/ManagedPeople";
import GuardianMessaging from "@/components/GuardianMessaging";
import { useT } from "@/components/Language";
import { SeriesCancel } from "@/components/SeriesCancel";
import { SeriesRenew } from "@/components/SeriesRenew";
import { BookingPayment, HoldNotice, isHeld } from "@/components/BookingPayment";
import { ChangeTime } from "@/components/ChangeTime";
import { WithdrawPeople } from "@/components/WithdrawPeople";
import { MovedLesson } from "@/components/MovedLesson";
import type { MovedLessonOffer } from "@/lib/lesson-venue-moves";
import { translateError } from "@/lib/i18n";
import { refundLines, refundStatusLine } from "@/lib/refund-text";
import type { RefundStatus } from "@/lib/payments";
import type { T } from "@/lib/i18n";
import { money, shortDate } from "@/lib/region";
import VenueContact from "@/components/VenueContact";
import { CantCome } from "@/components/CantCome";
import MyMakeups from "@/components/MyMakeups";
import FamilySessions from "@/components/FamilySessions";
import { pastNewestFirst, stillToCome, upcomingSoonestFirst } from "@/lib/booking-order";

/**
 * One of the account's bookings, with what My Booking says of it while it is
 * still to come (app/api/my/bookings): so this page offers the same.
 */
type AccountBooking = UserBookingRow & { payOnline?: boolean; depositPercent?: number | null; lastDate?: string; movedLesson?: MovedLessonOffer | null };

/** Past the free-cancellation cutoff, and what cancelling online does then: the share kept, all of it (giving the court back), or nothing to do online. */
function lateNow(b: UserBookingRow): { late: boolean; keep: number | null; giveBack: boolean } {
  const late = hoursUntilSlot(b.date, b.startHour, b.venueTimeZone) < b.venueCancelCutoffHours;
  const giveBack = b.venueLateCancelKeep === null && b.venueLateGiveBack;
  return { late, keep: b.venueLateCancelKeep ?? (giveBack ? 100 : null), giveBack };
}

export default function AccountPage() {
  const router = useRouter();
  const t = useT();
  const [user, setUser] = useState<User | null>(null);
  const [phone, setPhone] = useState<PhoneStatus | null>(null);
  const [gender, setGender] = useState<string | null>(null);
  const [bookings, setBookings] = useState<AccountBooking[] | null>(null);
  const [refunds, setRefunds] = useState<RefundStatus[]>([]);
  // The bookings a game can be opened on now, by the server's own rules (lib/games.ts hostableBookings).
  const [hostable, setHostable] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  // What a cancel, a change of time or a withdrawal did: on the booking it concerns while that is still listed, else above the list.
  const [notice, setNotice] = useState<{ text: string; bookingId: number | null } | null>(null);
  const say = (text: string | null, bookingId: number | null = null) => setNotice(text ? { text, bookingId } : null);

  const load = useCallback(async () => {
    try {
      const meRes = await fetch("/api/auth/me", { cache: "no-store" });
      const me = await readJson(meRes);
      if (!me.user) {
        router.replace("/login");
        return;
      }
      setUser(me.user);
      setPhone(me.phone ?? null);
      setGender(me.gender ?? null);
      const res = await fetch("/api/my/bookings", { cache: "no-store" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("acct.loadFailed"));
      setBookings(data.bookings);
      setRefunds(data.refunds ?? []);
      // Not waited for: the bookings show at once, and "Open this booking to players" joins those it fits.
      fetch("/api/games/hostable", { cache: "no-store" })
        .then((r) => (r.ok ? readJson(r) : null))
        .then((d) => setHostable(Array.isArray(d?.codes) ? d.codes : []))
        .catch(() => setHostable([]));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("acct.loadFailed"));
    } finally {
      setLoaded(true);
    }
  }, [router, t]);

  useEffect(() => {
    load();
  }, [load]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/";
  }

  /** The series whose weeks are being chosen to cancel (components/SeriesCancel.tsx). */
  const [seriesOpen, setSeriesOpen] = useState<{ code: string; phone: string } | null>(null);
  function cancelSeries(seriesCode: string, phone: string) {
    setError(null);
    setSeriesOpen({ code: seriesCode, phone });
  }


  async function cancel(b: UserBookingRow) {
    const terms = lateNow(b);
    const keep = terms.keep;
    const late = keep !== null && terms.late;
    const askLate = late && keep > 0 && b.paymentStatus === "paid" && b.totalPrice > 0;
    // Late and unpaid: no fee, but a strike against the number, where the venue counts them.
    const strike = late && b.paymentStatus !== "paid" && b.venueStrikeLimit !== null;
    if (
      !window.confirm(
        askLate
          ? terms.giveBack
            ? t("q8a.giveBackConfirm")
            : t("mine.lateCancelConfirm", { pct: keep })
          : strike
            ? t("mine.lateStrikeConfirm")
            : t("mine.cancelConfirm")
      )
    )
      return;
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
      say(lines.length > 0 ? lines.join(" ") : null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("mine.cancelFailed"));
    }
  }

  if (!loaded || !user) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">
        {t("classes.loading")}
      </div>
    );
  }

  // Soonest first, the next one at the top; past and cancelled ones below, newest first (lib/booking-order.ts).
  const upcoming = upcomingSoonestFirst((bookings ?? []).filter(stillToCome));
  const past = pastNewestFirst((bookings ?? []).filter((b) => !stillToCome(b)));
  // Each weekly series' last week still to come: where renewing it is offered.
  const lastOfSeries = new Map<string, number>();
  for (const b of upcoming) if (b.seriesCode) lastOfSeries.set(b.seriesCode, b.id);
  // A notice for a booking still listed is shown on its card; one for a booking gone from the list (cancelled), above the list.
  const noticeOnCard = notice?.bookingId != null && upcoming.some((b) => b.id === notice.bookingId) ? notice.bookingId : null;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("acct.greeting", { name: user.name })}</h1>
          <p className="mt-1 text-sm text-slate-600">
            {user.email}
            {" · "}
            {user.phone ? (
              <>
                {user.phone}{" "}
                {phone?.verified ? (
                  <span className="text-emerald-700">✓ {t("phone.checked")}</span>
                ) : phone?.checks ? (
                  <Link href="/account/phone" className="font-medium text-brand-700 underline">
                    {t("phone.checkIt")}
                  </Link>
                ) : null}
              </>
            ) : (
              <Link href="/account/phone" className="font-medium text-brand-700 underline">
                {t("phone.add")}
              </Link>
            )}
            {gender && (
              <>
                {" · "}
                {t("about.label")}: {t(`about.${gender as "woman" | "man" | "unsaid"}`)}{" "}
                <Link href="/account/about" className="text-brand-700 underline">
                  {t("about.change")}
                </Link>
              </>
            )}
          </p>
        </div>
        <button
          onClick={logout}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:border-brand-600 hover:text-brand-700"
        >
          {t("acct.signOut")}
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* The bookings still to come first: what the account is opened for most, before money, passes and settings. */}
      <section>
        <h2 className="text-lg font-bold">{t("acct.upcoming")}</h2>
        {notice && noticeOnCard === null && <Notice text={notice.text} className="mt-3" />}
        {seriesOpen && (
          <div className="mt-3">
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
                load();
              }}
            />
          </div>
        )}
        {upcoming.length === 0 ? (
          <div className="mt-3 rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">
            {t("acct.noneUpcoming")}{" "}
            <Link href="/" className="font-medium text-brand-700 underline">
              {t("acct.bookOne")}
            </Link>
          </div>
        ) : (
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {upcoming.map((b) => (
              <BookingCard
                key={b.id}
                t={t}
                booking={b}
                notice={noticeOnCard === b.id ? notice?.text : undefined}
                onCancel={() => cancel(b)}
                onCancelSeries={
                  b.seriesCode ? () => cancelSeries(b.seriesCode!, b.phone) : undefined
                }
                renew={b.seriesCode !== null && b.classId === null && lastOfSeries.get(b.seriesCode) === b.id}
                hostable={hostable.includes(b.code)}
                onRenewed={load}
                onChanged={(message) => {
                  say(message, b.id);
                  load();
                }}
              />
            ))}
          </div>
        )}
      </section>

      {/* Their personal entry code for a venue's door or turnstile, where one takes it (components/EntryPass.tsx, ADR 0090). */}
      <EntryPass />
      {/* Their matches in tournaments, leagues, ladders and team leagues, soonest first (components/MyMatches.tsx). */}
      <MyMatches />
      {/* Tournaments, box-league seasons and team leagues that are over, the latest first (components/PastCompetitions.tsx). */}
      <PastCompetitions />
      {/* The children this account is a guardian of: their sessions, whoever booked them (components/FamilySessions.tsx). */}
      <FamilySessions />
      {/* Make-ups earned by an absence told in advance, the account's own and its children's (components/MyMakeups.tsx). */}
      <MyMakeups />

      {/* Where they usually play, with the next free times near their usual one (components/YourUsual.tsx). */}
      <YourUsual />

      <ChangePassword endpoint="/api/my/password" />

      <MyVenues />
      <Link href="/account/approvals" className="block rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-brand-700 shadow-sm hover:bg-slate-50">
        {t("apr.accountLink")} →
      </Link>
      <ManagedPeople />
      <GuardianMessaging />
      <GuestInvites />

      <Wallet />

      <MyPasses />

      <MyMemberships />
      <MembershipFreeze />

      <MyReceipts />

      <MyAttendance />

      <MyWaitlist phone={user.phone} />

      {refunds.length > 0 && (
        <section>
          <div>
            <h2 className="text-lg font-bold">{t("refund.title")}</h2>
            <ul className="mt-3 space-y-2">
              {refunds.map((r) => {
                const line = refundStatusLine(t, r);
                const codes = (bookings ?? []).filter((b) => r.bookingIds.includes(b.id)).map((b) => b.code);
                return (
                  <li
                    key={r.paymentId}
                    className={`rounded-lg border px-3 py-2 text-sm ${line.late ? "border-amber-300 bg-amber-50 text-amber-900" : "border-slate-200 bg-white text-slate-700"}`}
                  >
                    {codes.length > 0 && <span className="mr-2 font-mono text-xs text-slate-500">{t("refund.forBooking", { code: codes.join(", ") })}</span>}
                    {line.text}
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      )}

      {past.length > 0 && (
        <section>
          <h2 className="text-lg font-bold">{t("acct.pastTitle")}</h2>
          <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            {/* On a phone each row stacks as a small card (no sideways scrolling to find the status or Book again); from the
                small breakpoint it is a table. One set of rows either way. */}
            <table className="block w-full text-sm sm:table sm:min-w-[560px]" data-testid="past-bookings">
              <thead className="hidden sm:table-header-group">
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  {(
                    [
                      "acct.colCode",
                      "acct.colCourt",
                      "acct.colDate",
                      "acct.colTime",
                      "acct.colTotal",
                      "acct.colStatus",
                    ] as const
                  ).map((h) => (
                    <th key={h} className="px-3 py-2 font-semibold">
                      {t(h)}
                    </th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody className="block sm:table-row-group">
                {past.map((b) => (
                  <tr key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 px-4 py-3 last:border-0 sm:table-row sm:p-0">
                    <td className="font-mono text-xs text-brand-700 sm:table-cell sm:px-3 sm:py-2 sm:text-sm">{b.code}</td>
                    <td className="order-first basis-full font-medium sm:order-none sm:table-cell sm:basis-auto sm:px-3 sm:py-2 sm:font-normal">
                      <ActivityGlyph sport={b.sport} /> {b.classTitle ? `${b.classTitle} · ${b.courtName}` : b.courtName}
                    </td>
                    <td className="whitespace-nowrap sm:table-cell sm:px-3 sm:py-2">{shortDate(b.date, t.locale, true)}</td>
                    <td className="whitespace-nowrap sm:table-cell sm:px-3 sm:py-2">
                      {formatHour(b.startHour, t.locale)} – {formatHour(b.endHour, t.locale)}
                    </td>
                    <td className="sm:table-cell sm:px-3 sm:py-2">{b.totalPrice === 0 ? t("price.free") : `${money(b.totalPrice)}`}</td>
                    <td className="sm:table-cell sm:px-3 sm:py-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          b.status === "confirmed"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {b.status === "confirmed"
                          ? t("acct.played")
                          : t("acct.cancelledLower")}
                      </span>
                    </td>
                    <td className="basis-full sm:table-cell sm:basis-auto sm:px-3 sm:py-2 sm:text-right">
                      <span className="inline-flex items-center gap-3">
                        {b.reviewUrl && (
                          <a href={b.reviewUrl} className="whitespace-nowrap text-sm font-semibold text-brand-700 underline">
                            ★ {t("review.rate")}
                          </a>
                        )}
                        {b.classId === null && <BookAgain code={b.code} />}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <VenueNews t={t} />

      <YourData t={t} />
    </div>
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
      <h2 className="text-lg font-bold">{t("mkt.acctTitle")}</h2>
      <div className="mt-3 rounded-xl border border-slate-200 bg-white p-5 text-sm shadow-sm">
        {consents.length === 0 ? (
          <p className="text-slate-600">{t("mkt.acctNone")}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {consents.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <span className="font-medium">{c.venueName}</span>{" "}
                  <span className="text-slate-500">
                    · {c.email} · {c.withdrawnAt ? t("mkt.acctStopped") : t("mkt.acctSince", { date: c.consentedAt.slice(0, 10) })}
                  </span>
                </span>
                {!c.withdrawnAt && (
                  <button
                    type="button"
                    className="font-medium text-brand-700 underline"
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
                  </button>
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
      <h2 className="text-lg font-bold">{t("data.title")}</h2>
      <div className="mt-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <p className="text-sm text-slate-600">
          {t("data.intro1")}{" "}
          <a href="/privacy" className="font-medium text-brand-700 underline">
            {t("data.privacyLink")}
          </a>
          .
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          <a
            href="/api/my/data"
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:border-brand-600 hover:text-brand-700"
          >
            {t("data.download")}
          </a>
          {!confirming && (
            <button
              onClick={() => setConfirming(true)}
              className="rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50"
            >
              {t("data.close")}
            </button>
          )}
        </div>

        {confirming && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4">
            <p className="text-sm font-semibold text-red-800">{t("data.irreversible")}</p>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-sm text-red-700">
              <li>
                {t("data.point1")} {t("d8b.data.money")}
              </li>
              <li>{t("data.point2")}</li>
              <li>{t("data.point3")}</li>
              <li>{t("data.point4")}</li>
            </ul>
            <p className="mt-2 text-sm text-red-700">
              {t("data.owedFirst")}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={t("data.typeDelete")}
                className="w-40 rounded-md border border-red-300 px-3 py-1.5 text-sm focus:border-red-500 focus:outline-none"
              />
              <button
                onClick={close}
                disabled={busy || typed !== "DELETE"}
                className="rounded-lg bg-red-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40"
              >
                {busy ? t("data.closing") : t("data.close")}
              </button>
              <button
                onClick={() => {
                  setConfirming(false);
                  setTyped("");
                }}
                className="px-3 py-1.5 text-sm font-medium text-slate-600 hover:text-slate-800"
              >
                {t("data.keep")}
              </button>
            </div>
            {error && <p className="mt-2 text-sm font-medium text-red-800">{error}</p>}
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
    ref.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [text]);
  return (
    <p ref={ref} role="status" data-testid="booking-notice" className={`rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 ${className}`}>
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
  /** The last week of a weekly series still to come: its renewal, where it is offered (components/SeriesRenew.tsx). */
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
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <div className="font-mono text-lg font-bold text-brand-700">{b.code}</div>
        <div className="flex items-center gap-1.5">
          {b.seriesCode && (
            <span
              className="rounded-full bg-violet-50 px-2.5 py-1 font-mono text-xs font-semibold text-violet-700"
              title={t("acct.seriesTitle")}
            >
              🔁 {b.seriesCode}
            </span>
          )}
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${held ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-700"}`}
            data-testid="booking-pill"
          >
            {held ? t("hold.pill") : t("mine.confirmed")}
          </span>
        </div>
      </div>
      {notice && <Notice text={notice} className="mt-3" />}
      <div className="mt-3 space-y-1 text-sm">
        <div className="font-semibold">
          {/* A class place names its class, with the room it is in. */}
          <ActivityGlyph sport={b.sport} /> {b.classTitle ? `${b.classTitle} · ${b.courtName}` : b.courtName}
        </div>
        {/* Who takes part, where that is somebody the account books for (a child; ADR 0023). */}
        {b.participantName && <div className="font-medium text-slate-700">{t("guard.forLine", { name: b.participantName })}</div>}
        <div className="text-slate-600">
          {b.venueName} ({b.venueArea})
        </div>
        <div className="text-slate-600">
          📅 {shortDate(b.date, t.locale, true)} · {formatHour(b.startHour, t.locale)} – {formatHour(b.endHour, t.locale)}
        </div>
        {/* Its number, for whatever here says to call the venue (audit R8 X2-10). */}
        <VenueContact t={t} venue={b.venueName} contact={b.venueContact} code={b.code} className="text-slate-600" />
        <div className="font-medium">
          {held ? (
            t("hold.total", { amount: b.totalPrice })
          ) : (
            <>
              {b.totalPrice === 0 ? t("price.free") : `${money(b.totalPrice)}`}{" "}
              {b.totalPrice === 0 ? null : b.paymentStatus === "paid" ? (
                <span className="text-emerald-700">{t("acct.paid")}</span>
              ) : (
                <span className="text-slate-500">{t("acct.payAtCounter")}</span>
              )}
            </>
          )}
        </div>
      </div>
      <HoldNotice booking={b} timeZone={b.venueTimeZone} />
      {/* Pay online, or split the cost: the same as My Booking offers (components/BookingPayment.tsx). */}
      <BookingPayment booking={b} phone={b.phone} payOnline={!!b.payOnline} depositPercent={b.depositPercent ?? null} venueName={b.venueName} openGameId={b.openGameId ?? null} />
      {b.checkedInAt ? (
        <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-center text-xs font-medium text-emerald-700">
          {t("mine.checkedIn")}
        </p>
      ) : (
        b.checkInToken && <CheckInQr token={b.checkInToken} />
      )}
      <div className="mt-4 grid grid-cols-3 gap-2 text-xs font-medium">
        <a
          href={whatsappShareUrl(shareInfo, t)}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-lg border border-slate-300 py-1.5 text-center text-slate-700 hover:border-brand-500 hover:text-brand-700"
        >
          💬 {t("acct.share")}
        </a>
        <a
          href={googleCalendarUrl(shareInfo)}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-lg border border-slate-300 py-1.5 text-center text-slate-700 hover:border-brand-500 hover:text-brand-700"
        >
          📅 {t("acct.calendar")}
        </a>
        <button
          type="button"
          onClick={() => downloadIcs(shareInfo)}
          className="rounded-lg border border-slate-300 py-1.5 text-center text-slate-700 hover:border-brand-500 hover:text-brand-700"
        >
          ⬇️ .ics
        </button>
      </div>
      {/* A lesson the venue moved: cancelling it with everything back, the customer's own act (lib/lesson-venue-moves.ts). */}
      {onChanged && b.movedLesson && (
        <MovedLesson
          offer={b.movedLesson}
          zone={b.venueTimeZone}
          cancel={() => fetch("/api/my/bookings/cancel-moved", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookingId: b.id }) })}
          onCancelled={() => onChanged(t("clsb.moved.done"))}
        />
      )}
      {/* Another time, as My Booking moves it: by its code and the phone it was booked with. */}
      {onChanged && b.classId === null &&
        (changing ? (
          <div className="mt-3">
            {b.coachId && <p className="mb-2 text-xs text-slate-500">{t("fin6.lessonKeepsCoach")}</p>}
            <ChangeTime
              booking={b}
              lastDate={b.lastDate}
              optionsUrl={(date) =>
                `/api/bookings/reschedule?code=${encodeURIComponent(b.code)}&phone=${encodeURIComponent(b.phone)}&date=${date}`
              }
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
          <button
            type="button"
            onClick={() => setChanging(true)}
            className="mt-3 w-full rounded-lg border border-brand-300 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
          >
            {t("resched.button")}
          </button>
        ))}
      {/* The host's way in to finding players, only where opening a game on it would be accepted (docs/features/matchmaking.md#hosting-and-joining). */}
      {hostable && !b.openGameId && (
        <Link
          href={`/games?booking=${encodeURIComponent(b.code)}`}
          className="mt-2 block w-full rounded-lg border border-brand-300 py-1.5 text-center text-xs font-semibold text-brand-700 hover:bg-brand-50"
          data-testid={`open-to-players-${b.code}`}
        >
          {t("games.openThisBooking")}
        </Link>
      )}
      {/* A class place: can't come is the cancel before the cutoff, a notice to the venue after it (components/CantCome.tsx). */}
      {onChanged && b.classId !== null && <CantCome source={{ bookingId: b.id }} who={b.participantName ?? null} onCancel={onCancel} onDone={onChanged} />}
      {/* Several people on it: one can be taken off, the others staying booked. */}
      {onChanged && b.classId === null && (b.participantName || (b.players ?? 1) > 1) && (
        <WithdrawPeople source={{ bookingId: b.id }} onDone={(_booking, message) => onChanged(message)} />
      )}
      <div className={`mt-2 grid gap-2 ${onCancelSeries ? "grid-cols-2" : ""}`}>
        <button
          onClick={onCancel}
          className="w-full rounded-lg border border-red-300 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
        >
          {/* Past the cutoff where the venue lets a court be given back, nothing refunded (lib/cancel-policy.ts). */}
          {terms.late && terms.giveBack ? t("q8a.giveBack") : t("mine.cancelBooking")}
        </button>
        {onCancelSeries && (
          <button
            onClick={onCancelSeries}
            className="w-full rounded-lg border border-red-300 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
          >
            {t("acct.cancelWholeSeries")}
          </button>
        )}
      </div>
      {renew && <SeriesRenew code={b.code} phone={b.phone} signedIn={true} timeZone={b.venueTimeZone ?? undefined} onRenewed={onRenewed} />}
    </div>
  );
}
