"use client";

import { readJson } from "@/lib/read-response";
import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import type { Admin } from "@/lib/admin-auth";
import { BookingsTab } from "@/components/admin/BookingsTab";
import { ChangePassword } from "@/components/ChangePassword";
import { ClassesTab } from "@/components/admin/ClassesTab";
import { CourtsTab } from "@/components/admin/CourtsTab";
import { CreditTab } from "@/components/admin/CreditTab";
import { FirstRun } from "@/components/admin/FirstRun";
import { TestAccounts } from "@/components/admin/TestAccounts";
import { GoLiveBanner } from "@/components/admin/GoLiveBanner";
import { OccupancyTab } from "@/components/admin/OccupancyTab";
import { ReportsTab } from "@/components/admin/ReportsTab";
import { ScheduleTab } from "@/components/admin/ScheduleTab";
import { LeaguesTab } from "@/components/admin/LeaguesTab";
import { TournamentsTab } from "@/components/admin/TournamentsTab";
import { SetupChecklist } from "@/components/admin/SetupChecklist";
import { BookingLinkCard } from "@/components/admin/BookingLinkCard";
import { ApprovalsReview, RevocationFlags } from "@/components/admin/ApprovalsPanel";
import MembershipFlags from "@/components/admin/MembershipFlags";
import { SystemHealth } from "@/components/admin/SystemHealth";
import { ErrorsPanel } from "@/components/admin/ErrorsPanel";
import { IntegrityCheck } from "@/components/admin/IntegrityCheck";
import { PlayerReportsPanel } from "@/components/admin/PlayerReportsPanel";
import { NoShowMarksPanel } from "@/components/admin/NoShowMarksPanel";
import { MessageReportsPanel } from "@/components/admin/MessageReportsPanel";
import { YouthGroupsPanel } from "@/components/admin/YouthGroupsPanel";
import { VenuesTab } from "@/components/admin/VenuesTab";
import { GuideTab } from "@/components/admin/guide/GuideTab";
import type { ManagedVenue } from "@/components/admin/shared";
import { TwoFactorPanel } from "@/components/admin/TwoFactorPanel";
import { AssistantsPanel } from "@/components/admin/AssistantsPanel";
import { ContactMySenam } from "@/components/admin/ContactMySenam";
import { PlatformOverview } from "@/components/admin/PlatformOverview";
import { VenueSalesCounts } from "@/components/admin/VenueSalesCounts";
import { SupportQueue } from "@/components/admin/SupportQueue";
import { safePath } from "@/lib/safe-path";
import { FormError, invalidProps } from "@/components/ui/FormError";
import { Button } from "@/components/ui/Button";
import type { TwoFactorStatus } from "@/lib/two-factor";
import { StaffZones, useAccountLanguage, useStaffT } from "@/components/admin/StaffLanguage";
import { useTabInAddress } from "@/components/admin/place";
import { rememberStaffRole } from "@/components/admin/useStaffRole";
import { StaffMayProvider } from "@/components/admin/StaffMay";
import { TabNamesProvider } from "@/components/admin/TabNames";
import { BranchChooser, type HeldBranchChoice } from "@/components/admin/BranchChooser";
import type { StaffActionName } from "@/lib/roles";

