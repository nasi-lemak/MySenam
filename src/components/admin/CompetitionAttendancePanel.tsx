"use client";
import type { CompetitionAttendanceReport } from "@/lib/competition-report-math";
import { recordedResultFraction } from "@/lib/competition-report-math";
import { sportLabel } from "@/lib/i18n";
import { intlTag, shortDate } from "@/lib/region";
import { useStaffT } from "./StaffLanguage";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

export function CompetitionAttendancePanel({ data, venueId }: {data:CompetitionAttendanceReport;venueId:number}) {
  const t=useStaffT();
  const n=(v:number)=>v.toLocaleString(intlTag(t.locale));
  const percent=(v:number)=>v.toLocaleString(intlTag(t.locale),{style:"percent",maximumFractionDigits:1});
  if (!data.competitions.length && !data.bookings.length && !data.registers.length) return null;
  return <section className="space-y-4" data-testid="competition-attendance">
    {data.competitions.length>0 && <div className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-semibold">{t("rpt.event.title")}</h3>
      <p className="mt-1 text-xs text-slate-500">{t("rpt.event.note")}</p>
      <div className="mt-3 divide-y divide-slate-100">{data.competitions.map(r=>{
        const rate=recordedResultFraction(r);
        return <article key={r.kind+":"+r.sport} className="space-y-2 py-3 first:pt-0">
          <h4 className="text-sm font-medium">{sportLabel(t.customer,r.sport)} · {t(r.kind==="tournament"?"rpt.event.tournament":r.kind==="box"?"rpt.event.box":"rpt.event.team")}</h4>
          <p className="text-xs tabular-nums">{t("rpt.event.events",{n:n(r.events),cancelled:n(r.cancelled)})} · {t("rpt.event.entries",{n:n(r.entries),waiting:n(r.waiting),withdrawn:n(r.withdrawn)})}</p>
          <p className="text-xs tabular-nums">{t("rpt.event.results",{n:n(r.results),administrative:n(r.administrative),total:n(r.fixtures)})}</p>
          {rate!==null && <div className="flex items-center gap-3">
            <div className="flex h-2 flex-1 bg-slate-100" aria-hidden="true"><div className="bg-brand-600" style={{width:r.results/r.fixtures*100+"%"}}/><div className="bg-slate-400" style={{width:r.administrative/r.fixtures*100+"%"}}/></div>
            <span className="text-xs tabular-nums">{percent(rate)} {t("rpt.event.resolved")}</span>
          </div>}
          <p className="text-xs text-slate-600">{t("rpt.event.pending",{pending:n(r.pending),disputed:n(r.disputed)})}</p>
          <a className="text-xs font-medium text-brand-700 underline" href={`/admin?tab=${r.kind==="tournament"?"tournaments":"leagues"}&venue=${venueId}`}>{t("rpt.event.review")}</a>
        </article>;
      })}</div>
    </div>}
    {data.bookings.length>0 && <div className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-semibold">{t("rpt.event.checkins")}</h3>
      <p className="mt-1 text-xs text-slate-500">{t("rpt.event.checkNote",{date:data.attendanceThrough?shortDate(data.attendanceThrough,t.locale,true):"—"})}</p>
      <ScrollRegion label={t("rpt.event.checkins")} className="mt-2"><table className="w-full min-w-[420px] text-sm tabular-nums">
        <thead><tr className="border-b border-slate-200 text-xs text-slate-500">{(["sport","total","checked","noShow","unknown"] as const).map(k=><th key={k} scope="col" className={k==="sport"?"py-2 text-left":"px-1 py-2 text-right"}>{t(`rpt.event.${k}`)}</th>)}</tr></thead>
        <tbody>{data.bookings.map(r=><tr key={r.sport} className="border-b border-slate-100"><th scope="row" className="py-2 text-left font-medium">{sportLabel(t.customer,r.sport)}</th>{[r.bookings,r.checkedIn,r.noShow,r.unrecorded].map((v,i)=><td key={i} className="px-1 py-2 text-right">{n(v)}</td>)}</tr>)}</tbody>
      </table></ScrollRegion>
    </div>}
    {data.registers.length>0 && <div className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-semibold">{t("rpt.event.registers")}</h3>
      <p className="mt-1 text-xs text-slate-500">{t("rpt.event.registerNote",{date:data.attendanceThrough?shortDate(data.attendanceThrough,t.locale,true):"—"})}</p>
      <div className="mt-3 divide-y divide-slate-100">{data.registers.map(r=><article key={r.kind+":"+r.sport} className="space-y-1 py-3 first:pt-0">
        <h4 className="text-sm font-medium">{sportLabel(t.customer,r.sport)} · {t(r.kind==="class"?"rpt.event.classes":"rpt.event.lessons")}</h4>
        <p className="text-xs tabular-nums">{t("rpt.event.coverage",{marked:n(r.markedSessions),total:n(r.sessions)})}</p>
        <p className="text-xs tabular-nums">{t("rpt.event.marks",{present:n(r.present),late:n(r.late),absent:n(r.absent),excused:n(r.excused)})}</p>
        <p className="text-xs text-slate-600">{t("rpt.event.customerExcused",{n:n(r.customerExcused)})}</p>
      </article>)}</div>
    </div>}
  </section>;
}
