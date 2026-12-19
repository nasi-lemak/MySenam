"use client";

import { readJson } from "@/lib/read-response";
import { MoreSettings } from "./MoreSettings";
import { useCallback, useEffect, useState } from "react";
import { formatHour } from "@/lib/time";
import { MAX_EMERGENCY_INFO, MAX_PAYMENT_NOTE } from "@/lib/types";
import type { VenueClosure } from "@/lib/types";
import type { Admin } from "@/lib/admin-auth";
import { todayLocal } from "./shared";
import { StaffDateWords } from "./StaffDateWords";
import { useAskText, useConfirm } from "@/components/ui/ConfirmDialog";
import { announce } from "@/components/ui/Announcer";
import { ClockField } from "@/components/ClockField";
import { PartlyUnstaffedField, StaffedHoursEditor, staffedMode } from "./StaffedHoursEditor";
import type { DayHours, WeekHours } from "@/lib/week-hours";
import { MessagesPanel } from "./MessagesPanel";
import { BlockedPhonesPanel } from "./BlockedPhonesPanel";
import { OnlinePaymentsPanel } from "./OnlinePaymentsPanel";
import { EInvoicePanel } from "./EInvoicePanel";
import { ReviewsPanel } from "./ReviewsPanel";
import { MarketingPanel } from "./MarketingPanel";
import { IntegrationsPanel } from "./IntegrationsPanel";
import { ApplicationsPanel } from "./ApplicationsPanel";
import { BillingPanel } from "./BillingPanel";
import { StorefrontsPanel } from "./StorefrontsPanel";
import { BranchRequestPanel, BusinessesPanel } from "./BusinessPanels";
import { CloseDownPanel } from "./CloseDownPanel";
import type { ManagedVenue } from "./shared";
import type { MapPoint } from "@/components/PinMap";
import PinPicker, { type PinPickerText } from "@/components/PinPicker";
import { VenueArrivalEditor } from "./VenueArrivalEditor";
import { FacilitiesEditor } from "./FacilitiesEditor";
import { LocationAttribution } from "@/components/LocationAttribution";
import { VenueGoogleLocationEditor } from "./GoogleLocationChoice";
import { IndependentLocationEnrichment } from "./IndependentLocationEnrichment";
import { VenueAddressDetailsEditor } from "./VenueAddressDetailsEditor";
import { PhotosEditor } from "./PhotosEditor";
import { NoticesEditor } from "./NoticesEditor";
import { AddonsEditor } from "./AddonsEditor";
import { WhatsAppEditor } from "./WhatsAppEditor";
import { MessagePreviewPanel } from "./MessagePreviewPanel";
import { AccessEditor } from "./AccessEditor";
import { CustomerImport } from "./CustomerImport";
import { HouseRulesEditor } from "./HouseRulesEditor";
import { PolicyOverridesEditor } from "./PolicyOverridesEditor";
import { WaiverEditor } from "./WaiverEditor";
import { TaxEditor } from "./TaxEditor";
import { TimeZoneEditor } from "./TimeZoneEditor";
import { CancelPolicyEditor } from "./CancelPolicyEditor";
import { CalendarFeedEditor } from "./CalendarFeedEditor";
import { DataRequestPanel } from "./DataRequestPanel";
import { ParticipantsPanel } from "./ParticipantsPanel";
import { BookingAlertsEditor } from "./BookingAlertsEditor";
import { AdvancedSettings } from "./AdvancedSettings";
import { RecentPhotosPanel } from "./RecentPhotosPanel";
import { HoursFromDate, strandedText } from "./DatedChanges";
import { DateHoursRow } from "./DateHoursRow";
import { longDate, minuteClock, region } from "@/lib/region";
import type { StaffText } from "@/lib/staff-text";
import type { EInvoiceRetention } from "@/lib/einvoice-retention";
import { useStaffClock, useStaffT } from "./StaffLanguage";
import { HelpTip } from "./guide/HelpTip";
import DocumentPolicy from "./DocumentPolicy";
import { StaffAccounts } from "./StaffAccounts";
import { ManagerChangesNote, ManagerOnly, useStaffMay } from "./StaffMay";
import { useAnnounce } from "./useAnnounce";
import { ScrollRegion } from "@/components/ui/ScrollRegion";
import { OutcomeBanner, OutcomeBeside, useOutcome, type Outcome } from "./Outcome";
import { UnsavedNote, useUnsaved } from "./unsaved";
import { useOpenWhenAsked } from "./reveal";
import { Button, STAFF_TAP } from "@/components/ui/Button";

/**
 * The parts of one venue's page, in the order they are drawn, each under a heading the tab's jump list goes to (EO2):
 * a long page of settings, on a phone too, with each part one tap away and a way back to the list from each.
 */
const VENUE_PARTS = ["details", "location", "offer", "messages", "access", "rules", "settings"] as const;
type VenuePart = (typeof VENUE_PARTS)[number] | "top";
const partId = (part: VenuePart, venueId: number) => `venue-part-${part}-${venueId}`;

/** What a venue's map says, in the member of staff's language: the new venue's and each venue's own. */
function venuePinText(t: ReturnType<typeof useStaffT>): PinPickerText {
  return {
    label: t("vn.pinLabel"),
    hint: t("vn.pinHint"),
    find: t("vn.pinFind"),
    useLocation: t("vn.pinUseLocation"),
    looking: t("vn.pinLooking"),
    found: t("vn.pinFound"),
    notFound: t("vn.pinNotFound"),
    pinned: t("vn.pinPinned"),
    locationFailed: t("vn.pinLocationFailed"),
    noLookup: t("vn.pinNoLookup"),
  };
}
/** The jump list at the top of the tab, where each part's "Back to sections" returns. */
const JUMP_LIST = "venues-jump-list";

/**
 * Bring a part to the top of the screen and put the focus on its heading, so a screen reader and the keyboard carry on
 * from there: at once, without changing the address (nothing to go Back through, and the page does not glide).
 */
function jumpTo(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView?.({ block: "start" });
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
}

/** A part of the tab: its heading, the place the jump list lands, and the way back to the list. */
function PartHead({ id, title }: { id: string; title: string }) {
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-x-3 border-t border-slate-100 pt-3" data-venue-part={id}>
      <h4 id={id} tabIndex={-1} className="scroll-mt-24 text-sm font-semibold text-slate-800">
        {title}
      </h4>
      <BackToSections />
    </div>
  );
}

function BackToSections() {
  const t = useStaffT();
  return (
    <Button variant="link" size="sm" className="text-xs" onClick={() => jumpTo(JUMP_LIST)}>
      {t("vn.jump.back")}
    </Button>
  );
}

/**
 * What the tab holds, a tap from each: one venue's parts; a group for each of several branches; the owner, with
 * every venue, the venues by name; then the parts of the tab for every venue (closed days, online payments, staff).
 */
