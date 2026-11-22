"use client";

import { money } from "@/lib/region";
import { hireOverdue, type HireRecord } from "@/lib/types";
import { useStaffClock, useStaffT } from "./StaffLanguage";

/**
 * *Kit still out* on the desk's day (lib/store.ts `listOpenHires`): hire kit handed over and not yet back, from any day, the longest
 * overdue first: who has it, what and how many, when it was due back, *Overdue* once that has passed (the booking's end on the venue's
 * clock), and *Take back* to the return form. Nobody is reminded by the app; the desk calls.
 */
export function KitStillOut({ hires, now, onTakeBack }: { hires: HireRecord[]; now: number; onTakeBack: (hire: HireRecord) => void }) {
  const t = useStaffT();
  const clock = useStaffClock();
  if (hires.length === 0) return null;
  return (
    <section aria-labelledby="kit-still-out" className="rounded-xl border border-amber-200 bg-white px-4 py-3" data-testid="kit-still-out">
      <h2 id="kit-still-out" className="text-sm font-semibold">
        {t("hd.out.title")} <span className="font-normal text-slate-500">({hires.length})</span>
      </h2>
      <p className="mt-0.5 text-xs text-slate-600">{t("hd.out.help")}</p>
      <ul className="mt-2 divide-y divide-slate-100 text-sm">
        {hires.map((h) => {
          const late = hireOverdue(h, now);
          const items = (h.items ?? 1) > 1 ? t("hd.out.items", { kit: h.courtName, n: h.items ?? 1 }) : h.courtName;
          return (
            <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="font-medium">{h.name}</span>
              {h.participantName && <span className="text-xs text-slate-500">{t("hd.out.for", { name: h.participantName })}</span>}
              <span>{items}</span>
              <span className="font-mono text-xs text-slate-500">{h.bookingCode}</span>
              {h.dueAt && <span className={late ? "text-red-700" : "text-slate-600"}>{t("hd.out.due", { when: clock.when(h.dueAt, h.venueId) })}</span>}
              {late && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">{t("hd.out.overdue")}</span>}
              {h.deposit > 0 && <span className="text-xs text-slate-500">{t("hd.out.held", { amount: money(h.deposit) })}</span>}
              <button
                type="button"
                onClick={() => onTakeBack(h)}
                aria-label={t("hd.out.takeBackLabel", { kit: h.courtName, code: h.bookingCode })}
                className="ml-auto rounded-lg bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-700"
              >
                {t("hd.out.takeBack")}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
