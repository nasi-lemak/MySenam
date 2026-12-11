"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { activity, activityPolicy } from "@/lib/activity-registry";
import { courtSports } from "@/lib/court-activities";
import type { Court } from "@/lib/types";
import { useStaffT } from "./StaffLanguage";
import { STAFF_TAP } from "@/components/ui/Button";

/**
 * Settings a venue like this one does not usually need, folded under "More
 * settings (n)" at the foot of Courts & rates and Venue details (audit COM-03,
 * OPS-4): still there, counted, and opened by one click. Which sections fold
 * is decided by what the venue offers (its activities' facts in the activity
 * catalogue, as the guide reads them: ADR 0028) and by what is set up: a
 * section inside that holds something says so (`useInUse`) and the fold opens
 * by itself, so nothing configured is ever out of sight.
 */

const InUse = createContext<((key: string) => void) | null>(null);

/** Said by a section that may be folded: it holds something (a roster, a rule, a key), so the fold it is in opens. */
export function useInUse(key: string, inUse: boolean): void {
  const say = useContext(InUse);
  useEffect(() => {
    if (inUse) say?.(key);
  }, [say, key, inUse]);
}

export function MoreSettings({ count, children }: { count: number; children: ReactNode }) {
  const t = useStaffT();
  const [used, setUsed] = useState<string[]>([]);
  // Null until somebody opens or closes it: then it stays as they left it.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const say = useCallback((key: string) => setUsed((was) => (was.includes(key) ? was : [...was, key])), []);
  if (count === 0) return null;
  const open = chosen ?? used.length > 0;
  return (
    <InUse.Provider value={say}>
      <details
        open={open}
        onToggle={(e) => {
          const now = (e.currentTarget as HTMLDetailsElement).open;
          if (now !== open) setChosen(now);
        }}
        data-testid="more-settings"
        className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm"
      >
        <summary className={`flex min-h-8 ${STAFF_TAP} cursor-pointer items-center font-semibold`}>
          {t("sh.moreSettings", { n: count })}
          {used.length > 0 && <span className="ml-2 text-sm font-normal text-slate-600">· {t.plural("sh.moreInUse", used.length)}</span>}
        </summary>
        <p className="mt-1 text-sm text-slate-600">{t("sh.moreSettingsIntro")}</p>
        <div className="mt-3 space-y-4">{children}</div>
      </details>
    </InUse.Provider>
  );
}

/** What a venue's courts offer that decides which specialised settings are its own: supervision, and sign-offs or inductions. */
export function offeringFacts(courts: Pick<Court, "sport" | "activities">[]): { supervised: boolean; signOff: boolean } {
  const keys = [...new Set(courts.flatMap((c) => courtSports(c)))];
  return {
    supervised: keys.some((k) => activity(k).supervised),
    signOff: keys.some((k) => activityPolicy(k).signOff === true),
  };
}