function JumpList({ venues, owner, staff }: { venues: ManagedVenue[]; owner: boolean; staff: boolean }) {
  const t = useStaffT();
  const go = (id: string, label: string) => (
    <li key={id}>
      <Button variant="secondary" size="sm" className="text-xs" onClick={() => jumpTo(id)}>
        {label}
      </Button>
    </li>
  );
  const parts = (venueId: number) => VENUE_PARTS.map((part) => go(partId(part, venueId), t(`vn.part.${part}`)));
  const list = "mt-1 flex flex-wrap gap-1.5";
  return (
    <nav id={JUMP_LIST} tabIndex={-1} aria-labelledby={`${JUMP_LIST}-heading`} className="scroll-mt-24 rounded-xl border border-slate-200 bg-white p-3 shadow-sm" data-testid="venues-jump-list">
      <h2 id={`${JUMP_LIST}-heading`} className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {t("vn.jump.title")}
      </h2>
      {owner || venues.length === 1 ? (
        <ul className={list}>{owner ? venues.map((v) => go(partId("top", v.id), v.name)) : parts(venues[0].id)}</ul>
      ) : (
        venues.map((v) => (
          <div key={v.id} className="mt-2">
            <h3 className="text-xs font-semibold text-slate-700">{v.name}</h3>
            <ul className={list}>{parts(v.id)}</ul>
          </div>
        ))
      )}
      <ul className={`${list} mt-2 border-t border-slate-100 pt-2`}>
        {go("venues-closed-days", t("vn.closedDays"))}
        {go("online-payments", t("vn.jump.payments"))}
        {staff && go("staff-accounts", t("vn.staffAccounts"))}
      </ul>
    </nav>
  );
}

/* ---------------- Venues & staff tab ---------------- */

export function VenuesTab({
  admin,
  venues,
  onChange,
}: {
  admin: Admin;
  venues: ManagedVenue[];
  onChange: () => Promise<Admin | null>;
}) {
  const t = useStaffT();
  const isOwner = admin.venueId === null && admin.businessId === null;
  // A business manager runs every branch of their business, and its staff.
  const isManager = admin.businessId !== null;
  // Staff accounts: the owner's, a business manager's, and a branch manager's for their own front desk (lib/staff-accounts.ts).
  const may = useStaffMay();
  const managesStaff = may("staff");
  // What a save did: beside the control that saved where it names its place (`at`), in the banner above otherwise (./Outcome.tsx).
  const [outcome, setError, setNotice] = useOutcome();
  const error = outcome.error;
  const [newVenue, setNewVenue] = useState({ name: "", area: "", address: "", phone: "" });
  // Where the new venue is, put in on the map as it is added: optional, the venue's *Move the pin* later otherwise.
  const [newPin, setNewPin] = useState<MapPoint | null>(null);
  const [newPinVersion, setNewPinVersion] = useState(0);
  // A venue typed in and not yet added: asked about before it is thrown away (./unsaved.tsx).
  useUnsaved(Object.values(newVenue).some((v) => v.trim() !== "") || newPin !== null);
  useAnnounce(error);

  async function send(
    url: string,
    method: string,
    body: unknown,
    okMessage: string,
    after?: () => void,
    /** The place the save is shown beside (`OutcomeBeside`); the banner above where none is given. */
    at?: string
  ) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await readJson(res);
      // Hours that would leave bookings outside them name every one (lib/dated-changes.ts).
      if (!res.ok) throw new Error(t.err(data, t("vn.requestFailed")) + strandedText(data, t));
      setNotice(okMessage, at);
      announce(okMessage);
      await onChange();
      // The set-up checklist and the go-live banner tick off what was just saved (hours, pin, facilities).
      window.dispatchEvent(new Event("setup:refresh"));
      after?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("vn.requestFailed"), at);
    }
  }

  const inputClass =
    "rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";

  return (
    <div className="space-y-5">
      <OutcomeBanner outcome={outcome} />

      {venues.length > 0 && <JumpList venues={venues} owner={isOwner} staff={managesStaff} />}

      {isOwner && <ApplicationsPanel onChange={() => void onChange()} />}

      <section>
        <h2 className="text-lg font-bold">
          {isOwner ? t("vn.venues") : isManager && venues.length > 1 ? t("vn.branches") : t("vn.details")}
        </h2>
        <div className="mt-3 space-y-3">
          {venues.map((venue) => (
            <VenueRow key={venue.id} venue={venue} onSave={send} outcome={outcome} isOwner={isOwner} onRefresh={() => void onChange()} />
          ))}
          {venues.length === 0 && (
            <p className="text-sm text-slate-500">{t("vn.noVenues")}</p>
          )}
        </div>
      </section>

      {isOwner && (
        <section>
          <h2 className="text-lg font-bold">{t("vn.siteNotice")}</h2>
          <NoticesEditor
            venueId="site"
            intro={t("vn.siteNoticeIntro")}
          />
        </section>
      )}

      {isOwner && <RecentPhotosPanel />}

      {isManager && (
        <ManagerOnly may="addBranch">
          <div id="branch-request" className="scroll-mt-4">
          <BranchRequestPanel
            businessName={admin.businessName ?? t("vn.yourBusiness")}
            // A business manager's venues are their business's branches (the server checks the one chosen).
            branches={venues.map((v) => ({ id: v.id, name: v.name }))}
            onChange={() => void onChange()}
          />
          </div>
        </ManagerOnly>
      )}

      <section>
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <h2 id="venues-closed-days" tabIndex={-1} className="scroll-mt-24 text-lg font-bold">
            {t("vn.closedDays")}
          </h2>
          {venues.length > 0 && <BackToSections />}
        </div>
        <p className="mt-1 text-sm text-slate-500">{t("vn.closedIntro")}</p>
        <div className="mt-3 space-y-3">
          {venues.map((venue) => (
            <div key={venue.id} className="space-y-3">
              <ManagerOnly may="closures">
                <ClosuresRow venue={venue} outcome={outcome} onError={(m) => setError(m, `closures-${venue.id}`)} onNotice={(m) => setNotice(m, `closures-${venue.id}`)} />
              </ManagerOnly>
              {/* Special hours for one date only, beside the closed days (lib/date-hours.ts). */}
              <ManagerOnly may="dateHours">
                <DateHoursRow venue={venue} />
              </ManagerOnly>
            </div>
          ))}
        </div>
      </section>

      <ManagerOnly may="blockNumber">
        <BlockedPhonesPanel venues={venues} />
      </ManagerOnly>

      {/* Answering a customer's request for their data is a manager's, reading included (lib/roles.ts). */}
      {may("dataRequest") && <DataRequestPanel venues={venues} />}

      <ParticipantsPanel venues={venues} role={admin.role} owner={isOwner} />

      <MessagesPanel venues={venues} isOwner={isOwner} />

      <ManagerOnly may="reviews">
        <ReviewsPanel venues={venues} isOwner={isOwner} />
      </ManagerOnly>

      {admin.role !== "desk" && <MarketingPanel venues={venues} />}

      {/* API keys, webhooks, Reserve with Google, MCP and e-invoicing: under More settings, open by themselves once set up (COM-03, OPS-4). */}
      <MoreSettings count={admin.role === "desk" ? 0 : region().country === "MY" ? 2 : 1}>
        {admin.role !== "desk" && <IntegrationsPanel venues={venues} isOwner={isOwner} />}
        {region().country === "MY" && admin.role !== "desk" && (
          <div id="einvoicing" className="scroll-mt-4">
            <EInvoicePanel venues={venues} />
          </div>
        )}
      </MoreSettings>

      <div>
        {venues.length > 0 && (
          <div className="flex justify-end">
            <BackToSections />
          </div>
        )}
        <OnlinePaymentsPanel venues={venues} desk={admin.role === "desk"} />
      </div>


      <ManagerOnly may="billing">
        <BillingPanel isOwner={isOwner} />
      </ManagerOnly>

      {isOwner && <StorefrontsPanel venues={venues} />}

      {isOwner && <BackupsPanel />}

      {isOwner && <RetentionPanel />}

      {isOwner && <DocumentPolicy />}

      {isOwner && <BusinessesPanel venues={venues} onChange={() => void onChange()} />}

      {isOwner && (
          <section>
            <h3 className="font-semibold text-slate-700">{t("vn.addVenue")}</h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send("/api/admin/venues", "POST", { ...newVenue, ...(newPin ?? {}) }, t("vn.added", { name: newVenue.name }), () => {
                  setNewVenue({ name: "", area: "", address: "", phone: "" });
                  setNewPin(null);
                  setNewPinVersion((n) => n + 1);
                });
              }}
              className="mt-2 space-y-3 rounded-xl border border-dashed border-slate-300 bg-white p-4"
            >
              {/* Labels above the fields, so what each is stays said once something is typed in it. */}
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex flex-col text-xs font-medium text-fg-muted">
                  {t("vn.venueName")}
                  <input
                    required minLength={2} value={newVenue.name} autoComplete="organization"
                    onChange={(e) => setNewVenue({ ...newVenue, name: e.target.value })}
                    className={`mt-1 w-full ${inputClass}`}
                  />
                </label>
                <label className="flex flex-col text-xs font-medium text-fg-muted">
                  {t("vn.area")}
                  <input
                    required minLength={2} placeholder={t("vn.areaExample")} value={newVenue.area}
                    onChange={(e) => setNewVenue({ ...newVenue, area: e.target.value })}
                    className={`mt-1 w-full ${inputClass}`}
                  />
                </label>
                <label className="flex flex-col text-xs font-medium text-fg-muted sm:col-span-2">
                  {t("vn.address")}
                  <input
                    required minLength={2} value={newVenue.address} autoComplete="street-address"
                    onChange={(e) => setNewVenue({ ...newVenue, address: e.target.value })}
                    className={`mt-1 w-full ${inputClass}`}
                  />
                </label>
                <label className="flex flex-col text-xs font-medium text-fg-muted">
                  {t("c.phone")}
                  <input
                    required minLength={2} type="tel" inputMode="tel" autoComplete="tel" value={newVenue.phone}
                    onChange={(e) => setNewVenue({ ...newVenue, phone: e.target.value })}
                    className={`mt-1 w-full ${inputClass}`}
                  />
                </label>
              </div>
              <div className="max-w-xl" data-testid="new-venue-map">
                <PinPicker
                  key={newPinVersion}
                  query={[newVenue.address, newVenue.area].filter((v) => v.trim()).join(", ")}
                  pin={newPin}
                  onPin={setNewPin}
                  onPlace={(place) => setNewVenue((v) => (v.address.trim() ? v : { ...v, address: place.slice(0, 200) }))}
                  text={venuePinText(t)}
                />
              </div>
              <button
                type="submit"
                className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
              >
                {t("vn.addVenueButton")}
              </button>
            </form>
          </section>
      )}

      {managesStaff && (
        <div id="staff-accounts" className="scroll-mt-24">
          {venues.length > 0 && (
            <div className="flex justify-end">
              <BackToSections />
            </div>
          )}
          <StaffAccounts admin={admin} venues={venues} onError={setError} onNotice={setNotice} />
        </div>
      )}
    </div>
  );
}

