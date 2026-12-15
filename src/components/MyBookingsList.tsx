"use client";

import { ActivityGlyph } from "@/components/Glyph";
import { isHeld } from "@/components/BookingPayment";
import type { T } from "@/lib/i18n";
import { shortDate } from "@/lib/region";
import { formatHour } from "@/lib/time";
import { stillToCome } from "@/lib/booking-order";
import type { UserBookingRow } from "@/lib/store";
import { bookingPaidWords, bookingWhat, bookingWho } from "@/lib/booking-words";
import { StatusPill } from "@/components/StatusPill";
import "@/lib/phrases/booking";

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
export function MyBookingsList({ t, bookings, onOpen }: { t: T; bookings: UserBookingRow[]; onOpen: (b: UserBookingRow) => void }) {
  const upcoming = bookings
    .filter(stillToCome)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startHour - b.startHour);
  const earlier = bookings
    .filter((b) => !upcoming.includes(b))
    .sort((a, b) => b.date.localeCompare(a.date) || b.startHour - a.startHour)
    .slice(0, 20);
  return (
    <div className="space-y-4" data-testid="my-bookings">
      <section className="space-y-2">
        <h2 className="text-lg font-bold">{t("acct.upcoming")}</h2>
        {upcoming.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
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
        <details className="rounded-xl border border-slate-200 bg-white px-4 py-2">
          <summary className="min-h-9 cursor-pointer py-1.5 font-semibold text-slate-800">{t("acct.pastTitle")}</summary>
          <ul className="mt-2 space-y-2 pb-2">
            {earlier.map((b) => (
              <li key={b.id}>
                <Row t={t} b={b} onOpen={onOpen} />
              </li>
            ))}
          </ul>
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
      className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-brand-400"
      data-testid={`my-booking-${b.code}`}
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="font-semibold text-slate-900">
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
      <span aria-hidden className="shrink-0 text-slate-500">
        ›
      </span>
    </button>
  );
}
