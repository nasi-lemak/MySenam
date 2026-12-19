"use client";

import { readJson } from "@/lib/read-response";
import { Fragment, lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import type { Admin } from "@/lib/admin-auth";
import { ChangePassword } from "@/components/ChangePassword";
import { FirstRun } from "@/components/admin/FirstRun";
import { TestAccounts } from "@/components/admin/TestAccounts";
import { GoLiveBanner } from "@/components/admin/GoLiveBanner";
import { SetupChecklist } from "@/components/admin/SetupChecklist";
import { BookingLinkCard } from "@/components/admin/BookingLinkCard";
import { YouAreLive } from "@/components/admin/YouAreLive";
import { ApprovalsReview, RevocationFlags } from "@/components/admin/ApprovalsPanel";
import MembershipFlags from "@/components/admin/MembershipFlags";
import { TodayPlaceholder } from "@/components/admin/TodayOverview";
import type { ManagedVenue } from "@/components/admin/shared";
import { TwoFactorPanel } from "@/components/admin/TwoFactorPanel";
import { AssistantsPanel } from "@/components/admin/AssistantsPanel";
import { ContactMySenam } from "@/components/admin/ContactMySenam";
import { IntegrityCheck } from "@/components/admin/IntegrityCheck";
import { NoShowMarksPanel } from "@/components/admin/NoShowMarksPanel";
import { MessageReportsPanel } from "@/components/admin/MessageReportsPanel";
import { YouthGroupsPanel } from "@/components/admin/YouthGroupsPanel";
import { DASHBOARD_AREAS, areaOf, type DashboardArea } from "@/lib/guide/shell";
import { safePath } from "@/lib/safe-path";
import { FormError, invalidProps } from "@/components/ui/FormError";
import { Button, STAFF_TAP } from "@/components/ui/Button";
import { PasswordInput } from "@/components/ui/PasswordInput";
import type { TwoFactorStatus } from "@/lib/two-factor";
import { StaffZones, useAccountLanguage, useStaffT } from "@/components/admin/StaffLanguage";
import { useTabInAddress } from "@/components/admin/place";
import { guardLeave, LeaveGuard } from "@/components/admin/unsaved";
import { rememberStaffRole } from "@/components/admin/useStaffRole";
import { StaffMayProvider } from "@/components/admin/StaffMay";
import { TabNamesProvider } from "@/components/admin/TabNames";
import { BranchChooser, type HeldBranchChoice } from "@/components/admin/BranchChooser";
import type { StaffActionName } from "@/lib/roles";

/*
 * Each tab's screen, and the platform owner's own panels, loaded when first shown (SYS-P1): the day list is what most
 * people open the dashboard for, and it no longer waits for the script of ten other screens. `tests/dashboard-split.test.ts`
 * holds this page to reaching none of them by a static import.
 */
const BookingsTab = lazy(() => import("@/components/admin/BookingsTab").then((m) => ({ default: m.BookingsTab })));
const ScheduleTab = lazy(() => import("@/components/admin/ScheduleTab").then((m) => ({ default: m.ScheduleTab })));
const CourtFillPanel = lazy(() => import("@/components/admin/CourtFillPanel").then(m => ({ default: m.CourtFillPanel })));
const OccupancyTab = lazy(() => import("@/components/admin/OccupancyTab").then((m) => ({ default: m.OccupancyTab })));
const ReportsTab = lazy(() => import("@/components/admin/ReportsTab").then((m) => ({ default: m.ReportsTab })));
const CourtsTab = lazy(() => import("@/components/admin/CourtsTab").then((m) => ({ default: m.CourtsTab })));
const ClassesTab = lazy(() => import("@/components/admin/ClassesTab").then((m) => ({ default: m.ClassesTab })));
const TournamentsTab = lazy(() => import("@/components/admin/TournamentsTab").then((m) => ({ default: m.TournamentsTab })));
const LeaguesTab = lazy(() => import("@/components/admin/LeaguesTab").then((m) => ({ default: m.LeaguesTab })));
const CreditTab = lazy(() => import("@/components/admin/CreditTab").then((m) => ({ default: m.CreditTab })));
const VenuesTab = lazy(() => import("@/components/admin/VenuesTab").then((m) => ({ default: m.VenuesTab })));
const GuideTab = lazy(() => import("@/components/admin/guide/GuideTab").then((m) => ({ default: m.GuideTab })));
const SystemHealth = lazy(() => import("@/components/admin/SystemHealth").then((m) => ({ default: m.SystemHealth })));
const ErrorsPanel = lazy(() => import("@/components/admin/ErrorsPanel").then((m) => ({ default: m.ErrorsPanel })));
const PlayerReportsPanel = lazy(() => import("@/components/admin/PlayerReportsPanel").then((m) => ({ default: m.PlayerReportsPanel })));
const PlatformOverview = lazy(() => import("@/components/admin/PlatformOverview").then((m) => ({ default: m.PlatformOverview })));
const VenueSalesCounts = lazy(() => import("@/components/admin/VenueSalesCounts").then((m) => ({ default: m.VenueSalesCounts })));
const SupportQueue = lazy(() => import("@/components/admin/SupportQueue").then((m) => ({ default: m.SupportQueue })));

// The guide's own list of screens (lib/guide/shell.ts DASHBOARD_TABS) is held to this one by tests/guide-model.test.ts.
const TABS = ["bookings", "schedule", "occupancy", "reports", "courts", "classes", "tournaments", "leagues", "credit", "venues", "guide"] as const;
type Tab = (typeof TABS)[number];

/** A phrase with elements (a button, a link) where its `{name}` placeholders are. */
function withElements(text: string, parts: Record<string, ReactNode>): ReactNode[] {
  return text.split(/\{(\w+)\}/).map((piece, i) => (i % 2 ? <Fragment key={i}>{parts[piece] ?? `{${piece}}`}</Fragment> : piece));
}

export default function AdminPage() {
  const t = useStaffT();
  const [admin, setAdmin] = useState<Admin | null>(null);
  const [venues, setVenues] = useState<ManagedVenue[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Two-factor: the ticket the password earned, the code that completes it, and this account's state.
  const [ticket, setTicket] = useState<string | null>(null);
  const [code, setCode] = useState("");
  // A recovery code has letters and a dash, which a phone's number pad cannot type: asked for, the field takes the keyboard.
  const [byRecovery, setByRecovery] = useState(false);
  const [twoFactor, setTwoFactor] = useState<TwoFactorStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // What this account may do from here, as lib/roles.ts answers it (components/admin/StaffMay.tsx).
  const [courtFillEnabled, setCourtFillEnabled] = useState(false);
  const [may, setMay] = useState<Partial<Record<StaffActionName, boolean>> | null>(null);
  // A login that works at several branches: each with the role there, whether this session has still to choose, and the chooser opened to switch (ADR 0092).
  const [branches, setBranches] = useState<HeldBranchChoice[]>([]);
  const [branchRequired, setBranchRequired] = useState(false);
  const [switching, setSwitching] = useState(false);
  // The tab is in the address (?tab=schedule), so a reload, Back or a link keeps the place (components/admin/place.tsx).
  const [addressedTab, setTabNow] = useTabInAddress<Tab>(TABS, "bookings");
  // A change of tab asks first where a form holds unsaved edits (components/admin/unsaved.tsx).
  const setTab = useCallback((next: Tab) => guardLeave(() => setTabNow(next)), [setTabNow]);
  // A tab chosen from the tab bar (B273): on a phone the bar fills most of the first screen, so what the tab shows starts
  // below it; when the bar ends in the screen's lower quarter, the page is scrolled to just under it, the bar one scroll back.
  const chooseTab = useCallback(
    (next: Tab) =>
      guardLeave(() => {
        setTabNow(next);
        requestAnimationFrame(() => {
          const bar = document.querySelector('[data-testid="dashboard-areas"]');
          const below = bar ? bar.getBoundingClientRect().bottom : 0;
          if (below > window.innerHeight * 0.75) window.scrollTo({ top: window.scrollY + below - 8 });
        });
      }),
    [setTabNow]
  );
  // Signed in: the dashboard in the account's own language, where it has one.
  useAccountLanguage(admin?.locale);

  /** Re-read the session and the venues this admin may manage. */
  const refreshVenues = useCallback(async () => {
    const res = await fetch("/api/admin/auth/me", { cache: "no-store" });
    const data = await readJson(res);
    if (res.ok) rememberStaffRole(data.admin);
    setAdmin(data.admin);
    setVenues(data.venues);
    setTwoFactor(data.twoFactor ?? null);
    setMay(data.may ?? null);
    setCourtFillEnabled(data.courtFillEnabled === true);
    setBranches(data.branches ?? []);
    setBranchRequired(!!data.branchRequired);
    setSwitching(false);
    return data.admin as Admin | null;
  }, []);

  useEffect(() => {
    refreshVenues()
      .catch(() => setAdmin(null))
      .finally(() => setLoaded(true));
  }, [refreshVenues]);

  // Sent here to sign in by an AI assistant's consent page (app/oauth/authorize): back to it once signed in, with
  // two-factor authentication set up where it is required. Only that page, by a path on this site (lib/safe-path.ts).
  useEffect(() => {
    if (!admin || (twoFactor?.required && !twoFactor.enabled)) return;
    const next = safePath(new URLSearchParams(window.location.search).get("next"), "");
    if (next.startsWith("/oauth/authorize?")) window.location.assign(next);
  }, [admin, twoFactor]);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ticket ? { ticket, code } : { email, password }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        // A ticket that ran out (or too many wrong codes) means the password again.
        if (ticket && /timed out|again/i.test(data.error ?? "")) setTicket(null);
        throw new Error(t.err(data, t("sh.signInFailed")));
      }
      if (data.twoFactor) {
        setTicket(data.ticket);
        setCode("");
        return;
      }
      await refreshVenues();
      setPassword("");
      setTicket(null);
      setCode("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("sh.signInFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await fetch("/api/admin/auth/logout", { method: "POST" });
    setAdmin(null);
    setVenues([]);
    setBranches([]);
    setBranchRequired(false);
  }

  // The dashboard is drawn after its data arrives: until then, and while it fills, the page keeps a screen's height so the
  // footer does not show and then jump away (most of the dashboard's layout shift, measured 10 December 2026).
  if (!loaded) {
    return (
      <div className="min-h-screen rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">
        {t("c.loading")}
      </div>
    );
  }

  if (!admin) {
    return (
      <div className="mx-auto max-w-sm space-y-6">
        <div>
          <h1 className="text-2xl font-bold">{t("sh.venueAdmin")}</h1>
          <p className="mt-1 text-sm text-slate-600">
            {t("sh.signInIntro")}
          </p>
        </div>
        <form
          onSubmit={signIn}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          {ticket ? (
            <div>
              <label className="block text-sm font-medium text-slate-700">
                {byRecovery ? t("sh.recoveryLabel") : t("sh.codeLabel")}
                <input
                  key={byRecovery ? "recovery" : "app"}
                  inputMode={byRecovery ? "text" : "numeric"}
                  autoComplete={byRecovery ? "off" : "one-time-code"}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  autoFocus
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder={byRecovery ? "a1b2c-3d4e5" : "123456"}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-center font-mono tracking-widest focus:border-brand-500 focus:outline-none"
                  {...invalidProps("staff-sign-in-error", error)}
                />
              </label>
              {!byRecovery && <span className="mt-1 block text-xs font-normal text-fg-muted">{t("sh.lostPhone")}</span>}
              <button
                type="button"
                onClick={() => setByRecovery((v) => !v)}
                className={`mt-1 text-xs font-medium text-brand-700 underline ${STAFF_TAP}`}
                data-testid="sign-in-recovery"
              >
                {byRecovery ? t("sh.useAppCode") : t("sh.useRecovery")}
              </button>
            </div>
          ) : (
          <>
          <label className="block text-sm font-medium text-slate-700">
            {t("c.email")}
            <input
              type="email"
              required
              autoFocus
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@venue.com"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 focus:border-brand-500 focus:outline-none"
              {...invalidProps("staff-sign-in-error", error)}
            />
          </label>
          <PasswordInput
            label={t("sh.password")}
            className="mt-1"
            inputClassName="rounded-md border border-slate-300 px-3 py-2 focus:border-brand-500 focus:outline-none"
            text={{ show: t("c.showPassword"), hide: t("c.hidePassword") }}
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            {...invalidProps("staff-sign-in-error", error)}
          />
          </>
          )}
          {/* Said the moment it appears, the fields marked invalid and pointing to it (SYS-A1). */}
          <FormError id="staff-sign-in-error" message={error} />
          <Button type="submit" size="lg" full busy={busy} busyLabel={t("sh.checking")}>
            {t("sh.signIn")}
          </Button>
          <a href="/forgot-password?kind=admin" className="block text-center text-sm text-brand-700 underline">
            {t("sh.forgot")}
          </a>
        </form>
      </div>
    );
  }

  // Required here and not yet set up: that comes first, and only that.
  if (twoFactor?.required && !twoFactor.enabled)
    return (
      <div className="mx-auto max-w-lg space-y-4">
        <h1 className="text-2xl font-bold">{t("tfa.setUp")}</h1>
        <p className="text-sm text-slate-600">
          {t("sh.tfaRequired", { name: admin.name })}
        </p>
        <TwoFactorPanel status={twoFactor} onChange={() => void refreshVenues()} />
        <button onClick={signOut} className="text-sm text-slate-500 underline">
          {t("sh.signOut")}
        </button>
      </div>
    );

  // Which branch, for a login that works at several: asked before anything else, and again to switch.
  if (branchRequired || switching)
    return (
      <div className="space-y-4">
        <BranchChooser branches={branches} current={branchRequired ? null : admin.venueId} onChosen={refreshVenues} />
        <div className="mx-auto max-w-lg">
          <button onClick={signOut} className="text-sm text-slate-500 underline">
            {t("sh.signOut")}
          </button>
        </div>
      </div>
    );

  const isOwner = admin.venueId === null && admin.businessId === null;
  const isManager = admin.businessId !== null;
  // Front desk runs the day; the money totals and the staff log are a manager's.
  const desk = admin.role === "desk";
  // A link to a tab this account does not have opens on the first: Today's day list, where both roles land.
  const tab: Tab = desk && addressedTab === "reports" ? "bookings" : addressedTab;
  const area = areaOf(tab);
  const tabs: [Tab, string][] = [
    ["bookings", t("sh.tab.bookings")],
    ["schedule", t("sh.tab.schedule")],
    ["occupancy", t("sh.tab.occupancy")],
    ...(desk ? [] : ([["reports", t("sh.tab.reports")]] as [Tab, string][])),
    ["courts", t("sh.tab.courts")],
    ["classes", t("sh.tab.classes")],
    ["tournaments", t("sh.tab.tournaments")],
    ["leagues", t("sh.tab.leagues")],
    ["credit", t("sh.tab.credit")],
    ["venues", isOwner ? t("sh.tab.venuesStaff") : isManager ? t("sh.tab.branchesStaff") : t("sh.tab.venueDetails")],
    // Every account has the guide; front desk is shown only its playbook (components/admin/guide/GuideTab.tsx).
    ["guide", t("gd.tab")],
  ];

  const label = Object.fromEntries(tabs) as Partial<Record<Tab, string>>;
  /*
   * The navigation in five areas, each with its tabs (lib/guide/shell.ts DASHBOARD_AREAS; audit OPS-3). The front desk
   * is shown the areas it works in, Setup among them (its door codes, inductions, participants and guests are there);
   * an area it is shown only in part would show the tab an address opened, and one holding only the guide reads Help.
   */
  const areas = DASHBOARD_AREAS.flatMap((a) => {
    const shown = (desk ? (a.desk ? a.tabs : [...(a.deskTabs ?? []), ...(a.id === area && !(a.deskTabs ?? []).includes(tab) && !a.desk ? [tab] : [])]) : a.tabs).filter(
      (id) => label[id] !== undefined
    );
    if (shown.length === 0) return [];
    const heading = desk && !a.desk && shown.length === 1 && shown[0] === "guide" ? t("sh.area.help") : t(`sh.area.${a.id}` as const);
    return [{ id: a.id as DashboardArea, heading, tabs: shown }];
  });
  // The day's applications and flagged bookings, under Today's overview at the top of the day list.
  const decisions = !isOwner ? (
    <>
      {venues.map((venue) => (
        <div key={`approvals-${venue.id}`} id={`approvals-waiting-${venue.id}`} className="scroll-mt-4 empty:hidden">
          <ApprovalsReview venueId={venue.id} venueName={venues.length > 1 ? venue.name : null} waitingOnly />
        </div>
      ))}
      {venues.map((venue) => (
        <RevocationFlags key={`approval-flags-${venue.id}`} venueId={venue.id} />
      ))}
      {venues.map((venue) => (
        <MembershipFlags key={`membership-flags-${venue.id}`} venueId={venue.id} />
      ))}
    </>
  ) : null;
  // Where a screen's script is still arriving: its place kept, so what is below does not jump when it comes. The day
  // list's opens on *Today* unless the address names a day: its place is *Today*'s own, as the day list keeps it while
  // the day is read (B137).
  const opening =
    tab === "bookings" && !new URLSearchParams(typeof window === "undefined" ? "" : window.location.search).has("date") ? (
      <div role="status">
        <span className="sr-only">{t("sh.tabLoading")}</span>
        <TodayPlaceholder walkIn={venues.length > 0} />
      </div>
    ) : (
      <div className="min-h-64 rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500" role="status">
        {t("sh.tabLoading")}
      </div>
    );

  // Times on every screen below are read in the zone of the venue they belong to (useStaffClock).
  return (
    <StaffMayProvider may={may}>
    {/* The checklist and the guide name a tab as this tab bar does (B92). */}
    <TabNamesProvider names={Object.fromEntries(tabs)}>
    <StaffZones venues={venues}>
    <div className="min-h-screen space-y-6">
      <LeaveGuard />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("sh.dashboard")}</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            {admin.name} ·{" "}
            {isOwner ? (
              <span className="font-medium text-brand-700">{t("sh.platformOwner")}</span>
            ) : isManager && venues.length > 1 ? (
              <span className="font-medium text-brand-700">
                {admin.businessName} · {t.plural("sh.branches", venues.length)}
              </span>
            ) : (
              <span className="font-medium text-brand-700">
                {venues[0]?.name ?? t("sh.yourVenue")}
                {desk && <span className="ml-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{t("sh.frontDesk")}</span>}
                {/* Working at one of several branches: the role held here, and the way to another. */}
                {!desk && branches.length > 1 && (
                  <span className="ml-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{t("sh.manager")}</span>
                )}
                {branches.length > 1 && (
                  <button onClick={() => setSwitching(true)} className="ml-2 text-xs font-normal text-brand-700 underline">
                    {t("sh.switchBranch")}
                  </button>
                )}
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-col items-end">
          <button
            onClick={signOut}
            className={`inline-flex min-h-9 ${STAFF_TAP} items-center rounded-md px-2 text-sm text-slate-500 underline hover:text-brand-700`}
          >
            {t("sh.signOut")}
          </button>
          <ChangePassword endpoint="/api/admin/auth/password" />
        </div>
      </div>

      {/* The tabs come first, under the heading: the panels below load after signing in, and above the tabs they moved them
          down under a pointer about to click one. Arriving late, they now move only what is under the tabs. */}
      {/* Two levels: each area's name, and its tabs under it. Every tab keeps its address (?tab=). */}
      <nav aria-label={t("q8b.tabs")} data-testid="dashboard-areas">
        <ul className="flex flex-wrap gap-x-5 gap-y-3">
          {areas.map((a) => (
            <li key={a.id} data-area={a.id}>
              <span
                id={`area-${a.id}`}
                className={`block text-xs font-semibold uppercase tracking-wide ${a.id === area ? "text-brand-800" : "text-slate-500"}`}
              >
                {a.heading}
              </span>
              <ul aria-labelledby={`area-${a.id}`} className="mt-1 flex flex-wrap gap-1.5">
                {a.tabs.map((id) => (
                  <li key={id}>
                    <button
                      onClick={() => chooseTab(id)}
                      aria-current={tab === id ? "page" : undefined}
                      className={`inline-flex min-h-9 ${STAFF_TAP} items-center rounded-full px-3.5 text-sm font-medium transition ${
                        tab === id
                          ? "bg-brand-600 text-white shadow"
                          : "bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-brand-400"
                      }`}
                    >
                      {label[id]}
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </nav>

      {/* A venue still being set up first, before the folded panels: on a phone, what to do next is the first thing under the tabs. */}
      {/* One for each branch still being set up; each disappears once its branch is ready. */}
      {/* Each draft branch, until it is live; and any venue taken off for an unpaid invoice. A live one shows only
          test bookings left over from setting up, while there are any (lib/test-bookings.ts). */}
      {!isOwner &&
        venues.map((venue) => (
          <GoLiveBanner
            key={`live-${venue.id}`}
            venueId={venue.id}
            venueName={venues.length > 1 ? venue.name : null}
            refreshKey={`${tab}:${venue.courts.length}`}
            onChange={refreshVenues}
            live={venue.publishedAt !== null && venue.suspendedAt === null}
            onGo={setTab}
          />
        ))}
      {/* Setting the venue up is a manager's (lib/roles.ts): front desk is not given the checklist, whose ticks it may not make.
          A branch still a draft has it in full on every tab; a live one has it as one line on Today (OPS-1). */}
      {!isOwner &&
        may?.setupChecklist !== false &&
        venues.map((venue, i) => {
          const live = venue.publishedAt !== null;
          if (live && tab !== "bookings") return null;
          return (
            <SetupChecklist
              key={venue.id}
              venueId={venue.id}
              venueName={venues.length > 1 ? venue.name : null}
              startOpen={i === 0}
              compact={live}
              // A string, so it changes only when a step might have: a new tab, or a court added (a live venue's line: a court).
              refreshKey={live ? `${venue.courts.length}` : `${tab}:${venue.courts.length}`}
              onGo={setTab}
            />
          );
        })}

      {/* What needs the staff's attention now stays above the tab; the account's own settings and the oversight panels come
          after the tab's work (below), so the day's bookings are not under them (docs/operations/pilot-daily-operations.md). */}
      {isOwner && (
        <Suspense fallback={null}>
          <SystemHealth />
          <ErrorsPanel />
        </Suspense>
      )}
      {isOwner && <FirstRun onSeeded={refreshVenues} onGo={setTab} />}
      {/* On a test site only (MYSENAM_SYNTHETIC_DATA=on): people to sign in as (lib/personas.ts). */}
      {isOwner && <TestAccounts />}
      {/* Where customers book: to copy, share or print, for each venue that is live. With the venue's details (Setup),
          not at the top of the day list (SYS-D9). */}
      {!isOwner && tab === "venues" && (
        <div className="grid gap-3 lg:grid-cols-2">
          {venues
            .filter((venue) => venue.publishedAt !== null && venue.suspendedAt === null)
            .map((venue) => (
              <BookingLinkCard key={`link-${venue.id}`} venueId={venue.id} venueName={venues.length > 1 ? venue.name : null} />
            ))}
        </div>
      )}

      {venues.length === 0 && tab !== "venues" ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">
          {withElements(t("sh.noVenues"), {
            tab: (
              <button onClick={() => setTab("venues")} className="font-medium text-brand-700 underline">
                {label.venues}
              </button>
            ),
          })}
        </div>
      ) : (
        <Suspense fallback={opening}>
          {/* A venue newly live: You're live on Today, with its booking link to share (B319), until put away. */}
          {!isOwner && tab === "bookings" && <YouAreLive venues={venues} />}
          {/* Applications to approve, and bookings flagged after an approval was taken back or a membership stopped covering
              somebody (each shown only when there are some), under Today's overview. */}
          {tab === "bookings" && <BookingsTab venues={venues} decisions={decisions} />}
          {tab === "schedule" && <ScheduleTab venues={venues} />}
          {tab === "occupancy" && <><OccupancyTab venues={venues} />{courtFillEnabled && !desk && <CourtFillPanel key={`${admin.id}:${venues.map(v => v.id).join(",")}`} venues={venues} />}</>}
          {tab === "reports" && (
            <ReportsTab
              venues={venues}
              business={isManager && admin.businessId !== null ? { id: admin.businessId, name: admin.businessName ?? "" } : null}
              owner={isOwner}
            />
          )}
          {tab === "courts" && <CourtsTab venues={venues} onVenuesChange={refreshVenues} />}
          {tab === "classes" && <ClassesTab venues={venues} />}
          {tab === "tournaments" && <TournamentsTab venues={venues} />}
          {tab === "leagues" && <LeaguesTab venues={venues} />}
          {tab === "credit" && <CreditTab venues={venues} />}
          {tab === "venues" && (
            <VenuesTab admin={admin} venues={venues} onChange={refreshVenues} />
          )}
          {tab === "guide" && <GuideTab venues={venues} role={desk ? "desk" : "manager"} onGo={setTab} />}
        </Suspense>
      )}

      {/* The account's own settings and the oversight panels, after the tab's work. */}
      <div className="space-y-3 border-t border-slate-200 pt-4" data-testid="dashboard-oversight">
        {twoFactor && (
          <details className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm">
            <summary className="cursor-pointer font-medium text-slate-700">
              {twoFactor.enabled ? t("sh.tfaOn") : t("sh.tfaOff")}
            </summary>
            <div className="mt-2">
              <TwoFactorPanel status={twoFactor} onChange={setTwoFactor} />
            </div>
          </details>
        )}
        {/* AI assistants signed in as this account, and a manager's venues' (docs/integrations/mcp.md#revoking). */}
        <AssistantsPanel />

        {/* A venue's staff, front desk included, telling the platform's operator about a problem (lib/support.ts). */}
        {!isOwner && venues.length > 0 && <ContactMySenam venues={venues} email={admin.email} />}
        {isOwner && (
          <Suspense fallback={null}>
            {/* Every venue in counts, and the support cases customers and venues' staff sent (lib/platform-overview.ts, lib/support.ts). */}
            <PlatformOverview />
            {/* How the venue sales pages are used, as daily totals (lib/venue-sales-counts.ts, ADR 0100). */}
            <VenueSalesCounts />
            <SupportQueue />
          </Suspense>
        )}
        {/* The owner for every venue; a manager for their own (front desk is refused). */}
        {!desk && <IntegrityCheck venues={venues} own={!isOwner} />}
        {isOwner && (
          <Suspense fallback={null}>
            <PlayerReportsPanel />
          </Suspense>
        )}
        {/* Reports of messages between players: a venue's manager for its own conversations, the owner for those with no venue (lib/message-moderation.ts). */}
        {!desk && <MessageReportsPanel />}
        {/* Hosts' no-show marks in open games, and players' answers to them: a venue's manager for its own venues, the owner for all (lib/no-show-marks.ts). */}
        {!desk && <NoShowMarksPanel />}
        {!desk && <YouthGroupsPanel />}
      </div>
    </div>
    </StaffZones>
    </TabNamesProvider>
    </StaffMayProvider>
  );
}
