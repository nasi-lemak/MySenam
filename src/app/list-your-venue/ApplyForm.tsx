"use client";

import { readJson } from "@/lib/read-response";
import { announce } from "@/components/ui/Announcer";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { LocationLater, RestoreManualLocation } from "@/components/ManualLocationRecovery";
import { manualLocationSnapshot, sameLocationEvidence, type ManualLocationSnapshot } from "@/lib/manual-location-recovery";
import { LocationAttribution } from "@/components/LocationAttribution";
import type { IndependentLocation } from "@/lib/independent-location";
import { useT } from "@/components/Language";
import { ReverseVenueAddress } from "@/components/ReverseVenueAddress";
import PinPicker from "@/components/PinPicker";
import { AddressDetailsFields } from "@/components/AddressDetailsFields";
import type { AddressDetails } from "@/lib/venue-address";
import { region } from "@/lib/region";
import { GoogleVenueMap } from "@/components/GoogleVenueMap";
import GoogleListingPreview from "@/components/GoogleListingPreview";
import VenueDiscovery, { discoveryCopy } from "@/components/VenueDiscovery";
import type { MapPoint } from "@/components/PinMap";
import { sportLabel, translateError } from "@/lib/i18n";
import { businessType } from "@/lib/guide/business-types";
import { decodeFit, guideAddress, selectionOf } from "@/lib/guide/public/select";
import SalesCount from "@/components/fit/SalesCount";
import "@/lib/phrases/for-venues";
import "@/lib/phrases/auth";
import { PasswordInput } from "@/components/ui/PasswordInput";

/** The form opened with a choice carried from the sales pages: one more in their daily totals (ADR 0100), nothing about who. */
const REGISTER_START = [{ event: "register-start", subject: "fit" }];

const EMPTY = {
  businessName: "",
  area: "",
  address: "",
  venuePhone: "",
  contactName: "",
  email: "",
  password: "",
  message: "",
  website: "",
};

/**
 * `paymentUnverified`: this country's online payment has not been checked against the live service, so it is said.
 * `twoFactor`: managers here sign in with a code from an authenticator app as well, said before they sign up.
 */