/** Whole-day closures for one venue: list, add, remove. */
function ClosuresRow({
  venue,
  outcome,
  onError,
  onNotice,
}: {
  venue: ManagedVenue;
  /** The tab's outcome: what a close or re-open did is shown here, beside the days. */
  outcome: Outcome;
  onError: (msg: string | null) => void;
  onNotice: (msg: string | null) => void;
}) {
  const t = useStaffT();
  const [closures, setClosures] = useState<VenueClosure[]>([]);
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  // A day to close typed and not yet closed: asked about before it is thrown away (./unsaved.tsx).
  useUnsaved(date !== "" || reason.trim() !== "");
  const [confirmDialog, ask] = useConfirm();

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/venues/${venue.id}/closures`, { cache: "no-store" });
    if (!res.ok) return;
    const data = await readJson(res);
    setClosures(data.closures);
  }, [venue.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function send(url: string, method: string, body?: unknown, okMessage?: string) {
    onError(null);
    onNotice(null);
    try {
      let res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      let data = await readJson(res);
      // A day with bookings on it: only with a yes, and then they are told.
      if (res.status === 409 && typeof data.bookings === "number") {
        const yes = await ask({
          title: t("vn.cancelAffectedTitle"),
          body: (
            <>
              <p>{t.err(data)}</p>
              <p className="mt-2">{t("vn.cancelAffectedConfirm")}</p>
            </>
          ),
          confirmLabel: t("vn.cancelAffectedGo"),
          cancelLabel: t("c.neverMind"),
          tone: "danger",
        });
        if (!yes) return;
        res = await fetch(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...(body as object), cancelAffected: true }),
        });
        data = await readJson(res);
      }
      if (!res.ok) throw new Error(t.err(data, t("vn.requestFailed")));
      const left = (data.left ?? []) as { ref: string }[];
      if (okMessage) {
        const said =
          (data.cancelled ? `${okMessage} ${t("vn.cancelledTold", { n: data.cancelled })}` : okMessage) +
          (left.length > 0 ? ` ${t("cf1.left", { codes: left.map((l) => l.ref).join(", ") })}` : "");
        onNotice(said);
        announce(said);
      }
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : t("vn.requestFailed"));
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      {confirmDialog}
      <p className="text-sm font-semibold">{venue.name}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {closures.length === 0 && (
          <span className="text-xs text-slate-500">{t("vn.noClosures")}</span>
        )}
        {closures.map((c) => (
          <span
            key={c.date}
            className="inline-flex items-center gap-2 rounded-full bg-amber-50 px-3 py-1 text-xs text-amber-800"
          >
            {/* The day as staff screens write a date ("Thu, 10 Dec 2026"), not the stored 2026-12-10. */}
            {longDate(c.date, t.locale, true)}
            {c.reason ? ` · ${c.reason}` : ""}
            <button
              onClick={() =>
                send(
                  `/api/admin/venues/${venue.id}/closures?date=${c.date}`,
                  "DELETE",
                  undefined,
                  t("vn.reopened", { date: longDate(c.date, t.locale, true) })
                )
              }
              aria-label={t("vn.reopenDay", { date: longDate(c.date, t.locale, true) })}
              className="font-semibold text-amber-700 underline hover:text-amber-900"
            >
              {t("vn.reopen")}
            </button>
          </span>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="flex flex-col text-xs font-medium text-fg-muted">
          {t("c.date")}
          <input
            type="date"
            min={todayLocal()}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="mt-1 rounded-md border border-slate-200 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none"
          />
          <StaffDateWords value={date} />
        </label>
        <label className="flex flex-col text-xs font-medium text-fg-muted">
          {t("vn.reasonOptional")}
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t("vn.reasonExample")}
            className="mt-1 w-56 rounded-md border border-slate-200 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none"
          />
        </label>
        <button
          disabled={!date}
          onClick={() =>
            send(
              `/api/admin/venues/${venue.id}/closures`,
              "POST",
              { date, reason },
              t("vn.closed", { date: longDate(date, t.locale, true) })
            ).then(() => {
              setDate("");
              setReason("");
            })
          }
          className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-30"
        >
          {t("vn.closeDay")}
        </button>
        <OutcomeBeside outcome={outcome} at={`closures-${venue.id}`} className="self-center" />
      </div>
    </div>
  );
}

function VenueRow({
  venue,
  onSave,
  outcome,
  isOwner,
  onRefresh,
}: {
  venue: ManagedVenue;
  /** The tab's outcome: a save of these details, or of the pin, is shown beside its own button. */
  outcome: Outcome;
  isOwner: boolean;
  /** Read the venues again (a close-down changed one). */
  onRefresh: () => void;
  onSave: (
    url: string,
    method: string,
    body: unknown,
    okMessage: string,
    after?: () => void,
    at?: string
  ) => Promise<void>;
}) {
  const t = useStaffT();
  // The location tools read and look up through manager-only routes, so the desk is not shown them (nothing to read there it lacks).
  const managesDetails = useStaffMay()("venueDetails");
  const dayNames = [t("vn.sunday"), t("vn.monday"), t("vn.tuesday"), t("vn.wednesday"), t("vn.thursday"), t("vn.friday"), t("vn.saturday")];
  const [fields, setFields] = useState({
    name: venue.name,
    area: venue.area,
    address: venue.address,
    phone: venue.phone,
    cancelCutoffHours: venue.cancelCutoffHours,
    openMin: venue.openMin,
    closeMin: venue.closeMin,
    weekHours: (venue.weekHours ?? null) as WeekHours | null,
    staffedFromMin: venue.staffedFromMin,
    staffedToMin: venue.staffedToMin,
    partlyUnstaffed: venue.partlyUnstaffed ?? "code",
    emergencyPhone: venue.emergencyPhone ?? "",
    emergencyInfo: venue.emergencyInfo ?? "",
    phoneWhatsapp: venue.phoneWhatsapp === true,
    paymentNote: venue.paymentNote ?? "",
  });
  const dirty =
    fields.name !== venue.name ||
    fields.area !== venue.area ||
    fields.address !== venue.address ||
    fields.phone !== venue.phone ||
    fields.cancelCutoffHours !== venue.cancelCutoffHours ||
    fields.openMin !== venue.openMin ||
    fields.closeMin !== venue.closeMin ||
    JSON.stringify(fields.weekHours) !== JSON.stringify(venue.weekHours ?? null) ||
    fields.staffedFromMin !== venue.staffedFromMin ||
    fields.staffedToMin !== venue.staffedToMin ||
    fields.partlyUnstaffed !== (venue.partlyUnstaffed ?? "code") ||
    fields.emergencyPhone !== (venue.emergencyPhone ?? "") ||
    fields.emergencyInfo !== (venue.emergencyInfo ?? "") ||
    fields.phoneWhatsapp !== (venue.phoneWhatsapp === true) ||
    fields.paymentNote !== (venue.paymentNote ?? "");
  // Edits not yet saved: asked about before a change of tab or a reload throws them away (./unsaved.tsx).
  useUnsaved(dirty);

  // null on both ends is the default and means somebody is always here.
  const mode = staffedMode(fields);
  const alwaysStaffed = mode === "always";
  const neverStaffed = mode === "never";

  const inputClass =
    "rounded-md border border-slate-200 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none";

  return (
    <div id={`venue-details-${venue.id}`} className="flex scroll-mt-4 flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      {/* The venue's name, where the owner's jump list lands; then its parts, each under its heading (EO2). */}
      <h3 id={partId("top", venue.id)} tabIndex={-1} className="w-full scroll-mt-24 text-base font-semibold text-slate-900">
        {venue.name}
      </h3>
      <PartHead id={partId("details", venue.id)} title={t("vn.part.details")} />
      {/* Front desk sees the venue's details and settings, and a manager changes them (lib/roles.ts). */}
      <ManagerChangesNote may="venueDetails" />
      <ManagerOnly may="venueDetails" note={false} className="flex flex-wrap items-end gap-2">
      <label className="flex flex-col text-xs font-medium text-fg-muted">
        {t("c.name")}
        <input
          value={fields.name}
          onChange={(e) => setFields({ ...fields, name: e.target.value })}
          className={`mt-1 w-52 ${inputClass}`}
        />
      </label>
      <label className="flex flex-col text-xs font-medium text-fg-muted">
        {t("vn.area")}
        <input
          value={fields.area}
          onChange={(e) => setFields({ ...fields, area: e.target.value })}
          className={`mt-1 w-36 ${inputClass}`}
        />
      </label>
      <label className="flex flex-col text-xs font-medium text-fg-muted">
        {t("vn.address")}
        <input
          value={fields.address}
          onChange={(e) => setFields({ ...fields, address: e.target.value })}
          className={`mt-1 w-72 ${inputClass}`}
        />
      </label>
      <label className="flex flex-col text-xs font-medium text-fg-muted">
        {t("c.phone")}
        <input
          type="tel"
          inputMode="tel"
          value={fields.phone}
          onChange={(e) => setFields({ ...fields, phone: e.target.value })}
          className={`mt-1 w-36 ${inputClass}`}
        />
      </label>
      <label className="flex items-center gap-1.5 self-end pb-1.5 text-xs text-slate-600" title={t("q8b.vn.phoneWhatsappHelp")}>
        <input
          type="checkbox"
          checked={fields.phoneWhatsapp}
          onChange={(e) => setFields({ ...fields, phoneWhatsapp: e.target.checked })}
          className="accent-brand-600"
        />
        {t("q8b.vn.phoneWhatsapp")}
      </label>
      {/* Where the set-up checklist's hours step lands (SetupChecklist.tsx). */}
      <label id={`venue-hours-${venue.id}`} className="flex flex-col text-xs font-medium text-fg-muted">
        {t("vn.opens")}
        <ClockField
          label={t("vn.opens")}
          value={fields.openMin}
          onChange={(m) => setFields({ ...fields, openMin: m })}
          className={`mt-1 w-28 ${inputClass}`}
        />
      </label>
      <label className="flex flex-col text-xs font-medium text-fg-muted">
        {t("vn.closes")}
        <ClockField
          label={t("vn.closes")}
          value={fields.closeMin}
          after={fields.openMin}
          onChange={(m) => setFields({ ...fields, closeMin: m })}
          className={`mt-1 w-28 ${inputClass}`}
        />
      </label>
      <details className="w-full text-xs text-slate-600" open={fields.weekHours !== null}>
        <summary className="cursor-pointer font-medium text-slate-500">{t("vn.differentHours")}</summary>
        <p className="mt-1 text-slate-500">{t("vn.weekHoursIntro")}</p>
        <div className="mt-2 grid gap-1 sm:grid-cols-2">
          {[1, 2, 3, 4, 5, 6, 0].map((day) => {
            const d = fields.weekHours?.[day] ?? null;
            const setDay = (value: DayHours) => {
              const week = [...(fields.weekHours ?? Array(7).fill(null))] as WeekHours;
              week[day] = value;
              setFields({ ...fields, weekHours: week.every((x) => x === null) ? null : week });
            };
            return (
              <div key={day} className="flex flex-wrap items-center gap-1.5">
                <span className="w-24 font-medium">{dayNames[day]}</span>
                <select
                  aria-label={t("vn.dayHours", { day: dayNames[day] })}
                  value={d === null ? "usual" : d === "closed" ? "closed" : "own"}
                  onChange={(e) =>
                    setDay(e.target.value === "usual" ? null : e.target.value === "closed" ? "closed" : { open: fields.openMin, close: fields.closeMin })
                  }
                  className={inputClass}
                >
                  <option value="usual">{t("vn.usualHours")}</option>
                  <option value="own">{t("vn.ownHours")}</option>
                  <option value="closed">{t("vn.closedEveryWeek")}</option>
                </select>
                {d !== null && d !== "closed" && (
                  <>
                    <ClockField
                      label={t("vn.dayOpens", { day: dayNames[day] })}
                      value={d.open}
                      onChange={(m) => setDay({ open: m, close: Math.max(d.close, m + 1) })}
                      className={inputClass}
                    />
                    {t("vn.to")}
                    <ClockField
                      label={t("vn.dayCloses", { day: dayNames[day] })}
                      value={d.close}
                      after={d.open}
                      onChange={(m) => setDay({ open: d.open, close: m })}
                      className={inputClass}
                    />
                  </>
                )}
              </div>
            );
          })}
        </div>
      </details>
      <p className="w-full text-xs text-slate-500">{t("r9b.todayNote")}</p>
      <HoursFromDate venueId={venue.id} current={{ openMin: venue.openMin, closeMin: venue.closeMin, weekHours: venue.weekHours ?? null }} />
      <label className="flex flex-col text-xs font-medium text-fg-muted">
        {t("vn.cutoff")}
        <input
          type="number"
          min={0}
          max={72}
          value={fields.cancelCutoffHours}
          onChange={(e) =>
            setFields({ ...fields, cancelCutoffHours: Number(e.target.value) })
          }
          title={t("vn.cutoffHelp")}
          className={`mt-1 w-24 ${inputClass}`}
        />
      </label>
      {/* How customers who pay at the counter pay the venue, in its own words (migration 0615): to the venue directly. */}
      <label id={`venue-payment-note-${venue.id}`} className="flex w-full flex-col text-xs font-medium text-fg-muted">
        {t("vn.paymentNote")}
        <textarea
          value={fields.paymentNote}
          maxLength={MAX_PAYMENT_NOTE}
          rows={2}
          onChange={(e) => setFields({ ...fields, paymentNote: e.target.value })}
          placeholder={t("vn.paymentNoteExample")}
          aria-describedby={`venue-payment-note-help-${venue.id}`}
          className={`mt-1 w-full max-w-xl ${inputClass}`}
        />
        <span id={`venue-payment-note-help-${venue.id}`} className="mt-1 font-normal text-slate-500">{t("vn.paymentNoteHelp")}</span>
      </label>
      <div id={`venue-counter-${venue.id}`} className="w-full scroll-mt-4 border-t border-slate-100 pt-3">
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <p className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              {t("vn.counter")}
              <HelpTip place="venues.unattended" venueId={venue.id} />
            </p>
            <p className="text-xs text-slate-500">{t("vn.counterIntro")}</p>
          </div>
          <StaffedHoursEditor
            value={{ staffedFromMin: fields.staffedFromMin, staffedToMin: fields.staffedToMin, partlyUnstaffed: fields.partlyUnstaffed }}
            openMin={fields.openMin}
            closeMin={fields.closeMin}
            onChange={(next) => setFields({ ...fields, ...next })}
            inputClass={inputClass}
          />
        </div>

        {!alwaysStaffed && !neverStaffed && (
          <PartlyUnstaffedField
            value={fields.partlyUnstaffed}
            onChange={(partlyUnstaffed) => setFields({ ...fields, partlyUnstaffed })}
            inputClass={inputClass}
          />
        )}

        {!alwaysStaffed && (
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="flex flex-col text-xs font-medium text-fg-muted">
              {t("vn.emergencyPhone")}
              <input
                type="tel"
                inputMode="tel"
                value={fields.emergencyPhone}
                onChange={(e) => setFields({ ...fields, emergencyPhone: e.target.value })}
                placeholder={`+${region().phone.countryCode} ${region().phone.example.replace(/^0/, "")}`}
                title={t("vn.emergencyPhoneHelp")}
                className={`mt-1 w-40 ${inputClass}`}
              />
            </label>
            <label className="flex flex-1 flex-col text-xs font-medium text-fg-muted">
              {t("vn.emergencyInfo")}
              <input
                value={fields.emergencyInfo}
                maxLength={MAX_EMERGENCY_INFO}
                onChange={(e) => setFields({ ...fields, emergencyInfo: e.target.value })}
                placeholder={t("vn.emergencyInfoExample")}
                className={`mt-1 w-full min-w-[16rem] ${inputClass}`}
              />
            </label>
          </div>
        )}
      </div>

      <span className="text-xs text-slate-500">{t("vn.courts", { n: venue.courts.length })}</span>
      <button
        disabled={!dirty}
        onClick={() => onSave(`/api/admin/venues/${venue.id}`, "PATCH", fields, t("vn.saved", { name: fields.name }), undefined, `details-${venue.id}`)}
        className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-30"
      >
        {t("c.save")}
      </button>
      <UnsavedNote when={dirty} />
      <OutcomeBeside outcome={outcome} at={`details-${venue.id}`} />
      </ManagerOnly>
      <PartHead id={partId("location", venue.id)} title={t("vn.part.location")} />
      <ManagerOnly may="venueDetails" note={false} className="flex flex-wrap items-end gap-2">
      <VenueStanding venue={venue} isOwner={isOwner} onSave={onSave} outcome={outcome} onRefresh={onRefresh} />
      <LocationAttribution source={venue.independentLocation} />
      {managesDetails && (
        <>
          <VenueGoogleLocationEditor key={venue.id} venue={venue} isOwner={isOwner} onRefresh={onRefresh} />
          <IndependentLocationEnrichment key={venue.id + ":enrichment"} venue={venue} onRefresh={onRefresh} />
          <VenueAddressDetailsEditor key={JSON.stringify([venue.id, venue.address, venue.area, venue.addressDetails])} venue={venue} onRefresh={onRefresh} />
        </>
      )}
      </ManagerOnly>
      {/* These open to be read, by front desk too: each is read-only inside for the desk (its own ManagerOnly). */}
      <PartHead id={partId("offer", venue.id)} title={t("vn.part.offer")} />
      <FacilitiesEditor key={venue.amenities.join(",")} venue={venue} onSave={onSave} />
      <VenueArrivalEditor key={JSON.stringify(venue.arrival)} venue={venue} onSave={onSave} />
      <PhotosEditor venue={venue} />
      <AddonsEditor venue={venue} />
      <PartHead id={partId("messages", venue.id)} title={t("vn.part.messages")} />
      <div id={`venue-messages-${venue.id}`} className="w-full scroll-mt-4">
        <WhatsAppEditor venueId={venue.id} isOwner={isOwner} />
      </div>
      <MessagePreviewPanel venueId={venue.id} />
      <PartHead id={partId("access", venue.id)} title={t("vn.part.access")} />
      <AccessEditor venueId={venue.id} />
      <div id={`venue-import-${venue.id}`} className="w-full scroll-mt-4">
        <CustomerImport venueId={venue.id} />
      </div>
      <PartHead id={partId("rules", venue.id)} title={t("vn.part.rules")} />
      <HouseRulesEditor venueId={venue.id} />
      <PolicyOverridesEditor venueId={venue.id} />
      <WaiverEditor venueId={venue.id} />
      <ManagerOnly may="cancelPolicy" note={false} className="w-full"><div id={`venue-cancel-policy-${venue.id}`} className="w-full scroll-mt-4"><CancelPolicyEditor venueId={venue.id} /></div></ManagerOnly>
      <PartHead id={partId("settings", venue.id)} title={t("vn.part.settings")} />
      <ManagerOnly may="bookingAlerts" note={false} className="w-full"><BookingAlertsEditor venueId={venue.id} /></ManagerOnly>
      <NoticesEditor
        venueId={venue.id}
        intro={t("vn.noticeIntro")}
      />
      {/* What most venues never need, folded; opened by itself where one of them is already set (B321). */}
      <AdvancedSettings venueId={venue.id}>
        <ManagerOnly may="calendarFeed" note={false} className="w-full"><CalendarFeedEditor venueId={venue.id} /></ManagerOnly>
        <ManagerOnly may="venueTax" note={false} className="w-full"><TaxEditor venueId={venue.id} /></ManagerOnly>
        <ManagerOnly may="timeZone" note={false} className="w-full"><TimeZoneEditor venueId={venue.id} /></ManagerOnly>
      </AdvancedSettings>
    </div>
  );
}

/**
 * Where the venue is on the map, whether customers can see it, and — for the
 * platform owner — suspending it.
 */
function VenueStanding({
  venue,
  isOwner,
  onSave,
  outcome,
  onRefresh,
}: {
  venue: ManagedVenue;
  isOwner: boolean;
  onSave: (url: string, method: string, body: unknown, okMessage: string, after?: () => void, at?: string) => Promise<void>;
  outcome: Outcome;
  onRefresh: () => void;
}) {
  const t = useStaffT();
  const may = useStaffMay();
  // A venue not on the map yet opens with its map, since putting the pin in is what this part is for.
  const [moving, setMoving] = useState(venue.lat === null || venue.lng === null);
  // The go-live banner's "Pin the venue on the map" opens the map here (`openAndReveal`, ./reveal.ts).
  useOpenWhenAsked(`venue-pin-${venue.id}`, () => setMoving(true));
  // A close-down (ADR 0093): the owner's to start and settle; a manager's to read and ask for. Not the front desk's.
  const [closeDown, setCloseDown] = useState(false);
  const [askDialog, askText] = useAskText();
  // Giving time asks the date, then why: the second in its own dialog, so it opens empty.
  const [askWhyDialog, askWhy] = useAskText();
  const [pin, setPin] = useState<MapPoint | null>(venue.lat !== null && venue.lng !== null ? { lat: venue.lat, lng: venue.lng } : null);
  const state =
    venue.publishedAt === null
      ? { text: t("vn.draft"), tone: "bg-slate-100 text-slate-700" }
      : venue.suspendedAt === null
        ? { text: t("vn.live"), tone: "bg-emerald-50 text-emerald-700" }
        : venue.suspendedBy === "owner"
          ? {
              // Which kind (ADR 0105): for security the doors let nobody in; otherwise what customers hold still lets them in.
              text: t(venue.suspensionKind === "security" ? "vn.suspendedSecurity" : "vn.suspended", { reason: venue.suspendedReason ?? t("vn.byOwner") }),
              tone: "bg-red-50 text-red-700",
            }
          : { text: t("vn.overdue"), tone: "bg-red-50 text-red-700" };
  const pinText = venuePinText(t);

  async function suspend(kind: "administrative" | "security" = "administrative") {
    const reason = await askText({
      title: t(kind === "security" ? "vn.suspendSecurityPrompt" : "vn.suspendPrompt", { name: venue.name }),
      body: t(kind === "security" ? "vn.suspendSecurityBody" : "vn.suspendBody"),
      label: t("vn.suspendWhy"),
      required: true,
      multiline: true,
      confirmLabel: t("vn.suspend"),
      cancelLabel: t("c.cancel"),
      tone: "danger",
    });
    if (!reason) return;
    await onSave("/api/admin/suspensions", "POST", { venueId: venue.id, action: "suspend", reason, kind }, t("vn.isSuspended", { name: venue.name }));
  }

  // A venue held for an unpaid invoice is put back by giving the invoice time (a date and a reason, kept in the activity log): never
  // by marking it paid when it was not.
  async function giveTime() {
    const title = t("fx11.vn.timeTitle", { name: venue.name });
    const until = await askText({ title, body: t("fx11.vn.timeBody", { name: venue.name }), label: t("fx11.vn.timeDate", { name: venue.name }), required: true, inputType: "date", describeValue: (v) => <StaffDateWords value={v} />, confirmLabel: t("fx11.vn.timeNext"), cancelLabel: t("c.cancel") });
    if (!until || !until.trim()) return;
    const reason = await askWhy({ title, label: t("fx11.vn.timeReason"), required: true, multiline: true, confirmLabel: t("fx11.vn.giveTime"), cancelLabel: t("c.cancel") });
    if (!reason || !reason.trim()) return;
    await onSave("/api/admin/suspensions", "POST", { venueId: venue.id, action: "lift", graceUntil: until.trim(), reason: reason.trim() }, t("fx11.vn.timeGiven", { name: venue.name }));
  }

  return (
    <div className="w-full space-y-2 border-t border-slate-100 pt-2 text-sm">
      {askDialog}
      {askWhyDialog}
      <div className="flex flex-wrap items-center gap-3">
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${state.tone}`}>{state.text}</span>
        <span className="text-xs text-slate-500">
          {pin ? t("vn.pinnedAt", { lat: pin.lat.toFixed(5), lng: pin.lng.toFixed(5) }) : t("vn.notOnMap")}
        </span>
        <button
          type="button"
          onClick={() => setMoving(!moving)}
          aria-expanded={moving}
          className={`rounded-md border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 ${STAFF_TAP}`}
        >
          {moving ? t("vn.closeMap") : pin ? t("vn.movePin") : t("vn.pinIt")}
        </button>
        {venue.closedMarkedAt ? (
          <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700">{t("vcd.closedChip")}</span>
        ) : venue.closedAt ? (
          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">{t("vcd.closingChip", { date: venue.closedAt })}</span>
        ) : venue.closeRequestedAt && isOwner ? (
          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">{t("vcd.requestChip")}</span>
        ) : null}
        {venue.publishedAt !== null && (isOwner || may("closeDown")) && (
          <button onClick={() => setCloseDown(!closeDown)} className="text-xs font-medium text-brand-700 underline">
            {t("vcd.button")}
          </button>
        )}
        {isOwner && venue.publishedAt !== null && (
          venue.suspendedBy === "owner" ? (
            <button
              onClick={() => onSave("/api/admin/suspensions", "POST", { venueId: venue.id, action: "lift" }, t("vn.isBack", { name: venue.name }))}
              className="text-xs font-medium text-brand-700 underline"
            >
              {t("vn.lift")}
            </button>
          ) : venue.suspendedAt !== null ? (
            <button onClick={giveTime} className="text-xs font-medium text-brand-700 underline">
              {t("fx11.vn.giveTime")}
            </button>
          ) : (
            <>
              <button onClick={() => void suspend()} className="text-xs font-medium text-red-700 underline">
                {t("vn.suspend")}
              </button>
              <button onClick={() => void suspend("security")} className="text-xs font-medium text-red-700 underline">
                {t("vn.suspendSecurity")}
              </button>
            </>
          )
        )}
      </div>
      {closeDown && <CloseDownPanel venueId={venue.id} venueName={venue.name} isOwner={isOwner} onChanged={onRefresh} />}
      {moving && (
        <div id={`venue-pin-${venue.id}`} className="max-w-xl scroll-mt-4">
          <PinPicker query={`${venue.address}, ${venue.area}`} pin={pin} onPin={setPin} text={pinText} />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              disabled={!pin}
              onClick={() => pin && onSave(`/api/admin/venues/${venue.id}`, "PATCH", pin, t("vn.pinMoved", { name: venue.name }), undefined, `pin-${venue.id}`)}
              className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-30"
            >
              {t("vn.savePin")}
            </button>
            <OutcomeBeside outcome={outcome} at={`pin-${venue.id}`} />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Backups, where the person responsible can see them.
 *
 * The schedule does the work; this exists so that "are we backed up?" has an
 * answer that is not "ssh in and look", and so somebody can take one by hand
 * before doing something they are not sure about.
 */
/** A command, typed as it is in every language. */
const BACKUP_COMMAND = "npm run backup";

/** A backup's "YYYY-MM-DD HH:MM" (the install's clock, from its name) with the time as the staff language writes it. */
function takenText(takenAt: string, locale: string): string {
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})$/.exec(takenAt);
  return m ? `${m[1]} ${minuteClock(Number(m[2]) * 60 + Number(m[3]), locale)}` : takenAt;
}

