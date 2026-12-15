"use client";

import { useState } from "react";
import type { OutstandingBooking } from "@/lib/reports";
import { owedAnswer } from "@/lib/report-answers";
import { intlTag, minuteClock, money, shortDate } from "@/lib/region";
import { useStaffT } from "./StaffLanguage";
import { sayAnswer } from "./ReportAnswer";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

/** At most this many rows on screen; the rest are a link away, in the bookings list for their day. */
export const OWED_ROWS = 50;

const amount = (n: number) => {
  const r = Math.round(n * 100) / 100;
  const cents = Number.isInteger(r) ? 0 : 2;
  return money(r.toLocaleString(intlTag("en"), { minimumFractionDigits: cents, maximumFractionDigits: cents }));
};

/**
 * The standing bookings in the period not paid in full (lib/reports.ts `outstandingBookings`), what each still owes,
 * and a link to its day's unpaid bookings, where staff take the payment. It opens with what it asks for
 * (`owedAnswer`). A booking with nothing left to pay (a free booking, or one its friends' shares covered) is hidden
 * until asked for: it needs no follow-up, but it is not out of sight.
 */
export function OutstandingPayments({ bookings, venueId, today }: { bookings: OutstandingBooking[]; venueId: number; today: string }) {
  const t = useStaffT();
  const [withZero, setWithZero] = useState(false);
  const zero = bookings.filter((b) => b.owing <= 0.004).length;
  const shown = bookings.filter((b) => withZero || b.owing > 0.004);
  const rows = shown.slice(0, OWED_ROWS);
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4" data-testid="outstanding-payments">
      <h3 className="text-sm font-semibold">{t("rpt.owed.title")}</h3>
      <p className="mt-1 text-sm text-slate-700" data-testid="outstanding-answer">{sayAnswer(t, owedAnswer(bookings, today))}</p>
      {rows.length > 0 && (
        <ScrollRegion label={t("rpt.owed.title")} className="mt-3">
          <table className="w-full text-left text-sm tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th scope="col" className="py-1 pr-2 font-medium">{t("rpt.owed.col.when")}</th>
                <th scope="col" className="py-1 pr-2 font-medium">{t("rpt.owed.col.booking")}</th>
                <th scope="col" className="py-1 pr-2 text-right font-medium">{t("rpt.owed.col.price")}</th>
                <th scope="col" className="py-1 text-right font-medium">{t("rpt.owed.col.owing")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id} className="border-b border-slate-100 last:border-0" data-testid="outstanding-row">
                  <td className="py-1.5 pr-2 align-top">
                    <a className="text-brand-700 underline underline-offset-2" href={`/admin?tab=bookings&venue=${venueId}&date=${b.date}&unpaid=1`} aria-label={t("rpt.owed.open", { date: shortDate(b.date, t.locale, true) })}>
                      {shortDate(b.date, t.locale, true)}
                    </a>
                    <span className="block text-xs text-slate-500">{minuteClock(b.startMin, t.locale)}{b.startMin >= 1440 ? " +1" : ""}{b.courtName ? ` · ${b.courtName}` : ""}</span>
                  </td>
                  <td className="py-1.5 pr-2 align-top">
                    <span className="font-medium">{b.code}</span>
                    <span className="block text-xs text-slate-500">{b.name}</span>
                  </td>
                  <td className="py-1.5 pr-2 text-right align-top text-slate-600">{amount(b.price)}</td>
                  <td className={`py-1.5 text-right align-top font-semibold ${b.owing > 0.004 ? "text-amber-700" : "text-slate-500"}`}>{amount(b.owing)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {shown.length > rows.length && <p className="mt-2 text-xs text-slate-500">{t.plural("rpt.owed.more", shown.length - rows.length)}</p>}
      {zero > 0 && (
        <button type="button" aria-pressed={withZero} onClick={() => setWithZero(!withZero)} className="mt-3 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-brand-700 hover:border-brand-500">
          {withZero ? t("rpt.owed.hideZero") : t.plural("rpt.owed.showZero", zero)}
        </button>
      )}
    </section>
  );
}
