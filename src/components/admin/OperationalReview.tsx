"use client";
import type { OperationalOpportunities } from "@/lib/operational-opportunities";
import { intlTag, money, shortDate } from "@/lib/region";
import { useStaffT } from "./StaffLanguage";
import { useStaffMay } from "./StaffMay";

export function OperationalReview({ review: r, venueId }: { review: OperationalOpportunities; venueId: number }) {
  const t = useStaffT();
  const may = useStaffMay();
  const number = (n: number) => n.toLocaleString(intlTag(t.locale), { maximumFractionDigits: 2 });
  const pct = (n: number) => n.toLocaleString(intlTag(t.locale), { style: "percent", maximumFractionDigits: 1 });
  const credit = `/admin?tab=credit&venue=${venueId}`;
  const link = "mt-1 inline-block text-xs font-medium text-brand-700 underline";
  const upcoming = r.upcoming ?? null;
  // Dates written out in the staff member's language, as everywhere on the dashboard, never as 2026-12-14.
  const day = (date: string) => shortDate(date, t.locale, true);
  if (!r.collections && !r.membershipsExpiring && !r.passes.passes && !r.resource && !upcoming) return null;
  return <section className="mt-3 divide-y divide-slate-100 border-b border-slate-200 pb-2" data-testid="operational-review">
    <h4 className="pb-2 text-xs font-semibold text-slate-600">{t("rpt.ops.title")}</h4>
    {upcoming && <article className="py-2" data-testid="upcoming-floor">
      <p className="text-sm font-medium tabular-nums">{t("rpt.ops.upcoming", { free: number(Math.max(0, upcoming.sellableHours - upcoming.soldHours)), sellable: number(upcoming.sellableHours), from: day(upcoming.from), to: day(upcoming.to) })}</p>
      {upcoming.emptiest.freeHours > 0 && <p className="mt-1 text-xs tabular-nums text-slate-600">{t("rpt.ops.upcomingEmptiest", { date: day(upcoming.emptiest.date), n: number(upcoming.emptiest.freeHours) })}</p>}
      <div className="flex flex-wrap gap-x-3">
        {upcoming.emptiest.freeHours > 0 && <a className={link} href={`/admin?tab=schedule&venue=${venueId}&date=${upcoming.emptiest.date}`}>{t("rpt.ops.upcomingSchedule", { date: day(upcoming.emptiest.date) })}</a>}
        <a className={link} href={`/admin?tab=occupancy&venue=${venueId}`}>{t("rpt.ops.upcomingOccupancy")}</a>
      </div>
    </article>}
    {r.collections && <article className="py-2">
      <p className="text-sm font-medium">{t("rpt.ops.collections", { amount: money(number(r.collections.amount)), n: r.collections.bookings })}</p>
      <p className="mt-1 text-xs text-slate-600">{t("rpt.ops.collectionNote")}</p>
      <a className={link} href={`/admin?tab=bookings&venue=${venueId}&date=${r.collections.reviewDate}&unpaid=1`}>{t("rpt.ops.collectionLink", { date: day(r.collections.reviewDate) })}</a>
    </article>}
    {r.membershipsExpiring > 0 && <article className="py-2">
      <p className="text-sm font-medium">{t("rpt.ops.memberships", { n:r.membershipsExpiring })}</p>
      <p className="mt-1 text-xs text-slate-600">{t("rpt.ops.expiry", { from: day(r.asOf), to: day(r.expiryThrough) })} {t("rpt.ops.renewNote")}</p>
      <a className={link} href={credit + "&review=memberships#venue-memberships"}>{t("rpt.ops.membershipLink")}</a>
    </article>}
    {r.passes.passes > 0 && <article className="py-2">
      <p className="text-sm font-medium">{t("rpt.ops.passes", { n:r.passes.passes })}</p>
      <p className="mt-1 text-xs text-slate-600">{t("rpt.ops.expiry", { from: day(r.asOf), to: day(r.expiryThrough) })}</p>
      {r.passes.minutes > 0 && <p className="text-xs tabular-nums">{t("rpt.ops.minutes", { n:number(r.passes.minutes) })}</p>}
      {r.passes.entries > 0 && <p className="text-xs tabular-nums">{t("rpt.ops.entries", { n:number(r.passes.entries) })}</p>}
      <p className="mt-1 text-xs text-slate-600">{t("rpt.ops.passNote")}</p>
      <a className={link} href={credit + "&review=passes#venue-passes"}>{t("rpt.ops.passLink")}</a>
    </article>}
    {r.resource && <article className="py-2">
      <p className="text-sm font-medium">{t("rpt.ops.resource", { name:r.resource.name })}</p>
      <p className="mt-1 text-xs tabular-nums">{t("rpt.ops.peerEvidence", { rate:pct(r.resource.fraction), peers:pct(r.resource.peerFraction), n:r.resource.peerCount })}</p>
      <p className="mt-1 text-xs text-slate-600">{t("rpt.ops.resourceNote")}</p>
      {may("courtChange") && <a className={link} href={`/admin?tab=courts&venue=${venueId}`}>{t("rpt.opp.pricing")}</a>}
    </article>}
  </section>;
}