function BackupsPanel() {
  const t = useStaffT();
  const clock = useStaffClock();
  const HEALTH: Record<"ok" | "local_only" | "stale" | "paused" | "failing" | "none", string> = {
    ok: t("vn.healthOk"),
    local_only: t("vn.healthLocalOnly"),
    stale: t("vn.healthStale"),
    paused: t("vn.healthPaused"),
    failing: t("vn.healthFailing"),
    none: t("vn.healthNone"),
  };
  // What the storage address itself says about where the copies are.
  const endpointText = (e: { provider: string; region: string | null; country: string | null }) => {
    const provider = `${e.provider}${e.region && e.region !== "auto" ? ` ${e.region}` : ""}`;
    return e.country ? t("vn.addressNames", { provider, country: e.country }) : t("vn.addressNamesNoCountry", { provider });
  };
  const [state, setState] = useState<{
    backups: { name: string; bytes: number; takenAt: string; complete: boolean }[];
    directory: string;
    database: string;
    hoursSinceLast: number | null;
    offsite: {
      configured: boolean;
      destination: string | null;
      location?: string | null;
      endpointSays?: { provider: string; region: string | null; country: string | null } | null;
      paused?: string | null;
      pausedPhrase?: StaffText | null;
      lastCopied: { name: string; at: string; manifest?: boolean; encrypted?: boolean; signed?: boolean } | null;
      lastError: { at: string; error: string } | null;
    };
    health?: {
      state: "ok" | "local_only" | "stale" | "paused" | "failing" | "none";
      rpoHours: number;
      recoverableHours: number | null;
      offsite: "off" | "active" | "paused" | "failing";
      problems: string[];
      problemPhrases?: StaffText[];
    };
    schedule: { hour: number } | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useAnnounce(error);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/admin/backup", { cache: "no-store" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("vn.backupsReadFailed")));
      setState(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("vn.backupsReadFailed"));
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  async function takeOne() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/backup", { method: "POST" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("vn.backupFailed")));
      setNotice(
        t("vn.backupTaken", { name: data.file.name, kb: Math.round(data.file.bytes / 1024), bookings: data.bookings }) +
          (data.pruned.length > 0 ? ` ${t("vn.retired", { n: data.pruned.length })}` : "") +
          (data.offsite ? ` ${data.offsite.ok ? t("vn.copiedOffsite") : t("vn.offsiteCopyFailed")}` : "")
      );
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("vn.backupFailed"));
    } finally {
      setBusy(false);
    }
  }

  const stale = state !== null && (state.hoursSinceLast === null || state.hoursSinceLast > 48);

  return (
    <section>
      <h2 className="text-lg font-bold">{t("vn.backups")}</h2>
      <p className="mt-1 text-sm text-slate-500">{t("vn.backupsIntro")}</p>

      {error && (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      <div className="mt-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm">
            {state === null ? (
              <span className="text-slate-500">{t("c.loading")}</span>
            ) : state.hoursSinceLast === null ? (
              <span className="font-semibold text-red-700">{t("vn.neverBackedUp")}</span>
            ) : (
              <span className={stale ? "font-semibold text-red-700" : "text-slate-700"}>
                {t("vn.newestBackup", { n: Math.round(state.hoursSinceLast) })}
                {stale && ` ${t("vn.checkSchedule")}`}
              </span>
            )}
          </div>
          <button
            onClick={takeOne}
            disabled={busy}
            className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {busy ? t("vn.taking") : t("vn.backUpNow")}
          </button>
        </div>

        {state?.health && (
          <div
            data-testid="backup-health"
            className={`mt-3 rounded-lg px-3 py-2 text-sm ${
              state.health.state === "ok" ? "bg-emerald-50 text-emerald-800" : state.health.state === "local_only" ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-700"
            }`}
          >
            <strong>{HEALTH[state.health.state]}</strong>
            {state.health.recoverableHours !== null &&
              ` · ${t("vn.recoverable", { hours: Math.floor(state.health.recoverableHours), target: state.health.rpoHours })}`}
            {state.health.problems.length > 0 && (
              <ul className="mt-1 list-disc pl-5">
                {state.health.problems.map((p, i) => (
                  <li key={p}>{t.say(state.health!.problemPhrases?.[i], p)}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {state !== null && (
          <>
            <p className="mt-2 text-xs text-slate-500">
              <span className="font-mono">{state.database}</span> →{" "}
              <span className="font-mono">{state.directory}</span>
              {" · "}
              {state.schedule
                ? t("vn.scheduleAt", { time: formatHour(state.schedule.hour, t.locale) })
                : t("vn.scheduleOff", { command: BACKUP_COMMAND })}
            </p>
            <div
              className={`mt-3 rounded-lg px-3 py-2 text-sm ${
                !state.offsite.configured
                  ? "bg-amber-50 text-amber-900"
                  : state.offsite.paused ||
                      (state.offsite.lastError &&
                      (!state.offsite.lastCopied || state.offsite.lastError.at > state.offsite.lastCopied.at))
                    ? "bg-red-50 text-red-700"
                    : "bg-slate-50 text-slate-700"
              }`}
            >
              {!state.offsite.configured ? (
                <>
                  <strong>{t("vn.noOffsite")}</strong> {t("vn.sameDisk")} {t("vn.setOffsiteBefore")}{" "}
                  <span className="font-mono">OFFSITE_S3_*</span> {t("vn.setOffsiteAfter")}
                </>
              ) : (
                <>
                  {t("vn.offsiteTo")} <span className="font-mono text-xs">{state.offsite.destination}</span>
                  {state.offsite.location ? ` ${t("vn.dataKeptIn", { location: state.offsite.location })}` : ""}
                  {state.offsite.endpointSays && ` · ${endpointText(state.offsite.endpointSays)}`}
                  {state.offsite.lastCopied ? (
                    <>
                      {" "}
                      {t("vn.lastCopy")} <span className="font-mono text-xs">{state.offsite.lastCopied.name}</span>{" "}
                      {t("vn.lastCopyAt", { date: clock.day(state.offsite.lastCopied.at), time: clock.time(state.offsite.lastCopied.at) })}
                      {state.offsite.lastCopied.manifest ? t("vn.withManifest") : t("vn.noManifest")}
                      {state.offsite.lastCopied.encrypted ? t("vn.encrypted") : t("vn.notEncrypted")}
                      {state.offsite.lastCopied.signed ? t("vn.signed") : ""}
                    </>
                  ) : (
                    ` ${t("vn.nothingCopied")}`
                  )}
                  {state.offsite.paused && <div className="mt-1 font-semibold">{t("vn.offsitePaused", { reason: t.say(state.offsite.pausedPhrase, state.offsite.paused) })}</div>}
                  {!state.offsite.paused &&
                    state.offsite.lastError &&
                    (!state.offsite.lastCopied || state.offsite.lastError.at > state.offsite.lastCopied.at) && (
                      <div className="mt-1 font-semibold">{t("vn.lastCopyFailed", { error: state.offsite.lastError.error })}</div>
                    )}
                </>
              )}
            </div>
            {state.backups.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                {t("vn.nothingYet")} {t("vn.scheduleBefore")} <span className="font-mono">{BACKUP_COMMAND}</span>{" "}
                {t("vn.scheduleAfter")}
              </p>
            ) : (
              <ScrollRegion label={t("vn.backups")} className="mt-3">
                <table className="w-full min-w-[420px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                      {[t("vn.colTaken"), t("vn.colFile"), t("vn.colSize"), t("vn.colSet")].map((h) => (
                        <th key={h} className="px-3 py-2 font-semibold">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {state.backups.map((b) => (
                      <tr key={b.name} className="border-b border-slate-100 last:border-0">
                        <td className="whitespace-nowrap px-3 py-2">{takenText(b.takenAt, t.locale)}</td>
                        <td className="px-3 py-2 font-mono text-xs">{b.name}</td>
                        <td className="whitespace-nowrap px-3 py-2">
                          {Math.round(b.bytes / 1024)} KB
                        </td>
                        <td className={`whitespace-nowrap px-3 py-2 text-xs ${b.complete ? "text-emerald-700" : "text-amber-700"}`}>
                          {b.complete ? t("vn.whole") : t("vn.partMissing")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollRegion>
            )}
          </>
        )}
      </div>
    </section>
  );
}

/**
 * Housekeeping, where the person answerable for it can see it.
 *
 * Keeping a customer's phone number for ever is a decision, whether or not
 * anybody made it on purpose. This shows what the policy is, what it is about
 * to remove, and when it last ran.
 */
function RetentionPanel() {
  const t = useStaffT();
  const clock = useStaffClock();
  const [state, setState] = useState<{
    due: { what: string; whatPhrase?: StaffText; days: number; years?: number; action: string; affected: number }[];
    lastRun: string | null;
    einvoice?: EInvoiceRetention;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useAnnounce(error);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/admin/retention", { cache: "no-store" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("vn.retentionReadFailed")));
      setState(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("vn.retentionReadFailed"));
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  async function runNow() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/retention", { method: "POST" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("vn.housekeepingFailed")));
      setNotice(data.total === 0 ? t("vn.nothingOld") : t("vn.recordsRemoved", { n: data.total }));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("vn.housekeepingFailed"));
    } finally {
      setBusy(false);
    }
  }

  const due = state?.due.reduce((n, l) => n + l.affected, 0) ?? 0;

  return (
    <section>
      <h2 className="text-lg font-bold">{t("vn.retention")}</h2>
      <p className="mt-1 text-sm text-slate-500">{t("vn.retentionIntro")}</p>

      {error && (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      <div className="mt-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-slate-700">
            {state === null ? t("c.loading") : due === 0 ? t("vn.nothingDue") : t("vn.recordsDue", { n: due })}
            {state?.lastRun && (
              <span className="text-slate-500">
                {" "}
                {t("vn.lastRun", { time: clock.time(state.lastRun) })}
              </span>
            )}
          </div>
          <button
            onClick={runNow}
            disabled={busy}
            className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            {busy ? t("vn.running") : t("vn.runNow")}
          </button>
        </div>

        {state !== null && (
          <ScrollRegion label={t("vn.retention")} className="mt-3">
            <table className="w-full min-w-[440px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  {[t("vn.colWhat"), t("vn.colKeptFor"), t("vn.colThen"), t("vn.colDue")].map((h) => (
                    <th key={h} className="px-3 py-2 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {state.due.map((line) => (
                  <tr key={line.what} className="border-b border-slate-100 last:border-0">
                    <td className="px-3 py-2">{t.say(line.whatPhrase, line.what)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600">
                      {line.years ? t("ei8.ret.yearsKept", { n: line.years }) : line.days === 0 ? t("vn.untilExpire") : t("vn.daysKept", { n: line.days })}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{t.known(`srv.ret.action.${line.action}`) ?? line.action}</td>
                    <td className="px-3 py-2 font-medium tabular-nums">
                      {line.affected === 0 ? "—" : line.affected}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}

        <p className="mt-3 text-xs text-slate-500">{t("vn.neverDeleted")}</p>
      </div>
      {state?.einvoice && <EInvoiceRetentionCard retention={state.einvoice} onSaved={load} />}
    </section>
  );
}

/**
 * How long e-invoice records are kept (lib/einvoice-retention.ts): the
 * install's statutory period, provisional until the platform owner records
 * a review; less than the floor only with a review given with it.
 */
function EInvoiceRetentionCard({ retention, onSaved }: { retention: EInvoiceRetention; onSaved: () => void }) {
  const t = useStaffT();
  const [years, setYears] = useState(String(retention.years));
  const [review, setReview] = useState({ reviewerName: "", reviewerRole: "", firm: "", reviewedOn: "", adviceReference: "", basis: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const below = Number(years) < retention.floor;

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/retention", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("ei8.ret.failed")));
      setMessage({ ok: true, text: t("ei8.ret.saved") });
      onSaved();
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : t("ei8.ret.failed") });
    } finally {
      setBusy(false);
    }
  }

  const field = (key: keyof typeof review, label: string, type = "text") => (
    <label key={key} className="block text-xs text-slate-600">
      {label}
      <input
        type={type}
        value={review[key]}
        onChange={(e) => setReview({ ...review, [key]: e.target.value })}
        className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
      />
    </label>
  );

  return (
    <div className="mt-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h3 className="font-semibold">{t("ei8.ret.title")}</h3>
      <p className="mt-1 text-sm text-slate-700">{t("ei8.ret.years", { n: retention.years })}</p>
      <p className="mt-1 text-xs text-slate-500">{t("ei8.ret.intro")}</p>
      <p className={`mt-2 text-xs ${retention.provisional ? "text-amber-700" : "text-slate-600"}`}>
        {retention.review
          ? t("ei8.ret.reviewed", {
              jurisdiction: retention.review.jurisdiction,
              name: retention.review.reviewerName,
              role: retention.review.reviewerRole,
              firm: retention.review.firm,
              date: retention.review.reviewedOn,
            })
          : t("ei8.ret.provisional")}
      </p>
      {message && <p className={`mt-2 text-sm ${message.ok ? "text-emerald-700" : "text-red-700"}`}>{message.text}</p>}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-xs text-slate-600">
          {t("ei8.ret.yearsLabel")}
          <input
            type="number"
            min={retention.bounds[0]}
            max={retention.bounds[1]}
            value={years}
            onChange={(e) => setYears(e.target.value)}
            className="mt-1 block w-24 rounded-md border border-slate-300 px-2 py-1 text-sm"
          />
        </label>
        <button
          type="button"
          disabled={busy || Number(years) === retention.years}
          onClick={() => void send({ action: "einvoice-years", years: Number(years), ...(below ? { review } : {}) })}
          className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
        >
          {t("ei8.ret.save")}
        </button>
      </div>
      {below && <p className="mt-2 text-xs text-amber-700">{t("ei8.ret.belowFloor", { floor: retention.floor })}</p>}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {field("reviewerName", t("ei8.ret.reviewerName"))}
        {field("reviewerRole", t("ei8.ret.reviewerRole"))}
        {field("firm", t("ei8.ret.firm"))}
        {field("reviewedOn", t("ei8.ret.reviewedOn"), "date")}
        {field("adviceReference", t("ei8.ret.adviceReference"))}
        {field("basis", t("ei8.ret.basis"))}
      </div>
      {!below && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void send({ action: "einvoice-review", jurisdiction: "MY", ...review })}
          className="mt-2 text-xs font-medium text-brand-700 hover:underline disabled:opacity-50"
        >
          {t("ei8.ret.recordReview")}
        </button>
      )}
    </div>
  );
}
