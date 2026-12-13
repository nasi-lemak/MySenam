"use client";

import type { SourceLine, TagLine } from "@/lib/reports";
import { money, intlTag } from "@/lib/region";
import { useStaffT } from "./StaffLanguage";

const ringgit = (n: number) => {
  const r = Math.round(n * 100) / 100;
  const cents = Number.isInteger(r) ? 0 : 2;
  return money(r.toLocaleString(intlTag("en"), { minimumFractionDigits: cents, maximumFractionDigits: cents }));
};

/**
 * Bookings by where they came from, and the venue's own link's by campaign tag (lib/reports.ts `bookingSources`;
 * docs/features/reporting.md#where-bookings-came-from): one branch's, or every branch's added. Nothing is shown of
 * who booked; the note says how each channel is set and that nothing tracks anybody.
 */
export function BookingSources({ bySource, byTag, all = false }: { bySource: SourceLine[]; byTag: TagLine[]; all?: boolean }) {
  const t = useStaffT();
  if (bySource.length === 0) return null;
  const totalBookings = bySource.reduce((sum, l) => sum + l.bookings, 0);
  const ordered = [...bySource].sort((a, b) => b.bookings - a.bookings);
  const head = (keys: readonly ("bsrc.col.channel" | "bsrc.col.tag" | "rpt.col.bookings" | "rpt.col.booked" | "rpt.col.collected")[]) => (
    <thead>
      <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
        {keys.map((h) => (
          <th key={h} className="px-3 py-2 font-semibold">
            {t(h)}
          </th>
        ))}
      </tr>
    </thead>
  );
  const figures = (l: { bookings: number; expected: number; collected: number }) => (
    <>
      <td className="px-3 py-2 tabular-nums">{l.bookings}</td>
      <td className="px-3 py-2 tabular-nums">{ringgit(l.expected)}</td>
      <td className="px-3 py-2 font-medium tabular-nums text-brand-700">{ringgit(l.collected)}</td>
    </>
  );
  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="booking-sources">
      <h3 className="font-semibold">{all ? t("bsrc.allTitle") : t("bsrc.title")}</h3>
      {totalBookings > 0 && bySource.length > 1 && (
        <div className="space-y-2 py-2" data-testid="booking-source-share">
          <h4 className="text-sm font-medium">{t("rpt.viz.sourceShare")}</h4>
          {ordered.map((l) => {
            const fraction = l.bookings / totalBookings;
            return <div key={l.channel} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1 text-xs">
              <span>{t(`bsrc.ch.${l.channel}`)}</span>
              <span className="tabular-nums">{l.bookings.toLocaleString(intlTag(t.locale))} · {fraction.toLocaleString(intlTag(t.locale), { style: "percent", maximumFractionDigits: 1 })}</span>
              <div className="col-span-2 h-2 bg-slate-100" aria-hidden="true"><div className={`h-full ${l.channel === "unrecorded" ? "bg-slate-400" : "bg-brand-600"}`} style={{ width: (fraction * 100) + "%" }} /></div>
            </div>;
          })}
          <p className="text-xs text-slate-500">{t("rpt.viz.sourceNote")}</p>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] text-sm" aria-label={all ? t("bsrc.allTitle") : t("bsrc.title")}>
          {head(["bsrc.col.channel", "rpt.col.bookings", "rpt.col.booked", "rpt.col.collected"])}
          <tbody>
            {bySource.map((l) => (
              <tr key={l.channel} className="border-b border-slate-100 last:border-0" data-testid={`source-${l.channel}`}>
                <td className="px-3 py-2">{t(`bsrc.ch.${l.channel}`)}</td>
                {figures(l)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h4 className="pt-2 text-sm font-semibold">{t("bsrc.tagTitle")}</h4>
      {byTag.length === 0 ? (
        <p className="text-sm text-slate-500">{t("bsrc.tagNone")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm" aria-label={t("bsrc.tagTitle")}>
            {head(["bsrc.col.tag", "rpt.col.bookings", "rpt.col.booked", "rpt.col.collected"])}
            <tbody>
              {byTag.map((l) => (
                <tr key={l.tag} className="border-b border-slate-100 last:border-0" data-testid={`tag-${l.tag}`}>
                  <td className="px-3 py-2 font-mono text-xs">{l.tag}</td>
                  {figures(l)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-slate-500">{t("bsrc.note")}</p>
    </section>
  );
}
