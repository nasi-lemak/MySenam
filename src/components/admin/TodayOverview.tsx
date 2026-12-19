"use client";

import { Fragment, type ReactNode } from "react";
import type { AdminBookingRow } from "@/lib/store";
import type { HireRecord } from "@/lib/types";
import { hireOverdue } from "@/lib/types";
import { formatMinute } from "@/lib/interval";
import { money } from "@/lib/region";
import { Button } from "@/components/ui/Button";
import { useStaffT } from "./StaffLanguage";
import { StaffDateWords } from "./StaffDateWords";
import { goToSignal, openOnTab, useTodaySignals } from "./today-signals";

/** How soon an unpaid booking is "now": starting within two hours, or already started and not over. */
const SOON_MS = 2 * 60 * 60 * 1000;
/** A booking started this long ago with nobody checked in is a no-show to mark (or a late check-in). */
const LATE_MS = 15 * 60 * 1000;
/** Lines shown under each heading before "and n more". */
const SHOWN = 5;

/** What needs doing now, from the day list's own answer: no request of its own. */
export function todayActions(bookings: AdminBookingRow[], kitOut: HireRecord[], now: number) {
  const at = (iso: string | undefined) => (iso ? Date.parse(iso) : NaN);
  const live = bookings.filter((b) => b.status === "confirmed");
  const unpaidSoon = live.filter((b) => {
    const start = at(b.startsAt);
    const end = at(b.endsAt);
    return b.paymentStatus !== "paid" && b.totalPrice > 0 && start - now <= SOON_MS && end > now;
  });
  // A class's places are marked on its register, not here.
  const noShows = live.filter((b) => b.classId == null && !b.checkedInAt && !b.noShow && at(b.startsAt) + LATE_MS <= now);
  const kitLate = kitOut.filter((h) => hireOverdue(h, now));
  return { unpaidSoon, noShows, kitLate };
}

/**
 * *Today* (OPS-1, OPS-2): the top of the day's work, where both roles land. What needs a decision (applications,
 * flagged bookings, class moves asked for, money owed back: what the panels below already read, told here through
 * `today-signals.ts`), what needs doing now (unpaid bookings starting within two hours, bookings started with nobody
 * checked in, hire kit overdue, from the day list's own answer), and the day in numbers. Each line goes to its rows,
 * here or on the tab where that queue is worked (EO12); a queue with nothing waiting has no line, and a queue only a
 * manager works is not told to front desk (the panels ask `useStaffMay`). With nothing waiting it says so. The day's
 * cash-up, on Customers & sales, is a button away (ES11). Shown on today's list only.
 */
