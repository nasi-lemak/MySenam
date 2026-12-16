"use client";

import { useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import type { RescheduleObservations as Observations } from "@/lib/reschedule-observations";
import { useStaffT } from "./StaffLanguage";

export function RescheduleObservations({ venueId }: { venueId: number }) {
  const t = useStaffT();
  const [report, setReport] = useState<Observations | null>(null);
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!expanded) return;
    let live = true;
    void fetch("/api/admin/reschedule-observations?venueId=" + venueId, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("report");
        const data = await readJson(res);
        if (live) { setReport(data.observations as Observations); setError(false); }
      }).catch(() => { if (live) setError(true); });
    return () => { live = false; };
  }, [venueId, expanded]);

  return (
    <section className="mt-4 border-t border-slate-200 pt-3">
      <button type="button" className="font-semibold text-sm text-brand-700 underline" aria-expanded={expanded}
        onClick={() => { setReport(null); setError(false); setExpanded(!expanded); }}>
        {t("cxl.rescheduleObservations")}
      </button>
      {expanded && (
        <div className="mt-2 text-xs text-slate-600" aria-live="polite">
          <p>{t("cxl.rescheduleObservationNote")}</p>
          {error ? <p className="mt-2 text-red-700">{t("cxl.rescheduleObservationError")}</p> : report ? (
            <dl className="mt-2 grid grid-cols-2 gap-2">
              {([
                ["cxl.rescheduleObservationChanges", report.changes],
                ["cxl.rescheduleObservationBookings", report.bookings],
                ["cxl.rescheduleObservationShort", report.shortNotice],
                ["cxl.rescheduleObservationDates", report.dateChanges],
                ["cxl.rescheduleObservationRepeated", report.repeatedNumbers],
              ] as const).map(([key, count]) => (
                <div key={key} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <dt>{t(key)}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums text-slate-800">{count}</dd>
                </div>
              ))}
            </dl>
          ) : <p className="mt-2">{t("cxl.rescheduleObservationLoading")}</p>}
        </div>
      )}
    </section>
  );
}