// The guide's own list of screens (lib/guide/shell.ts DASHBOARD_TABS) is held to this one by tests/guide-shell.test.ts.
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
  const [twoFactor, setTwoFactor] = useState<TwoFactorStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // What this account may do from here, as lib/roles.ts answers it (components/admin/StaffMay.tsx).
  const [may, setMay] = useState<Partial<Record<StaffActionName, boolean>> | null>(null);
  // A login that works at several branches: each with the role there, whether this session has still to choose, and the chooser opened to switch (ADR 0092).
  const [branches, setBranches] = useState<HeldBranchChoice[]>([]);
  const [branchRequired, setBranchRequired] = useState(false);
  const [switching, setSwitching] = useState(false);
  // The tab is in the address (?tab=schedule), so a reload, Back or a link keeps the place (components/admin/place.tsx).
  const [addressedTab, setTab] = useTabInAddress<Tab>(TABS, "bookings");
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

  if (!loaded) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">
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
            <label className="block text-sm font-medium text-slate-700">
              {t("sh.codeLabel")}
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="123456"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-center font-mono tracking-widest focus:border-brand-500 focus:outline-none"
                {...invalidProps("staff-sign-in-error", error)}
              />
              <span className="mt-1 block text-xs font-normal text-slate-500">{t("sh.lostPhone")}</span>
            </label>
          ) : (
          <>
          <label className="block text-sm font-medium text-slate-700">
            {t("c.email")}
            <input
              type="email"
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@venue.com"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 focus:border-brand-500 focus:outline-none"
              {...invalidProps("staff-sign-in-error", error)}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            {t("sh.password")}
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 focus:border-brand-500 focus:outline-none"
              {...invalidProps("staff-sign-in-error", error)}
            />
          </label>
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
  // A link to a tab this account does not have opens on the first.
  const tab: Tab = desk && addressedTab === "reports" ? "bookings" : addressedTab;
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

  // Times on every screen below are read in the zone of the venue they belong to (useStaffClock).
  return (
    <StaffMayProvider may={may}>
    {/* The checklist and the guide name a tab as this tab bar does (B92). */}
    <TabNamesProvider names={Object.fromEntries(tabs)}>
    <StaffZones venues={venues}>
    <div className="space-y-6">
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
            className="inline-flex min-h-9 items-center rounded-md px-2 text-sm text-slate-500 underline hover:text-brand-700"
          >
            {t("sh.signOut")}
          </button>
          <ChangePassword endpoint="/api/admin/auth/password" />
        </div>
      </div>

      {/* The tabs come first, under the heading: the panels below load after signing in, and above the tabs they moved them
          down under a pointer about to click one. Arriving late, they now move only what is under the tabs. */}
      <nav aria-label={t("q8b.tabs")} className="flex flex-wrap gap-2">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            aria-current={tab === id ? "page" : undefined}
            className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
              tab === id
                ? "bg-brand-600 text-white shadow"
                : "bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-brand-400"
            }`}
          >
            {label}
          </button>
        ))}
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
          />
        ))}
      {/* Setting the venue up is a manager's (lib/roles.ts): front desk is not given the checklist, whose ticks it may not make. */}
      {!isOwner &&
        may?.setupChecklist !== false &&
        venues.map((venue, i) => (
          <SetupChecklist
            key={venue.id}
            venueId={venue.id}
            venueName={venues.length > 1 ? venue.name : null}
            startOpen={i === 0}
            // A string, so it changes only when a step might have: a new tab, or a court added.
            refreshKey={`${tab}:${venue.courts.length}`}
            onGo={setTab}
          />
        ))}

      {/* What needs the staff's attention now stays above the tab; the account's own settings and the oversight panels come
          after the tab's work (below), so the day's bookings are not under them (docs/operations/pilot-daily-operations.md). */}
      {isOwner && <SystemHealth />}
      {isOwner && <ErrorsPanel />}
      {isOwner && <FirstRun onSeeded={refreshVenues} />}
      {/* On a test site only (MYSENAM_SYNTHETIC_DATA=on): people to sign in as (lib/personas.ts). */}
      {isOwner && <TestAccounts />}
      {/* Where customers book: to copy, share or print, for each venue that is live. */}
      {!isOwner && tab === "bookings" && (
        <div className="grid gap-3 lg:grid-cols-2">
          {venues
            .filter((venue) => venue.publishedAt !== null && venue.suspendedAt === null)
            .map((venue) => (
              <BookingLinkCard key={`link-${venue.id}`} venueId={venue.id} venueName={venues.length > 1 ? venue.name : null} />
            ))}
        </div>
      )}

      {/* Applications to be approved for an activity, waiting on the venue: shown only when there are some. */}
      {!isOwner &&
        tab === "bookings" &&
        venues.map((venue) => <ApprovalsReview key={`approvals-${venue.id}`} venueId={venue.id} venueName={venues.length > 1 ? venue.name : null} waitingOnly />)}
      {/* Bookings to decide after an approval was taken back: shown only when there are some. */}
      {!isOwner && tab === "bookings" && venues.map((venue) => <RevocationFlags key={`approval-flags-${venue.id}`} venueId={venue.id} />)}
      {/* Bookings to decide after a membership stopped covering somebody on them: shown only when there are some. */}
      {!isOwner && tab === "bookings" && venues.map((venue) => <MembershipFlags key={`membership-flags-${venue.id}`} venueId={venue.id} />)}

      {venues.length === 0 && tab !== "venues" ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">
          {withElements(t("sh.noVenues"), {
            tab: (
              <button onClick={() => setTab("venues")} className="font-medium text-brand-700 underline">
                {t("sh.tab.venuesStaff")}
              </button>
            ),
          })}
        </div>
      ) : (
        <>
          {tab === "bookings" && <BookingsTab venues={venues} />}
          {tab === "schedule" && <ScheduleTab venues={venues} />}
          {tab === "occupancy" && <OccupancyTab venues={venues} />}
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
        </>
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

        {/* Every venue in counts, and the support cases customers and venues' staff sent (lib/platform-overview.ts, lib/support.ts). */}
        {isOwner && <PlatformOverview />}
        {/* How the venue sales pages are used, as daily totals (lib/venue-sales-counts.ts, ADR 0100). */}
        {isOwner && <VenueSalesCounts />}
        {isOwner && <SupportQueue />}
        {/* A venue's staff, front desk included, telling the platform's operator about a problem (lib/support.ts). */}
        {!isOwner && venues.length > 0 && <ContactMySenam venues={venues} email={admin.email} />}
        {/* The owner for every venue; a manager for their own (front desk is refused). */}
        {!desk && <IntegrityCheck venues={venues} own={!isOwner} />}
        {isOwner && <PlayerReportsPanel />}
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
