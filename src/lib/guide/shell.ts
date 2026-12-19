/**
 * Where the guide sits in the dashboard, and whose version of it is whose.
 * Browser-safe: no database, only data (docs/features/venue-guide.md#interfaces).
 */

/**
 * The dashboard's tabs, in the order it shows them. `src/app/admin/page.tsx`
 * keeps the same list for the address (`?tab=`); `tests/guide-shell.test.ts`
 * holds the two together, so a capability's `configure.tab` can never name a
 * screen that is not there.
 */
export const DASHBOARD_TABS = [
  "bookings",
  "schedule",
  "occupancy",
  "reports",
  "courts",
  "classes",
  "tournaments",
  "leagues",
  "credit",
  "venues",
  "guide",
] as const;
export type DashboardTab = (typeof DASHBOARD_TABS)[number];

/**
 * The dashboard's five areas, in the order its navigation shows them, each with its tabs (the product redesign audit
 * of 10 December 2026, section 4): the navigation is two levels, an area and then its tabs, and every tab keeps its
 * `?tab=` address. *Today* is where both roles land. `desk` says whether the front desk is shown the area: the desk
 * runs the day, sells and runs programmes; money is a manager's. *Setup* is shown to the desk whole: Courts & rates
 * and Venue details hold its own work as well as a manager's settings (door codes, inductions, the sign-offs it is
 * delegated, guardians and participants, residents' guests, messages), which it has nowhere else; what there is a
 * manager's it reads, as before. `deskTabs` would show the desk only some of an area's tabs.
 * `tests/dashboard-areas.test.ts` holds every tab to exactly one area.
 */
export const DASHBOARD_AREAS: readonly { id: DashboardArea; tabs: readonly DashboardTab[]; desk: boolean; deskTabs?: readonly DashboardTab[] }[] = [
  { id: "today", tabs: ["bookings", "schedule", "occupancy"], desk: true },
  { id: "customers", tabs: ["credit"], desk: true },
  { id: "programmes", tabs: ["classes", "tournaments", "leagues"], desk: true },
  { id: "money", tabs: ["reports"], desk: false },
  { id: "setup", tabs: ["courts", "venues", "guide"], desk: true },
];
export type DashboardArea = "today" | "customers" | "programmes" | "money" | "setup";

/** The area a tab is in. */
export function areaOf(tab: DashboardTab): DashboardArea {
  return DASHBOARD_AREAS.find((a) => a.tabs.includes(tab))?.id ?? "today";
}

/** The tabs of an area this role is shown, in order: the desk sees an area's `deskTabs` where it has them. */
export function areaTabs(area: DashboardArea, role: "manager" | "desk"): readonly DashboardTab[] {
  const a = DASHBOARD_AREAS.find((x) => x.id === area);
  if (!a) return [];
  return role === "desk" && a.deskTabs ? a.deskTabs : a.tabs;
}

/** The guide's views, in the address as `?tab=guide&view=setup`. */
export const GUIDE_VIEWS = ["setup", "playbook", "discover"] as const;
export type GuideView = (typeof GUIDE_VIEWS)[number];

/** Where an existing screen is: a tab, and on some a part of it. */
export interface ConfigureTarget {
  tab: DashboardTab;
  /** A part of the tab, where one is addressable; the tab alone otherwise. */
  view?: string;
  /**
   * The element id of the form on that tab, where it has one: the guide's *Open* lands on it, scrolled to with its first
   * field focused, as the set-up checklist's steps do (components/admin/reveal.ts). `{venue}` is the venue's id.
   */
  anchor?: string;
}

/** A configure target's anchor for one venue: its `{venue}` filled in; null where it has none. */
export function anchorFor(target: ConfigureTarget | null | undefined, venueId: number): string | null {
  return target?.anchor ? target.anchor.replace("{venue}", String(venueId)) : null;
}

/**
 * Whose guide it is. A role is what a person may do, not who they are:
 * `manager` (an owner, a business manager or a branch manager), `desk` (front
 * desk) and `coach` (a coach working from their own link; no dashboard
 * account, so only ever *previewed* by staff, never the session's own).
 * To add a role: add it here, in `GUIDE_ROLE_RANK`, and give the playbook
 * modules that are for it (docs/features/venue-guide.md#adding-a-role).
 */
export const GUIDE_ROLES = ["manager", "desk", "coach"] as const;
export type GuideRole = (typeof GUIDE_ROLES)[number];

/** Higher sees more: a role may be previewed by itself and by any role above it, never below. */
export const GUIDE_ROLE_RANK: Record<GuideRole, number> = { coach: 1, desk: 2, manager: 3 };

export const isGuideRole = (v: unknown): v is GuideRole => typeof v === "string" && (GUIDE_ROLES as readonly string[]).includes(v);

/**
 * May somebody whose own role is `own` ask for the guide written for `asked`?
 * Only for a role at or below their own (a manager preparing training for
 * the desk); never above. The server decides the role a guide is *for*
 * from the session and uses this for the preview, never trusting a parameter
 * alone.
 */
export function mayViewAs(own: GuideRole, asked: GuideRole): boolean {
  return GUIDE_ROLE_RANK[asked] <= GUIDE_ROLE_RANK[own];
}
