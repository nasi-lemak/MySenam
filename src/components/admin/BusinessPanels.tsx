"use client";

import { readJson } from "@/lib/read-response";
import { useCallback, useEffect, useState } from "react";
import type { Admin } from "@/lib/admin-auth";
import type { MapPoint } from "@/components/PinMap";
import { ReverseVenueAddress } from "@/components/ReverseVenueAddress";
import { LocationLater, RestoreManualLocation } from "@/components/ManualLocationRecovery";
import { manualLocationSnapshot, sameLocationEvidence, type ManualLocationSnapshot } from "@/lib/manual-location-recovery";
import { LocationAttribution } from "@/components/LocationAttribution";
import type { IndependentLocation } from "@/lib/independent-location";
import PinPicker, { type PinPickerText } from "@/components/PinPicker";
import { GoogleLocationChoice } from "./GoogleLocationChoice";
import { AddressDetailsFields } from "@/components/AddressDetailsFields";
import type { AddressDetails } from "@/lib/venue-address";
import type { StaffT } from "@/lib/staff-i18n";
import type { ManagedVenue } from "./shared";
import { useStaffT } from "./StaffLanguage";
import { useAskText, useConfirm } from "@/components/ui/ConfirmDialog";
import { useAnnounce } from "./useAnnounce";
import { announce } from "@/components/ui/Announcer";

const input = "rounded-md border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900 focus:border-brand-500 focus:outline-none";
const label = "flex flex-col text-xs font-medium text-fg-muted";

const pinText = (t: StaffT): PinPickerText => ({
  label: t("biz.pin.label"),
  hint: t("biz.pin.hint"),
  find: t("biz.pin.find"),
  useLocation: t("biz.pin.useLocation"),
  looking: t("biz.pin.looking"),
  found: t("biz.pin.found"),
  notFound: t("biz.pin.notFound"),
  pinned: t("biz.pin.pinned"),
  locationFailed: t("biz.pin.locationFailed"),
  noLookup: t("vn.pinNoLookup"),
});

/**
 * Remove a branch still being set up (ADR 0118, `DELETE /api/admin/branches`), asked first in the site's own dialog
 * naming it: the business's manager's from its branch requests, the platform owner's from the businesses list. Null
 * when not confirmed; otherwise what to say.
 */
async function removeBranch(
  venueId: number,
  name: string,
  t: StaffT,
  askConfirm: ReturnType<typeof useConfirm>[1]
): Promise<{ notice: string } | { error: string } | null> {
  const go = await askConfirm({
    title: t("biz.rm.title", { name }),
    body: t("biz.rm.body", { name }),
    confirmLabel: t("biz.rm.remove"),
    cancelLabel: t("c.neverMind"),
    tone: "danger",
  });
  if (!go) return null;
  const res = await fetch(`/api/admin/branches?venueId=${venueId}`, { method: "DELETE" });
  const data = await readJson(res);
  if (res.ok) return { notice: t("biz.rm.removed", { name }) };
  if (data.code === "BRANCH_HOLDS") {
    const holds = Object.entries((data.holds ?? {}) as Record<string, number>)
      .map(([kind, n]) => t(`biz.rm.hold.${kind}` as "biz.rm.hold.bookings", { n }))
      .join(", ");
    return { error: t("biz.rm.holds", { name, holds }) };
  }
  if (data.code === "BRANCH_LIVE") return { error: t("biz.rm.live", { name }) };
  if (data.code === "BRANCH_ONLY_ONE") return { error: t("biz.rm.onlyOne", { name }) };
  return { error: t.err(data, t("biz.doFailed")) };
}

interface BranchRequest {
  id: number;
  /** The branch it is for: a draft one may be removed (lib/branch-removal.ts). */
  venueId: number | null;
  businessName: string;
  area: string;
  status: "draft" | "pending" | "approved" | "rejected";
  reason: string | null;
  createdAt: string;
}

/**
 * A business manager adding another branch. It is theirs to set up at once,
 * as a draft, and goes live like the first one did: sent from its banner on
 * the dashboard, and approved by the platform owner — or on its own, where
 * the install allows that and its pin and address agree. It may start from
 * one of the business's branches' set-up (lib/branch-copy.ts).
 */
