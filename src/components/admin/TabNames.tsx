"use client";

import { createContext, useCallback, useContext, type ReactNode } from "react";
import type { DashboardTab } from "@/lib/guide/shell";
import { TAB_PHRASES } from "./guide/setup/tabs";
import { useStaffT } from "./StaffLanguage";

/**
 * What each tab is called in the tab bar the signed-in member of staff sees (B92). The venue's own tab is *Venues &
 * staff* to the platform owner, *Branches & staff* to a business's manager (the owner of a venue signed up on the
 * marketplace among them) and *Venue details* to a branch's staff: the set-up checklist and the guide name it, and
 * send people to it, by the name on their own tab bar.
 *
 * Given once, by the dashboard page. A screen shown on its own (a component test) with no names given uses the tab
 * phrases (`TAB_PHRASES`), as before.
 */
const NamesContext = createContext<Partial<Record<DashboardTab, string>> | null>(null);

export function TabNamesProvider({ names, children }: { names: Partial<Record<DashboardTab, string>>; children: ReactNode }) {
  return <NamesContext.Provider value={names}>{children}</NamesContext.Provider>;
}

/** `tabName("venues")`: the tab's name as this account's tab bar shows it. */
export function useTabName(): (tab: DashboardTab) => string {
  const names = useContext(NamesContext);
  const t = useStaffT();
  return useCallback((tab: DashboardTab) => names?.[tab] ?? t(TAB_PHRASES[tab]), [names, t]);
}

/**
 * A phrase-saying function that names the dashboard's tabs as this account's tab bar does: a tab's phrase key
 * (`sh.tab.venueDetails`, ...) answers the tab bar's name, and every other phrase is said as `say` says it. For text
 * built on the server from phrase keys, such as the playbook's and the contextual help's links (B92).
 */
export function useTabWords<K extends string, V>(say: (key: K, vars?: V) => string): (key: K, vars?: V) => string {
  const names = useContext(NamesContext);
  return useCallback(
    (key: K, vars?: V) => {
      if (names) for (const [tab, phrase] of Object.entries(TAB_PHRASES) as [DashboardTab, string][]) if (phrase === key && names[tab]) return names[tab]!;
      return say(key, vars);
    },
    [names, say]
  );
}