export function TodayOverview({
  date,
  bookings,
  kitOut,
  owedCount,
  now,
  revenue,
  collected,
  outstanding,
  onOpen,
  onShowAll,
  onWalkIn,
}: {
  date: string;
  bookings: AdminBookingRow[];
  kitOut: HireRecord[];
  /** Counter payments owed back on bookings the venue cancelled, listed under the day's panels (`owed-refunds`). */
  owedCount: number;
  now: number;
  revenue: number;
  collected: number;
  outstanding: number;
  /** Pick a booking out in the day list and scroll to it. */
  onOpen: (code: string) => void;
  /** "and n more": the day list narrowed to what that line counts (unpaid, not checked in), or the kit still out, brought into view. */
  onShowAll?: (what: "unpaid" | "noshow" | "kit") => void;
  /** Open the staff booking sheet for a walk-in (components/admin/WalkInSheet.tsx), where the staff member works at a venue. */
  onWalkIn?: () => void;
}) {
  const t = useStaffT();
  const signals = useTodaySignals();
  const { unpaidSoon, noShows, kitLate } = todayActions(bookings, kitOut, now);
  const decisions = [
    ...signals,
    ...(owedCount > 0 ? [{ key: "owed", label: t.plural("td.owed", owedCount), count: owedCount, target: "owed-refunds" }] : []),
  ];
  const line = (b: AdminBookingRow) => t("td.line", { code: b.code, court: b.courtName, time: formatMinute(b.startMin, t.locale) });
  // What is due, as the day list's chip says it: the price less what was paid towards it already (a deposit, players' shares).
  const due = (b: AdminBookingRow) => money(b.totalPrice - (b.sharesPaid ?? 0));
  const lines: { key: "unpaid" | "noshow" | "kit"; title: string; items: { code: string; text: string }[] }[] = [
    { key: "unpaid", title: t.plural("td.unpaidSoon", unpaidSoon.length), items: unpaidSoon.map((b) => ({ code: b.code, text: `${line(b)} · ${due(b)}` })) },
    { key: "noshow", title: t.plural("td.noShows", noShows.length), items: noShows.map((b) => ({ code: b.code, text: line(b) })) },
    { key: "kit", title: t.plural("td.kitOverdue", kitLate.length), items: kitLate.map((h) => ({ code: h.bookingCode, text: `${h.bookingCode} · ${h.courtName} · ${h.name}` })) },
  ];
  const actions = lines.filter((a) => a.items.length > 0);
  const nothing = decisions.length === 0 && actions.length === 0;

  return (
    <section aria-labelledby="today-heading" data-testid="today-overview" className={BOX}>
      <div className={HEAD}>
        <h2 id="today-heading" className={HEADING}>
          {t("sh.area.today")}
          <StaffDateWords value={date} />
        </h2>
        <div className={ACTIONS}>
          {/* Closing the day's till: the cash-up on Customers & sales, opened at its panel (CashUpPanel), for either role. */}
          <Button variant="secondary" size="sm" onClick={() => openOnTab("credit", "cash-up")} data-testid="today-cash-up">
            {t("td.cashUp")}
          </Button>
          {onWalkIn && (
            <Button variant="primary" size="sm" onClick={onWalkIn} data-testid="today-walk-in">
              {t("wi.open")}
            </Button>
          )}
        </div>
      </div>
      <div className={GRID}>
        {nothing ? (
          <p className="text-sm text-slate-600 md:col-span-2" data-testid="today-nothing">
            {t("td.nothing")}
          </p>
        ) : (
          <>
            <Part title={t("td.decide")} testId="today-decide">
              {decisions.length === 0 ? (
                <p className="text-sm text-slate-500">—</p>
              ) : (
                <ul className="space-y-1">
                  {decisions.map((d) => (
                    <li key={d.key}>
                      <Button variant="link" size="sm" className="text-left" onClick={() => goToSignal(d)}>
                        {d.label}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </Part>
            <Part title={t("td.now")} testId="today-now">
              {actions.length === 0 ? (
                <p className="text-sm text-slate-500">—</p>
              ) : (
                <div className="space-y-2">
                  {actions.map((a) => (
                    <div key={a.key}>
                      <p className="text-sm font-medium text-slate-800">{a.title}</p>
                      <ul className="mt-0.5">
                        {a.items.slice(0, SHOWN).map((item) => (
                          <li key={`${a.key}-${item.code}`}>
                            <Button variant="link" size="sm" className="text-left font-normal" onClick={() => onOpen(item.code)}>
                              {item.text}
                            </Button>
                          </li>
                        ))}
                      </ul>
                      {a.items.length > SHOWN &&
                        (onShowAll ? (
                          <Button variant="link" size="sm" className="text-left text-xs" onClick={() => onShowAll(a.key)} data-testid={`today-more-${a.key}`}>
                            {t(a.key === "kit" ? "td.moreKit" : "td.moreList", { n: a.items.length - SHOWN })}
                          </Button>
                        ) : (
                          <p className="text-xs text-slate-500">{t("td.more", { n: a.items.length - SHOWN })}</p>
                        ))}
                    </div>
                  ))}
                </div>
              )}
            </Part>
          </>
        )}
        <Part title={t("td.numbers")} testId="today-numbers">
          <dl className={NUMBERS}>
            <dt className="text-slate-500">{t("bk.count")}</dt>
            <dd className="font-semibold">{bookings.length}</dd>
            <dt className="text-slate-500">{t("bk.expected")}</dt>
            <dd className="font-semibold">{money(revenue)}</dd>
            <dt className="text-slate-500">{t("bk.collected")}</dt>
            <dd className="font-semibold text-emerald-700">{money(collected)}</dd>
            <dt className="text-slate-500">{t("bk.outstanding")}</dt>
            <dd className={`font-semibold ${outstanding > 0 ? "text-amber-700" : ""}`}>{money(outstanding)}</dd>
          </dl>
        </Part>
      </div>
    </section>
  );
}

const BOX = "rounded-xl border border-slate-200 bg-white p-4 shadow-sm";
const HEAD = "flex flex-wrap items-center justify-between gap-2";
const ACTIONS = "flex flex-wrap items-center gap-2";
const HEADING = "flex flex-wrap items-baseline gap-2 text-base font-semibold text-slate-900";
const GRID = "mt-3 grid gap-4 md:grid-cols-3";
const NUMBERS = "grid grid-cols-2 gap-x-3 gap-y-1 text-sm";

/**
 * *Today*'s place while the day is read (B137): the same box, heading, cash-up and walk-in buttons and four lines of figures, with
 * nothing in them, so the list below does not move when the day arrives, on a phone or a tablet as on a desktop. The
 * dashboard shows it while the day list's script arrives, and the day list while the day is read. A day with things to
 * decide or do is taller, by those lines.
 */
export function TodayPlaceholder({ walkIn = false }: { walkIn?: boolean }) {
  const t = useStaffT();
  const blank = <span className="inline-block h-4 w-12 rounded bg-slate-100 align-middle" />;
  return (
    <div className={BOX} aria-hidden="true" data-testid="today-placeholder">
      <div className={HEAD}>
        <p className={HEADING}>{t("sh.area.today")}</p>
        <div className={ACTIONS}>
          <span className="inline-flex min-h-8 w-20 rounded-lg bg-slate-100" />
          {walkIn && <span className="inline-flex min-h-8 w-24 rounded-lg bg-slate-100" />}
        </div>
      </div>
      <div className={GRID}>
        <p className="text-sm text-slate-600 md:col-span-2">&nbsp;</p>
        <Part title={t("td.numbers")} testId="today-placeholder-numbers">
          <dl className={NUMBERS}>
            {[0, 1, 2, 3].map((i) => (
              <Fragment key={i}>
                <dt>{blank}</dt>
                <dd>{blank}</dd>
              </Fragment>
            ))}
          </dl>
        </Part>
      </div>
    </div>
  );
}

function Part({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <div data-testid={testId}>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      <div className="mt-1">{children}</div>
    </div>
  );
}
