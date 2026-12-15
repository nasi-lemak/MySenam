"use client";

import type { SourceLine, TagLine } from "@/lib/reports";
import { money, intlTag } from "@/lib/region";
import { useStaffT } from "./StaffLanguage";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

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
  // Each channel's share of the period's bookings, beside its count: what a bar chart of the same numbers would say.
  const share = (n: number) => (totalBookings > 0 && bySource.length > 1 ? ` (${(n / totalBookings).toLocaleString(intlTag(t.locale), { style: "percent", maximumFractionDigits: 0 })})` : "");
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
  const figures = (l: { bookings: number; expected: number; collected: number }, withShare = false) => (
    <>
      <td className="px-3 py-2 tabular-nums">{l.bookings}{withShare && <span className="text-slate-500">{share(l.bookings)}</span>}</td>
      <td className="px-3 py-2 tabular-nums">{ringgit(l.expected)}</td>
      <td className="px-3 py-2 font-medium tabular-nums text-brand-700">{ringgit(l.collected)}</td>
    </>
  );
  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="booking-sources">
      <h3 className="font-semibold">{all ? t("bsrc.allTitle") : t("bsrc.title")}</h3>
      <ScrollRegion label={all ? t("bsrc.allTitle") : t("bsrc.title")}>
        <table className="w-full text-sm" aria-label={all ? t("bsrc.allTitle") : t("bsrc.title")}>
          {head(["bsrc.col.channel", "rpt.col.bookings", "rpt.col.booked", "rpt.col.collected"])}
          <tbody>
            {bySource.map((l) => (
              <tr key={l.channel} className="border-b border-slate-100 last:border-0" data-testid={`source-${l.channel}`}>
                <td className="px-3 py-2">{t(`bsrc.ch.${l.channel}`)}</td>
                {figures(l, true)}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      <h4 className="pt-2 text-sm font-semibold">{t("bsrc.tagTitle")}</h4>
      {byTag.length === 0 ? (
        <p className="text-sm text-slate-500">{t("bsrc.tagNone")}</p>
      ) : (
        <ScrollRegion label={t("bsrc.tagTitle")}>
          <table className="w-full text-sm" aria-label={t("bsrc.tagTitle")}>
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
        </ScrollRegion>
      )}
      <p className="text-xs text-slate-500">{t("bsrc.note")}</p>
    </section>
  );
}