export function BranchRequestPanel({
  businessName,
  branches = [],
  onChange,
}: {
  businessName: string;
  /** The business's branches this manager sees, to start a new one from. */
  branches?: { id: number; name: string }[];
  onChange: () => void;
}) {
  const t = useStaffT();
  const [requests, setRequests] = useState<BranchRequest[]>([]);
  const [form, setForm] = useState({ name: "", area: "", address: "", phone: "", message: "" });
  const [copyFrom, setCopyFrom] = useState("");
  const [addressDetails, setAddressDetails] = useState<AddressDetails>({});
  const [pin, setPin] = useState<MapPoint | null>(null);
  const [pinVersion, setPinVersion] = useState(0);
  const [reverseEnabled, setReverseEnabled] = useState(false);
  const [lookupExpired, setLookupExpired] = useState(false);
  const [locationLater, setLocationLater] = useState(false);
  const [manualSnapshot, setManualSnapshot] = useState<ManualLocationSnapshot | null>(null);
  const [sourceMismatch, setSourceMismatch] = useState(false);
  const [reverseMatch, setReverseMatch] = useState<{ location: IndependentLocation; token: string } | null>(null);
  const [googlePlaceId, setGooglePlaceId] = useState<string | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDialog, askConfirm] = useConfirm();
  useAnnounce(error);
  useAnnounce(notice);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/branches", { cache: "no-store" });
    if (res.ok) { const data = await readJson(res); setRequests(data.requests); setGoogleEnabled(data.googleDiscovery === true); setReverseEnabled(data.reverseEnabled === true); }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  /** Remove a branch still being set up that sold nothing (ADR 0118), after the site's own dialog naming it. */
  async function removeDraft(r: BranchRequest) {
    if (r.venueId === null) return;
    setError(null);
    setNotice(null);
    const said = await removeBranch(r.venueId, r.businessName, t, askConfirm);
    if (said === null) return;
    if ("error" in said) return setError(said.error);
    setNotice(said.notice);
    await load();
    onChange();
  }

  function restoreOriginal() {
    if (!manualSnapshot) return;
    setForm(old => ({ ...old, address: manualSnapshot.address, area: manualSnapshot.area }));
    setAddressDetails(manualSnapshot.details); setPin(manualSnapshot.pin); setPinVersion(n => n + 1);
    setReverseMatch(null); setManualSnapshot(null); setLookupExpired(false); setSourceMismatch(false); setError(null);
    setLocationLater(!manualSnapshot.pin && !googlePlaceId);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!pin && !googlePlaceId && !locationLater) return setError(t("biz.dropPin"));
    const name = form.name.trim();
    const res = await fetch("/api/admin/branches", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, ...pin, googlePlaceId, addressDetails, locationLater, quickFillToken: reverseMatch?.token, ...(copyFrom ? { copyFrom: Number(copyFrom) } : {}) }),
    });
    const data = await readJson(res);
    if (!res.ok) {
      if (data.code === "LOCATION_LOOKUP_EXPIRED") setLookupExpired(true);
      return setError(t.err(data, t("biz.sendFailed")));
    }
    const copied = data.copied as { courts: number; skippedCourts: string[] } | null;
    const from = branches.find((b) => String(b.id) === copyFrom)?.name ?? "";
    setNotice(
      copied
        ? [t.plural("r9c.copy.done", copied.courts, { name, from }), copied.skippedCourts.length ? t("r9c.copy.skipped", { from, courts: copied.skippedCourts.join(", ") }) : ""]
            .filter(Boolean)
            .join(" ")
        : t("biz.addedDraft", { name })
    );
    setForm({ name: "", area: "", address: "", phone: "", message: "" });
    setCopyFrom("");
    setAddressDetails({});
    setPin(null);
    setReverseMatch(null); setLookupExpired(false); setManualSnapshot(null); setLocationLater(false); setSourceMismatch(false);
    setGooglePlaceId(null);
    setShowPin(false);
    await load();
    onChange();
  }

  return (
    <section>
      {confirmDialog}
      <h2 className="text-lg font-bold">{t("biz.addBranch")}</h2>
      <p className="mt-1 text-sm text-slate-500">{t("biz.addBranchIntro", { business: businessName })}</p>
      <form onSubmit={submit} className="mt-3 space-y-3 rounded-xl border border-dashed border-slate-300 bg-white p-4">
        {googleEnabled && <div className="w-full"><GoogleLocationChoice placeId={googlePlaceId} address={form.address}
          onChange={(id, typedName) => {
            if (id && id !== googlePlaceId) { setPin(null); setPinVersion(n => n + 1); }
            setGooglePlaceId(id);
            if (id) setLocationLater(false);
            setShowPin(false);
            if (typedName) setForm(old => ({ ...old, name: old.name || typedName.slice(0, 100) }));
          }} /></div>}
        {/* Labels above the fields, so what each is stays said once something is typed in it (as the owner's Add a venue, VenuesTab.tsx). */}
        <div className="grid gap-2 sm:grid-cols-2">
          <label className={label}>
            {t("biz.branchName")}
            <input required minLength={2} autoComplete="organization" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={`mt-1 w-full ${input}`} />
          </label>
          <label className={label}>
            {t("biz.area")}
            <input required minLength={2} value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} className={`mt-1 w-full ${input}`} />
          </label>
          <label className={`${label} sm:col-span-2`}>
            {t("biz.address")}
            <input required minLength={5} autoComplete="street-address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className={`mt-1 w-full ${input}`} />
          </label>
          <label className={label}>
            {t("c.phone")}
            <input required type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={`mt-1 w-full ${input}`} />
          </label>
          <label className={label}>
            {t("biz.anything")}
            <input autoComplete="off" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} className={`mt-1 w-full ${input}`} />
          </label>
        </div>
        <AddressDetailsFields value={addressDetails} onChange={setAddressDetails} />
        <div className="w-full">
          {googlePlaceId && <button type="button" className="min-h-11 text-sm underline" aria-expanded={showPin} onClick={() => setShowPin(v => !v)}>{t("biz.pin.label")}</button>}
          {!pin && !googlePlaceId && <LocationLater checked={locationLater} onChange={setLocationLater} />}
          {!locationLater && (!googlePlaceId || showPin) && <PinPicker key={pinVersion}
            query={[form.address, form.area].filter((v) => v.trim()).join(", ")}
            pin={pin}
            onPin={setPin}
            text={pinText(t)}
          />}
          {!locationLater && reverseEnabled && pin && (!googlePlaceId || showPin) && ((!form.address.trim() || !form.area.trim()) && !reverseMatch || lookupExpired) && <ReverseVenueAddress key={JSON.stringify([pin.lat, pin.lng, form.address, form.area, googlePlaceId])} pin={pin} onAccept={match => {
            if (reverseMatch) {
              if (sameLocationEvidence(reverseMatch.location, match.location)) { setReverseMatch(match); setLookupExpired(false); setSourceMismatch(false); setError(null); }
              else setSourceMismatch(true);
              return;
            }
            if (!manualSnapshot) setManualSnapshot(manualLocationSnapshot({ name: form.name, address: form.address, area: form.area, details: addressDetails, pin }));
            setForm(old => ({ ...old, address: old.address.trim() ? old.address : match.location.address, area: old.area.trim() ? old.area : match.location.area }));
            setReverseMatch(match); setLookupExpired(false); setPinVersion(n => n + 1);
          }} />}
          {reverseMatch && <><LocationAttribution source={reverseMatch.location} /><RestoreManualLocation onRestore={restoreOriginal} mismatch={sourceMismatch} /></>}
          {lookupExpired && <p role="status" className="text-sm text-fg-muted">{({ en: "Your form is intact. Use the independent pin to refresh the location suggestion.", ms: "Borang anda masih lengkap. Gunakan pin bebas untuk memuat semula cadangan.", zh: "表单资料已保留。请使用独立坐标更新位置建议。", ta: "உங்கள் படிவம் மாறவில்லை. சுயாதீன இருப்பிடத்திலிருந்து பரிந்துரையைப் புதுப்பிக்கவும்." } as const)[t.locale as "en" | "ms" | "zh" | "ta"]}</p>}
        </div>
        {branches.length > 0 && (
          <div className="w-full">
            <label className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{t("r9c.copy.label")}</span>
              <select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} className={input}>
                <option value="">{t("r9c.copy.none")}</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {t("r9c.copy.from", { name: b.name })}
                  </option>
                ))}
              </select>
            </label>
            {copyFrom && <p className="mt-1 text-xs text-slate-500">{t("r9c.copy.hint")}</p>}
          </div>
        )}
        <button className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">{t("biz.addThisBranch")}</button>
      </form>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      {notice && <p className="mt-2 text-sm text-emerald-700">{notice}</p>}
      {requests.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {requests.map((r) => (
            <li key={r.id}>
              <span className="font-medium">{r.businessName}</span> ({r.area}) ·{" "}
              {r.status === "draft" ? (
                <>
                  <span className="text-slate-600">{t("biz.settingUp")}</span>
                  {r.venueId !== null && (
                    <button
                      type="button"
                      onClick={() => void removeDraft(r)}
                      aria-label={t("biz.rm.removeFor", { name: r.businessName })}
                      className="ml-2 min-h-11 rounded-md px-2 text-sm text-red-700 underline hover:bg-red-50"
                    >
                      {t("biz.rm.remove")}
                    </button>
                  )}
                </>
              ) : r.status === "pending" ? (
                <span className="text-amber-700">{t("biz.waiting")}</span>
              ) : r.status === "approved" ? (
                <span className="text-emerald-700">{t("biz.live")}</span>
              ) : (
                <span className="text-red-700">{r.reason ? t("biz.notLiveYetReason", { reason: r.reason }) : t("biz.notLiveYet")}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

interface Business {
  id: number;
  name: string;
  suspended: boolean;
  suspendedReason: string | null;
  branches: { id: number; name: string; area: string; settingUp: boolean }[];
  managers: { id: number; name: string; email: string }[];
}

/**
 * The platform owner's view of businesses: who owns which branches, and who
 * manages them — and a way to put venues that joined one by one together as
 * the one business they are.
 */
export function BusinessesPanel({ venues, onChange }: { venues: ManagedVenue[]; onChange: () => void }) {
  const t = useStaffT();
  const [askDialog, askText] = useAskText();
  const [confirmDialog, askConfirm] = useConfirm();
  // What removing a branch still being set up said, shown under the list (B272).
  const [removal, setRemoval] = useState<{ notice: string } | { error: string } | null>(null);
  useAnnounce(removal && "error" in removal ? removal.error : null);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [staff, setStaff] = useState<Admin[]>([]);
  const [name, setName] = useState("");
  const [into, setInto] = useState("");
  const [picked, setPicked] = useState<number[]>([]);
  const [managers, setManagers] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);

  const load = useCallback(async () => {
    const [b, a] = await Promise.all([
      fetch("/api/admin/businesses", { cache: "no-store" }),
      fetch("/api/admin/admins", { cache: "no-store" }),
    ]);
    if (b.ok) setBusinesses((await readJson(b)).businesses);
    if (a.ok) setStaff((await readJson(a)).admins);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const grouped = new Set(businesses.flatMap((b) => b.branches.map((v) => v.id)));
  const loose = venues.filter((v) => !grouped.has(v.id));
  const target = businesses.find((b) => String(b.id) === into);
  const branchIds = new Set([...picked, ...(target?.branches.map((b) => b.id) ?? [])]);
  const promotable = staff.filter((a) => a.venueId !== null && branchIds.has(a.venueId));
  const toggle = (list: number[], id: number) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  /** Every branch off the marketplace at once, or back. */
  async function suspend(b: Business) {
    let reason = "";
    if (!b.suspended) {
      const given = await askText({
        title: t("biz.suspendTitle", { name: b.name, n: b.branches.length }),
        body: t("biz.suspendBody"),
        label: t("c.reason"),
        required: true,
        multiline: true,
        confirmLabel: t("biz.suspend"),
        cancelLabel: t("c.neverMind"),
        tone: "danger",
      });
      if (!given) return;
      reason = given;
    }
    setError(null);
    const res = await fetch("/api/admin/suspensions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ businessId: b.id, action: b.suspended ? "lift" : "suspend", reason }),
    });
    const data = await readJson(res);
    if (!res.ok) return setError(t.err(data, t("biz.doFailed")));
    await load();
    onChange();
    announce(t("c.saved"));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/admin/businesses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(target ? { businessId: target.id } : { name }),
        venueIds: picked,
        managerIds: managers,
      }),
    });
    const data = await readJson(res);
    if (!res.ok) return setError(t.err(data, t("biz.failed")));
    setBusinesses(data.businesses);
    setName("");
    setInto("");
    setPicked([]);
    setManagers([]);
    await load();
    onChange();
    announce(t("c.saved"));
  }

  return (
    <section>
      <h2 className="text-lg font-bold">{t("biz.title")}</h2>
      <p className="mt-1 text-sm text-slate-500">{t("biz.intro")}</p>
      {businesses.length > 0 && (
        <ul className="mt-3 space-y-2 text-sm">
          {businesses.map((b) => (
            <li key={b.id} className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  {b.name}
                  {b.suspended && (
                    <span className="ml-2 rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
                      {b.suspendedReason ? t("biz.suspendedReason", { reason: b.suspendedReason }) : t("biz.suspended")}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => void suspend(b)}
                  className={`text-xs font-medium underline ${b.suspended ? "text-brand-700" : "text-red-700"}`}
                >
                  {b.suspended ? t("biz.lift") : t("biz.suspend")}
                </button>
              </div>
              <div className="text-slate-600">
                {b.branches.length === 0
                  ? t("biz.noBranches")
                  : b.branches.map((v, i) => (
                      <span key={v.id}>
                        {i > 0 && " · "}
                        {v.name} ({v.area})
                        {/* A branch still being set up, beside another: the owner may remove it as its manager may (B272). */}
                        {v.settingUp && b.branches.length > 1 && (
                          <button
                            type="button"
                            onClick={async () => {
                              setRemoval(null);
                              const said = await removeBranch(v.id, v.name, t, askConfirm);
                              if (said === null) return;
                              setRemoval(said);
                              if ("error" in said) return;
                              announce(said.notice);
                              await load();
                              onChange();
                            }}
                            className="ml-1 text-xs font-medium text-red-700 underline"
                            data-testid={`remove-branch-${v.id}`}
                          >
                            {t("biz.rm.remove")}
                          </button>
                        )}
                      </span>
                    ))}
              </div>
              <div className="text-xs text-slate-500">
                {t("biz.managedBy", { who: b.managers.length === 0 ? t("biz.nobodyYet") : b.managers.map((m) => m.email).join(", ") })}
              </div>
            </li>
          ))}
        </ul>
      )}
      {removal && (
        <p role={"error" in removal ? "alert" : "status"} className={`mt-2 text-sm ${"error" in removal ? "text-red-700" : "text-emerald-700"}`} data-testid="branch-removal">
          {"error" in removal ? removal.error : removal.notice}
        </p>
      )}
      <form onSubmit={submit} className="mt-3 space-y-3 rounded-xl border border-dashed border-slate-300 bg-white p-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <select value={into} onChange={(e) => setInto(e.target.value)} className={input} aria-label={t("biz.business")}>
            <option value="">{t("biz.newBusiness")}</option>
            {businesses.map((b) => (
              <option key={b.id} value={b.id}>
                {t("biz.addTo", { name: b.name })}
              </option>
            ))}
          </select>
          {!target && (
            <input required minLength={2} placeholder={t("biz.businessName")} aria-label={t("biz.businessName")} value={name} onChange={(e) => setName(e.target.value)} className={`w-56 ${input}`} />
          )}
        </div>
        <fieldset>
          <legend className="font-medium text-slate-700">{t("biz.looseVenues")}</legend>
          {loose.length === 0 && <p className="text-slate-500">{t("biz.allGrouped")}</p>}
          <div className="mt-1 flex flex-wrap gap-3">
            {loose.map((v) => (
              <label key={v.id} className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={picked.includes(v.id)} onChange={() => setPicked(toggle(picked, v.id))} />
                {v.name} <span className="text-slate-500">({v.area})</span>
              </label>
            ))}
          </div>
        </fieldset>
        {promotable.length > 0 && (
          <fieldset>
            <legend className="font-medium text-slate-700">{t("biz.makeManagers")}</legend>
            <div className="mt-1 flex flex-wrap gap-3">
              {promotable.map((a) => (
                <label key={a.id} className="inline-flex items-center gap-1.5">
                  <input type="checkbox" checked={managers.includes(a.id)} onChange={() => setManagers(toggle(managers, a.id))} />
                  {a.email}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <button className="rounded-lg bg-brand-600 px-4 py-2 font-semibold text-white hover:bg-brand-700">
          {target ? t("biz.addTo", { name: target.name }) : t("biz.create")}
        </button>
        {error && <p className="text-red-600">{error}</p>}
      </form>
      {askDialog}
      {confirmDialog}
    </section>
  );
}
