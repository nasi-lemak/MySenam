"use client";

import { PLAYER_SECTION_TITLE, PLAYER_PANEL, PLAYER_RECORD, PLAYER_CLICKABLE } from "@/components/ui/player-surface";
import { ActivityGlyph } from "@/components/Glyph";
import { isHeld } from "@/components/BookingPayment";
import type { T } from "@/lib/i18n";
import { shortDate } from "@/lib/region";
import { formatHour } from "@/lib/time";
import { stillToCome, upcomingSoonestFirst, pastNewestFirst } from "@/lib/booking-order";
import { useState, type ReactNode } from "react";
import type { UserBookingRow } from "@/lib/store";
import { bookingPaidWords, bookingWhat, bookingWho } from "@/lib/booking-words";
import { StatusPill } from "@/components/StatusPill";
import "@/lib/phrases/booking";

export type BookingHistoryView = { open: boolean; showAll: boolean };
const HISTORY_PREVIEW = 20;

/**
 * A signed-in customer's bookings on My Booking: the ones still to come,
 * soonest first, and earlier or cancelled ones below, folded. Each opens on
 * My Booking itself, with everything it already offers (pay, change the time,
 * cancel, the door code), so nobody signed in types a code they were never
 * asked to keep. The list is the account's (`/api/my/bookings`): its own
 * bookings and those made under its proved address. Each row says who it is
 * for (a child the account books for), what it is (the class, the lesson and
 * its coach, or the court) and how it is paid (lib/booking-words.ts).
 */
export function MyBookingsList({ t, bookings, onOpen, history: controlledHistory, onHistoryChange, aside = null }: {
  t: T;
  bookings: UserBookingRow[];
  onOpen: (b: UserBookingRow) => void;
  history?: BookingHistoryView;
  onHistoryChange?: (next: BookingHistoryView) => void;
  /** Bookings still to come that this device holds and the account does not (S71): shown with these, in place of "none". */
  aside?: ReactNode;
}) {
  const [localHistory, setLocalHistory] = useState<BookingHistoryView>({ open: false, showAll: false });
  const history = controlledHistory ?? localHistory;
  const changeHistory = onHistoryChange ?? setLocalHistory;
  const upcoming = upcomingSoonestFirst(bookings.filter(stillToCome));
  const upcomingIds = new Set(upcoming.map(b => b.id));
  const earlier = pastNewestFirst(bookings.filter(b => !upcomingIds.has(b.id)));
  const visibleEarlier = history.showAll ? earlier : earlier.slice(0, HISTORY_PREVIEW);
  return (
    <div className="space-y-4" data-testid="my-bookings">
      <section className="space-y-2">
        <h2 className={PLAYER_SECTION_TITLE}>{t("acct.upcoming")}</h2>
        {aside}
        {upcoming.length === 0 ? (
          aside ? null : <p className={`${PLAYER_PANEL} p-5 text-sm text-fg-muted`}>
            {t("acct.noneUpcoming")}{" "}
            <a href="/search" className="font-medium text-brand-700 underline">
              {t("acct.bookOne")}
            </a>
          </p>
        ) : (
          <ul className="space-y-2">
            {upcoming.map((b) => (
              <li key={b.id}>
                <Row t={t} b={b} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        )}
      </section>
      {earlier.length > 0 && (
        <details className="border-t border-line pt-2" open={history.open} onToggle={e => {
          if (e.currentTarget.open !== history.open) changeHistory({ ...history, open: e.currentTarget.open });
        }} data-testid="booking-history">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-fg">{t("acct.pastTitle")} <span className="text-sm font-normal text-fg-muted">({earlier.length})</span></summary>
          <ul className="mt-2 space-y-2 pb-2">
            {visibleEarlier.map((b) => (
              <li key={b.id}>
                <Row t={t} b={b} onOpen={onOpen} />
              </li>
            ))}
          </ul>
          {earlier.length > HISTORY_PREVIEW && (
            <button type="button" className="min-h-11 px-2 font-medium text-primary underline" onClick={() => changeHistory({ ...history, showAll: !history.showAll })} data-testid="booking-history-expand">
              {history.showAll ? t("agenda.showFewer") : t("agenda.showAll", { n: earlier.length })}
            </button>
          )}
        </details>
      )}
    </div>
  );
}

function Row({ t, b, onOpen }: { t: T; b: UserBookingRow; onOpen: (b: UserBookingRow) => void }) {
  const held = b.status === "confirmed" && isHeld(b);
  const who = bookingWho(t, b);
  return (
    <button
      type="button"
      onClick={() => onOpen(b)}
      className={`${PLAYER_RECORD} ${PLAYER_CLICKABLE} flex w-full flex-wrap items-center gap-3 text-left`}
      data-testid={`my-booking-${b.code}`}
    >
      <div className="min-w-0 basis-full space-y-0.5 sm:flex-1 sm:basis-auto">
        <div className="font-semibold text-fg">
          {shortDate(b.date, t.locale, true)} · {formatHour(b.startHour, t.locale)}–{formatHour(b.endHour, t.locale)}
        </div>
        {who && <div className="text-sm font-semibold text-fg">{who}</div>}
        <div className="text-sm text-fg-muted">
          <ActivityGlyph sport={b.sport} /> {bookingWhat(t, b)} · {b.venueName}
        </div>
        <div className="text-sm text-fg-muted">
          {b.status === "confirmed" ? bookingPaidWords(t, b) : null}
          {b.status === "confirmed" && b.openGameId ? ` · ${t("bw.game")}` : null}
          {b.status === "confirmed" ? " · " : null}
          <span className="font-mono">{b.code}</span>
        </div>
      </div>
      <span className="shrink-0">
        {b.status === "confirmed" ? (
          <StatusPill tone={held ? "warning" : "success"}>{held ? t("hold.pill") : t("mine.confirmed")}</StatusPill>
        ) : (
          <StatusPill tone="neutral">{t("mine.cancelled")}</StatusPill>
        )}
      </span>
      <span aria-hidden className="ml-auto shrink-0 text-fg-subtle sm:ml-0">
        ›
      </span>
    </button>
  );
}