export default function ApplyForm({ paymentUnverified = false, googleDiscovery = false, reverseEnabled = false, twoFactor = false }: { paymentUnverified?: boolean; googleDiscovery?: boolean; reverseEnabled?: boolean; twoFactor?: boolean }) {
  const t = useT();
  const [form, setForm] = useState(EMPTY);
  const [addressDetails, setAddressDetails] = useState<AddressDetails>({});
  const [discovering, setDiscovering] = useState(googleDiscovery);
  const [googlePlaceId, setGooglePlaceId] = useState<string | null>(null);
  const discoveryText = discoveryCopy(t.locale);
  const [quickQuery, setQuickQuery] = useState("");
  const [quickAttempt, setQuickAttempt] = useState(0);
  const [quickMatch, setQuickMatch] = useState<{ location: IndependentLocation; token: string } | null>(null);
  const [quickBusy, setQuickBusy] = useState(false);
  const quickController = useRef<AbortController | null>(null);
  const [lookupExpired, setLookupExpired] = useState(false);
  const [locationLater, setLocationLater] = useState(false);
  const [manualSnapshot, setManualSnapshot] = useState<ManualLocationSnapshot | null>(null);
  const [sourceMismatch, setSourceMismatch] = useState(false);
  function invalidateQuick() {
    quickController.current?.abort();
    setQuickQuery(""); setQuickMatch(null); setQuickBusy(false);
  }
  // The search term comes only from the manager's input, never the Google prediction.
  useEffect(() => {
    if (!quickQuery || discovering || locationLater || !reverseEnabled) return;
    const controller = new AbortController();
    quickController.current = controller;
    let stale = false;
    setQuickBusy(true);
    void fetch("/api/venue-quick-fill", { method: "POST", signal: controller.signal,
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: quickQuery }) })
      .then(async res => {
        if (!res.ok) return;
        const data = await readJson(res);
        if (!stale && !controller.signal.aborted && data.match?.location && typeof data.match.token === "string") setQuickMatch(data.match);
      }).catch(() => undefined).finally(() => { if (!stale && !controller.signal.aborted) setQuickBusy(false); });
    return () => { stale = true; controller.abort(); };
  }, [quickQuery, quickAttempt, discovering, locationLater, reverseEnabled]);
  useLayoutEffect(() => () => quickController.current?.abort(), []);
  const [pin, setPin] = useState<MapPoint | null>(null);
  const [pinVersion, setPinVersion] = useState(0);
  const [showIndependent, setShowIndependent] = useState(false);
  const optionalText = ({
    en: "Add independent location (optional)", ms: "Tambah lokasi bebas (pilihan)",
    zh: "添加独立来源位置（选填）", ta: "சுயாதீன இருப்பிடத்தைச் சேர்க்கவும் (விருப்பம்)",
  } as const)[t.locale as "en" | "ms" | "zh" | "ta"];
  const [appliedQuickMatch, setAppliedQuickMatch] = useState<typeof quickMatch>(null);
  function captureOriginal() {
    if (!manualSnapshot) setManualSnapshot(manualLocationSnapshot({ name: form.businessName, address: form.address, area: form.area, details: addressDetails, pin }));
  }
  function refreshAccepted(match: NonNullable<typeof quickMatch>): boolean {
    if (!appliedQuickMatch) return false;
    if (sameLocationEvidence(appliedQuickMatch.location, match.location)) {
      setAppliedQuickMatch(match); setLookupExpired(false); setSourceMismatch(false); setError(null);
    } else setSourceMismatch(true);
    invalidateQuick();
    return true;
  }
  function restoreOriginal() {
    if (!manualSnapshot) return;
    setForm(old => ({ ...old, businessName: manualSnapshot.name, address: manualSnapshot.address, area: manualSnapshot.area }));
    setAddressDetails(manualSnapshot.details); setPin(manualSnapshot.pin); setPinVersion(n => n + 1);
    setAppliedQuickMatch(null); setManualSnapshot(null); setLookupExpired(false); setSourceMismatch(false); setError(null);
    invalidateQuick(); setLocationLater(!manualSnapshot.pin && !googlePlaceId);
  }
  function applyQuickMatch() {
    if (!quickMatch || refreshAccepted(quickMatch)) return;
    captureOriginal();
    const loc = quickMatch.location;
    setForm(old => ({ ...old, businessName: loc.name || old.businessName, address: loc.address, area: loc.area }));
    setAddressDetails(old => ({
      ...old,
      ...(old.city || !loc.city ? {} : { city: loc.city.slice(0, 80) }),
      ...(old.state || !loc.state ? {} : { state: loc.state.slice(0, 80) }),
      ...(old.postcode || !(region().country === "SG" ? /^\d{6}$/ : /^\d{5}$/).test(loc.postcode) ? {} : { postcode: loc.postcode }),
    }));
    setPin({ lat: loc.lat, lng: loc.lng });
    setAppliedQuickMatch(quickMatch); setLookupExpired(false); setSourceMismatch(false); setLocationLater(false);
    invalidateQuick(); setPinVersion(n => n + 1);
  }
  const quickText = ({
    en: { found: "Independent location found", use: "Use these details and location", finding: "Finding your location…", find: "Find my address", credit: "Location data" },
    ms: { found: "Lokasi bebas ditemui", use: "Gunakan butiran dan lokasi ini", finding: "Mencari lokasi…", find: "Cari alamat saya", credit: "Data lokasi" },
    zh: { found: "找到独立来源的位置", use: "使用这些资料和位置", finding: "正在查找位置…", find: "查找我的地址", credit: "位置数据" },
    ta: { found: "சுயாதீன இருப்பிடம் கண்டறியப்பட்டது", use: "இந்த விவரங்களையும் இருப்பிடத்தையும் பயன்படுத்தவும்", finding: "இருப்பிடத்தைத் தேடுகிறது…", find: "என் முகவரியைக் கண்டறியவும்", credit: "இருப்பிடத் தரவு" },
  } as const)[t.locale as "en" | "ms" | "zh" | "ta"];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ to: string; confirm: boolean } | null>(null);
  // What the visitor chose in the public guide (`?fit=`): shown back, sent with the application, never asked twice.
  const raw = useSearchParams()?.get("fit");
  const fit = useMemo(() => decodeFit(raw), [raw]);
  const [leaveFitOut, setLeaveFitOut] = useState(false);
  const sendFit = leaveFitOut ? null : fit;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!pin && !googlePlaceId && !locationLater) {
      setError(t("apply.needPin"));
      announce(t("apply.needPin"));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/venue-applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, ...pin, googlePlaceId, addressDetails, locationLater, quickFillToken: appliedQuickMatch?.token, ...(sendFit ? { fit: sendFit } : {}) }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        if (data.code === "LOCATION_LOOKUP_EXPIRED") setLookupExpired(true);
        throw new Error(translateError(t, data) || t("apply.failed"));
      }
      const confirm = data.emailSent !== false;
      setSent({ to: form.email, confirm });
      announce(`${t(confirm ? "apply.checkTitle" : "apply.doneTitle")} ${t(confirm ? "apply.checkBody" : "apply.doneBody", { email: form.email })}`);
      setForm(EMPTY);
      setAddressDetails({});
      setPin(null);
      setGooglePlaceId(null);
      setAppliedQuickMatch(null); setManualSnapshot(null); setLocationLater(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : t("apply.failed");
      setError(message);
      announce(message);
    } finally {
      setBusy(false);
    }
  }

  const input =
    "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 focus:border-brand-500 focus:outline-none";
  const field = (key: keyof typeof EMPTY, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block text-sm font-medium text-slate-700">
      {label}
      <input
        required
        value={form[key]}
        onChange={(e) => { if (key === "businessName" || key === "address" || key === "area") invalidateQuick(); setForm(old => ({ ...old, [key]: e.target.value })); }}
        className={input}
        {...props}
      />
    </label>
  );

  if (sent)
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <div className="text-4xl">📨</div>
        <h1 className="mt-2 text-xl font-bold">{t(sent.confirm ? "apply.checkTitle" : "apply.doneTitle")}</h1>
        <p className="mt-2 text-sm text-slate-600">
          {t(sent.confirm ? "apply.checkBody" : "apply.doneBody", { email: sent.to })}
        </p>
        {!sent.confirm && (
          <Link
            href="/admin"
            className="mt-4 inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            {t("apply.signIn")}
          </Link>
        )}
      </div>
    );

  return (
    <div className="mx-auto max-w-lg space-y-5">
      <div>
        <h1 className="text-2xl font-bold">{t("apply.title")}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {t("apply.intro")}{" "}
          <Link href="/pricing" className="font-medium text-brand-700 underline">
            {t("pricing.see")}
          </Link>
        </p>
        {paymentUnverified && (
          <p className="mt-2 text-sm text-amber-900" data-testid="apply-unverified">
            {t("fv.fact.directNote")}
          </p>
        )}
      </div>
      {fit && <SalesCount beacons={REGISTER_START} />}
      {sendFit && (
        <section aria-labelledby="fit-told" className="rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm">
          <p id="fit-told" className="m-0 font-medium text-slate-900">
            {t("fit.told", {
              list: new Intl.ListFormat(t.locale === "zh" ? "zh-Hans" : t.locale, { style: "long", type: "conjunction" }).format([
                ...selectionOf(sendFit).types.map((id) => t(businessType(id)!.titleKey)),
                ...selectionOf(sendFit).activities.map((key) => sportLabel(t, key)),
              ]),
            })}
          </p>
          <p className="m-0 mt-1 text-slate-600">{t("fit.told.note")}</p>
          <p className="m-0 mt-2 flex flex-wrap items-center gap-3">
            <Link href={guideAddress(selectionOf(sendFit))} className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center font-medium text-brand-800 underline">
              {t("fit.told.change")}
            </Link>
            <button type="button" onClick={() => setLeaveFitOut(true)} className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center rounded-md px-2 font-medium text-slate-700 underline">
              {t("fit.told.leave")}
            </button>
          </p>
        </section>
      )}
      {discovering ? <VenueDiscovery onSelect={(id, typedName) => {
        invalidateQuick();
        if (id !== googlePlaceId) { setPin(null); setPinVersion(n => n + 1); }
        setGooglePlaceId(id);
        setLocationLater(false);
        setShowIndependent(false);
        setQuickMatch(null);
        setQuickQuery(typedName);
        // Reuse only what the manager typed, never the Google suggestion label.
        setForm(old => old.businessName.trim() ? old : { ...old, businessName: typedName.slice(0, 100) });
        setDiscovering(false);
      }} onManual={() => { invalidateQuick(); setGooglePlaceId(null); setDiscovering(false); }} /> : <form onSubmit={submit} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        {googleDiscovery && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          {googlePlaceId && <span className="text-slate-600">{discoveryText.selected}</span>}
          <button type="button" className="min-h-11 text-brand-700 underline" onClick={() => { invalidateQuick(); setDiscovering(true); }}>{googlePlaceId ? discoveryText.change : discoveryText.search}</button>
        </div>}
        {googlePlaceId && <section className="space-y-2 rounded-lg border border-line p-3">
          <GoogleListingPreview key={googlePlaceId} placeId={googlePlaceId} />
          <GoogleVenueMap placeId={googlePlaceId} address={form.address} />
        </section>}
        {field("businessName", t("apply.business"), { maxLength: 100 })}
        <div className="grid gap-4 sm:grid-cols-2">
          {field("area", t("apply.area"), { maxLength: 60 })}
          {field("venuePhone", t("apply.venuePhone"), { type: "tel", maxLength: 20 })}
        </div>
        {field("address", t("apply.address"), { maxLength: 200 })}
        <AddressDetailsFields value={addressDetails} onChange={setAddressDetails} />
        {reverseEnabled && !locationLater && <button type="button" disabled={quickBusy || form.address.trim().length < 3} className="min-h-11 text-sm text-brand-700 underline disabled:opacity-50"
          onClick={() => { invalidateQuick(); setQuickQuery([form.address, form.area].filter(Boolean).join(", ")); setQuickAttempt(n => n + 1); }}>{quickText.find}</button>}
        {quickBusy && <p aria-live="polite" className="text-sm text-slate-600">{quickText.finding}</p>}
        {quickMatch && <section className="space-y-2 rounded-lg border border-slate-200 p-3">
          <p className="font-semibold">{quickText.found}</p>
          <p className="text-sm">{quickMatch.location.name || form.businessName}</p>
          <p className="text-sm">{quickMatch.location.address}</p>
          <LocationAttribution source={quickMatch.location} />
          <button type="button" className="min-h-11 rounded-md bg-brand-600 px-3 text-sm font-medium text-white" onClick={applyQuickMatch}>{quickText.use}</button>
        </section>}
        {appliedQuickMatch && <><LocationAttribution source={appliedQuickMatch.location} /><RestoreManualLocation onRestore={restoreOriginal} mismatch={sourceMismatch} /></>}
        {lookupExpired && <p role="status" className="text-sm text-fg-muted">{({ en: "Your form is intact. Find the address again or use the independent pin to refresh the location suggestion.", ms: "Borang anda masih lengkap. Cari alamat semula atau gunakan pin bebas untuk memuat semula cadangan.", zh: "表单资料已保留。请重新查找地址，或使用独立坐标更新位置建议。", ta: "உங்கள் படிவம் மாறவில்லை. முகவரியை மீண்டும் தேடவும் அல்லது சுயாதீன இருப்பிடத்திலிருந்து பரிந்துரையைப் புதுப்பிக்கவும்." } as const)[t.locale as "en" | "ms" | "zh" | "ta"]}</p>}
        {!pin && !googlePlaceId && <LocationLater checked={locationLater} onChange={value => { invalidateQuick(); setLocationLater(value); }} />}
        {googlePlaceId && <button type="button" className="min-h-11 text-sm font-medium text-brand-700 underline"
          aria-expanded={showIndependent} onClick={() => setShowIndependent(v => !v)}>{optionalText}</button>}
        {!locationLater && (!googlePlaceId || showIndependent) && <PinPicker key={pinVersion}
          query={[form.address, form.area].filter((v) => v.trim()).join(", ")}
          pin={pin}
          onPin={p => { invalidateQuick(); setPin(p); }}
          // From the phone's location inside the venue: the address filled in, if they have not typed one.
          onPlace={reverseEnabled ? undefined : (place) => setForm((f) => (f.address.trim() ? f : { ...f, address: place.slice(0, 200) }))}
          text={{
            label: t("apply.mapLabel"),
            hint: t("apply.mapHint"),
            find: t("apply.findAddress"),
            useLocation: t("apply.useLocation"),
            looking: t("apply.looking"),
            found: t("apply.found"),
            notFound: t("apply.notFound"),
            pinned: t("apply.pinned"),
            locationFailed: t("apply.locationFailed"),
            noLookup: t("apply.mapNoLookup"),
          }}
        />}
        {!locationLater && reverseEnabled && pin && (!googlePlaceId || showIndependent) && ((!form.address.trim() || !form.area.trim()) && !appliedQuickMatch || lookupExpired) &&
          <ReverseVenueAddress key={JSON.stringify([pin.lat, pin.lng, form.address, form.area, googlePlaceId])} pin={pin} onAccept={match => {
            if (refreshAccepted(match)) return;
            captureOriginal();
            setForm(old => ({ ...old, address: old.address.trim() ? old.address : match.location.address, area: old.area.trim() ? old.area : match.location.area }));
            setAppliedQuickMatch(match); setLookupExpired(false); setSourceMismatch(false); invalidateQuick(); setPinVersion(n => n + 1);
          }} />}
        <div className="grid gap-4 sm:grid-cols-2">
          {field("contactName", t("apply.contactName"), { maxLength: 100, autoComplete: "name" })}
          {field("email", t("apply.email"), { type: "email", maxLength: 200, autoComplete: "email" })}
        </div>
        <div>
          <PasswordInput
            label={t("apply.password")}
            className="mt-1"
            inputClassName="rounded-md border border-slate-300 px-3 py-2 focus:border-brand-500 focus:outline-none"
            text={{ show: t("auth.showPassword"), hide: t("auth.hidePassword") }}
            required
            minLength={10}
            maxLength={200}
            autoComplete="new-password"
            value={form.password}
            onChange={(e) => setForm((old) => ({ ...old, password: e.target.value }))}
          />
          <p className="mt-1 text-xs text-slate-500">{t("apply.passwordHint")}</p>
          {twoFactor && <p className="mt-1 text-xs text-slate-600" data-testid="apply-two-factor">{t("apply.twoFactor")}</p>}
        </div>
        <label className="block text-sm font-medium text-slate-700">
          {t("apply.message")}
          <textarea
            value={form.message}
            onChange={(e) => setForm({ ...form, message: e.target.value })}
            maxLength={2000}
            rows={3}
            className={input}
          />
        </label>
        {/* Nobody sees this; a script filling every field fills it too. */}
        <input
          tabIndex={-1}
          aria-hidden
          autoComplete="off"
          value={form.website}
          onChange={(e) => setForm({ ...form, website: e.target.value })}
          className="hidden"
          name="website"
        />
        <p className="text-xs text-slate-500">
          {t("apply.agree")}{" "}
          <Link href="/terms#venues" className="underline">
            {t("apply.termsLink")}
          </Link>
          .
        </p>
        {error && <p className="text-sm font-medium text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-brand-600 py-2.5 font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
        >
          {busy ? t("apply.sending") : t("apply.submit")}
        </button>
      </form>}
    </div>
  );
}
