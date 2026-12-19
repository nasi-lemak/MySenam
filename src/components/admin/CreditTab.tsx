"use client";

import { readJson } from "@/lib/read-response";
import { ManagerOnly, useStaffMay } from "./StaffMay";
import { ActivityGlyph } from "@/components/Glyph";
import { ReceiptsPanel } from "./ReceiptsPanel";
import { VouchersPanel } from "./VouchersPanel";
import { CounterSalesPanel } from "./CounterSalesPanel";
import { AccountsPanel } from "./AccountsPanel";
import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_HOURS_PER_BOOKING, MAX_MEMBERSHIP_COVERS, MAX_PASS_ENTRIES, MAX_PASS_MINUTES, MAX_PROMO_AMOUNT, MAX_PROMO_PERCENT, MAX_TOP_UP } from "@/lib/types";
import type { BenefitScope, ClassesIncluded, Membership, Pass, PromoCode, WalletEntry } from "@/lib/types";
import type { OfferedFor } from "@/lib/membership-plans";
import { ParticipantPicker, type PickedParticipant } from "./ParticipantPicker";
import { MembershipCovers } from "./MembershipCovers";
import { MembershipSuspension } from "./MembershipSuspension";
import { MembershipCancel } from "./MembershipCancel";
import { PlanClassesIncluded } from "./PlanClassesIncluded";
import { PlanFreezeDays } from "./PlanFreezeDays";
import { MembershipFreezeQueue } from "./MembershipFreezeQueue";
import { todayLocal } from "./shared";
import { clockOf, parseClock } from "@/lib/interval";
import { promoCopyForm, type PromoForm } from "@/lib/promo-math";
import type { SetAsideName } from "@/lib/promo-names";
import type { ManagedVenue } from "./shared";
import { longDate, money, region } from "@/lib/region";
import { sportLabel } from "@/lib/i18n";
import type { StaffT } from "@/lib/staff-i18n";
import { useStaffT } from "./StaffLanguage";
import { StaffDateWords } from "./StaffDateWords";
import { useAskText, useConfirm } from "@/components/ui/ConfirmDialog";
import { announce } from "@/components/ui/Announcer";
import { useTabName } from "./TabNames";
import { HelpTip } from "./guide/HelpTip";
import type { CounterMethod } from "@/lib/types";
import type { PassProduct } from "@/lib/pass-products";
import { MethodSelect } from "./CounterMethod";
import { CashUpPanel } from "./CashUpPanel";
import { FIRST_PAGE, ListFilter, listParams, type ListQuery } from "./ListFilter";
import { PassProducts, productTerms } from "./PassProducts";
import { useStaffRole } from "./useStaffRole";
import { useAnnounce } from "./useAnnounce";
import { customerHanded, placeParam, setPlaceParams, takeHandedCustomer, useDashboardVenue } from "./place";
import { opportunityPromoWindow } from "@/lib/report-visuals";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

/* ---------------- Credit tab ---------------- */

interface WalletCustomer {
  id: number;
  name: string;
  email: string;
  phone: string;
  balance: number;
}

export function CreditTab({ venues }: { venues: ManagedVenue[] }) {
  const t = useStaffT();
  // A customer handed over by a booking on the day list (B262; ./place.tsx `openCreditFor`): their number looked up at
  // once, here and in the passes below, so it is never typed again. Taken once, from memory: never in the address.
  const [handed] = useState(() => customerHanded());
  const [query, setQuery] = useState(handed ?? "");
  // Where credit is per venue, which venue's counter this is: the dashboard's one venue (./place.tsx).
  const [creditVenueId, setCreditVenueId] = useDashboardVenue(venues);
  const [scope, setScope] = useState<"venue" | "platform" | null>(null);
  const [customer, setCustomer] = useState<WalletCustomer | null>(null);
  const [entries, setEntries] = useState<WalletEntry[]>([]);
  const [amount, setAmount] = useState("50");
  // How the desk took the money (X1-2): asked each time, never assumed.
  const [via, setVia] = useState<CounterMethod | "">("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useAnnounce(error);

  async function lookup(e: React.FormEvent) {
    e.preventDefault();
    await find(query);
  }

  async function find(asked: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/admin/wallet?q=${encodeURIComponent(asked)}&venueId=${creditVenueId}`,
        { cache: "no-store" }
      );
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("cr.lookupFailed")));
      setScope(data.scope);
      setCustomer(data.customer);
      setEntries(data.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cr.lookupFailed"));
      setCustomer(null);
      setEntries([]);
    }
  }

  useEffect(() => {
    takeHandedCustomer();
    if (handed) void find(handed);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the customer handed over on opening
  }, []);

  async function topUp() {
    if (!customer) return;
    setError(null);
    setNotice(null);
    if (!via) return setError(t("p8b.via.say"));
    try {
      const res = await fetch("/api/admin/wallet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: customer.id, amount: Number(amount), venueId: creditVenueId, via }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("cr.topUpFailed")));
      setNotice(t("cr.added", { amount: money(amount), balance: money(data.balance) }));
      setVia("");
      setCustomer({ ...customer, balance: data.balance });
      setEntries([data.entry, ...entries]);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cr.topUpFailed"));
    }
  }

  const inputClass =
    "rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";

  return (
    <div className="space-y-6">
      <div className="max-w-2xl space-y-4">
      <p className="text-sm text-slate-600">
        {t("cr.intro")}
      </p>

      <form onSubmit={lookup} className="flex flex-wrap items-end gap-2">
        {venues.length > 1 && (
          <select
            value={creditVenueId}
            onChange={(e) => {
              setCreditVenueId(Number(e.target.value));
              setCustomer(null);
              setEntries([]);
            }}
            aria-label={t("cr.venueCounter")}
            className={inputClass}
          >
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        )}
        <input
          required
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("cr.findPlaceholder")} aria-label={t("cr.findPlaceholder")}
          className={`w-64 ${inputClass}`}
        />
        <button
          type="submit"
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          {t("cr.find")}
        </button>
      </form>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      {customer && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-semibold">{customer.name}</div>
              <div className="text-sm text-slate-500">
                {customer.email} · {customer.phone}
              </div>
            </div>
            <div className="text-right">
              <div className="text-2xl font-bold text-brand-700">{money(customer.balance)}</div>
              {scope === "venue" && (
                <div className="text-xs text-slate-500">
                  {t("cr.spendableAt", { venue: venues.find((v) => v.id === creditVenueId)?.name ?? t("cr.thisVenue") })}
                </div>
              )}
            </div>
          </div>
          {scope === "venue" && (
            <p className="mt-2 text-xs text-slate-500">
              {t("cr.venueCredit")}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-4">
            <label className="flex flex-col text-xs font-medium text-slate-600">
              {t("cr.topUpField")}
              <input
                type="number"
            step={0.01}
                min={1}
                max={MAX_TOP_UP}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={`mt-1 w-28 ${inputClass}`}
              />
            </label>
            {[20, 50, 100].map((preset) => (
              <button
                key={preset}
                onClick={() => setAmount(String(preset))}
                className="rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 hover:border-brand-500"
              >
                {money(preset)}
              </button>
            ))}
            <MethodSelect value={via} onChange={setVia} />
            <button
              onClick={topUp}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
            >
              {t("cr.addCredit")}
            </button>
          </div>

          {entries.length > 0 && (
            <ul className="mt-4 divide-y divide-slate-100 border-t border-slate-100 pt-2 text-sm">
              {entries.map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="text-slate-600">{t.say(entry.reasonPhrase, entry.reason)}</span>
                  <span
                    className={`font-semibold ${
                      entry.amount >= 0 ? "text-emerald-700" : "text-slate-700"
                    }`}
                  >
                    {entry.amount >= 0 ? "+" : "−"}{money(Math.abs(entry.amount))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      </div>

      <CounterSalesPanel venues={venues} />

      <CashUpPanel venues={venues} />

      <AccountsPanel venues={venues} />

      <PassesPanel venues={venues} customer={handed} />

      <VouchersPanel venues={venues} />

      <MembershipsPanel venues={venues} />

      <PromosPanel venues={venues} />

      <ReceiptsPanel venues={venues} />
    </div>
  );
}

/** Sell and manage multi-visit passes at the counter; `customer`, a number handed over, finds that customer's passes first. */
function PassesPanel({ venues, customer }: { venues: ManagedVenue[]; customer: string | null }) {
  const t = useStaffT();
  const [confirmDialog, ask] = useConfirm();
  const [askDialog, askText] = useAskText();
  const [venueId, setVenueId] = useDashboardVenue(venues);
  const [passes, setPasses] = useState<Pass[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useAnnounce(error);
  // What an action did is said as well as shown (docs/development/design-system.md#announcing).
  useEffect(() => {
    if (notice) announce(notice);
  }, [notice]);
  const [form, setForm] = useState({
    name: t("cr.passDefaultName"),
    sport: "",
    kind: "session" as "session" | "time",
    entries: "10",
    entryMinutes: "60",
    maxMinutes: "",
    price: "120",
    holderName: "",
    holderPhone: "",
    accountEmail: "",
    expiresOn: "",
    coachId: "",
    // What one use covers (lib/entitlements.ts): the booking, a resource hired whole, one person's place, each place.
    scope: "booking" as BenefitScope,
  });
  // A pass for one person's place, held for a participant the holder acts for; null: the holder themself.
  const [passFor, setPassFor] = useState<PickedParticipant | null>(null);
  const [coaches, setCoaches] = useState<{ id: number; name: string; active: boolean }[]>([]);
  // Sold from the venue's list at its price (X1-19): a product, or a manager's own pass ("custom") with a reason.
  const role = useStaffRole();
  const manager = role?.role === "manager";
  // Cancelling, giving days back and the venue's lists are a manager's (lib/roles.ts).
  const may = useStaffMay();
  const [products, setProducts] = useState<PassProduct[]>([]);
  // The venue's list has been read: an empty one is then said, not a blank picker (OPS-14).
  const [productsRead, setProductsRead] = useState(false);
  const [productId, setProductId] = useState("");
  const [otherTerms, setOtherTerms] = useState(false);
  const [priceReason, setPriceReason] = useState("");
  const [via, setVia] = useState<CounterMethod | "">("");
  // Found by code, name or number, by status, a page at a time (X1-7).
  const [query, setQuery] = useState<ListQuery>(() =>
    customer ? { ...FIRST_PAGE, q: customer } : placeParam("review") === "passes" && Number(placeParam("venue")) === venueId ? { ...FIRST_PAGE, status: "lapsing" } : FIRST_PAGE
  );
  useEffect(() => {
    if (placeParam("review") !== "passes") return;
    setPlaceParams({ review: null });
    document.getElementById("venue-passes")?.scrollIntoView?.({ block: "start" });
  }, []);
  const [more, setMore] = useState(false);

  const venue = venues.find((v) => v.id === venueId) ?? null;
  const sports = [...new Set((venue?.courts ?? []).map((c) => c.sport))];
  const product = products.find((p) => String(p.id) === productId) ?? null;
  const custom = productId === "custom";
  // What it will cost: the product's, unless a manager says otherwise.
  const price = product && !otherTerms ? product.price : Number(form.price);

  const load = useCallback(async () => {
    if (!venueId) return;
    const [res, c, p] = await Promise.all([
      fetch(`/api/admin/passes?venueId=${venueId}${listParams(query)}`, { cache: "no-store" }),
      fetch(`/api/admin/coaches?venueId=${venueId}`, { cache: "no-store" }).catch(() => null),
      fetch(`/api/admin/pass-products?venueId=${venueId}`, { cache: "no-store" }).catch(() => null),
    ]);
    if (c?.ok) setCoaches(((await readJson(c)).coaches ?? []).filter((x: { active: boolean }) => x.active));
    if (p?.ok) {
      setProducts((await readJson(p)).products ?? []);
      setProductsRead(true);
    }
    if (!res.ok) return;
    const data = await readJson(res);
    setPasses(data.passes);
    setMore(data.more === true);
  }, [venueId, query]);

  useEffect(() => {
    load();
  }, [load]);

  async function issue(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!product && !custom) return setError(t("p8b.prod.choose"));
    if (price > 0 && !via) return setError(t("p8b.via.say"));
    const scope = product ? product.scope : form.scope;
    try {
      const res = await fetch("/api/admin/passes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          venueId,
          ...(product
            ? {
                productId: product.id,
                // Another price or term: a manager's, with the reason.
                ...(otherTerms ? { price: Number(form.price), expiresOn: form.expiresOn || undefined, priceReason } : {}),
              }
            : {
                name: form.name,
                sport: form.sport || null,
                kind: form.kind,
                // A time pass is sold in hours here, kept in minutes.
                entries: form.kind === "time" ? Math.round(Number(form.entries) * 60) : Number(form.entries),
                entryMinutes: form.kind === "time" || form.entryMinutes.trim() === "" ? null : Number(form.entryMinutes),
                maxMinutes: form.maxMinutes.trim() === "" ? null : Number(form.maxMinutes),
                price: Number(form.price),
                expiresOn: form.expiresOn,
                coachId: form.coachId ? Number(form.coachId) : null,
                scope: form.scope,
                priceReason,
              }),
          holderName: form.holderName,
          holderPhone: form.holderPhone,
          accountEmail: form.accountEmail.trim() || undefined,
          ...(via ? { via } : {}),
          ...(scope === "participant" && passFor ? { holderParticipantId: passFor.id } : {}),
        }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("cr.passIssueFailed")));
      setNotice(t("cr.passSold", { code: data.pass.code, name: data.pass.holderParticipantName ?? data.pass.holderName }));
      setForm({ ...form, holderName: "", holderPhone: "", accountEmail: "" });
      setPassFor(null);
      setVia("");
      setPriceReason("");
      setOtherTerms(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cr.passIssueFailed"));
    }
  }

  async function cancel(pass: Pass) {
    if (!(await ask({ title: t("cr.passCancelTitle", { code: pass.code }), body: t("cr.passCancelBody"), confirmLabel: t("cr.passCancelGo"), cancelLabel: t("c.neverMind"), tone: "danger" }))) return;
    // Not a refund unless staff say so: then the unused part goes back, with a credit note for that much (lib/store.ts voidPass).
    const unused = pass.entries > 0 ? Math.round((pass.price * Math.max(0, Math.min(pass.remaining, pass.entries)) * 100) / pass.entries) / 100 : 0;
    const refund =
      unused > 0 &&
      (await ask({
        title: t("d8b.cr.passRefundTitle", { code: pass.code, amount: money(unused) }),
        body: t("d8b.cr.passRefundBody"),
        confirmLabel: t("d8b.cr.passRefundGo", { amount: money(unused) }),
        cancelLabel: t("d8b.cr.passRefundKeep"),
      }));
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/passes/${pass.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refund }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("cr.passCancelFailed")));
      setNotice(
        [
          t("cr.passCancelled", { code: pass.code }),
          typeof data.refunded === "number" && data.refunded > 0 ? t("d8b.cr.passRefunded", { amount: money(data.refunded) }) : "",
          // Bought online: that much is owed back on its payment, refunded through the gateway (lib/payments.ts oweBackPass).
          typeof data.owedBack === "number" ? t("pso.cr.owedBack", { amount: money(data.owedBack) }) : "",
        ]
          .filter(Boolean)
          .join(" ")
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cr.passCancelFailed"));
    }
  }

  /** A manager lengthens a pass's end, with a reason kept in its history (lib/pass-validity.ts `extendPass`). */
  async function extend(pass: Pass) {
    const title = t("fx8.cr.passExtendTitle", { code: pass.code });
    const expiresOn = await askText({ title, label: t("fx8.cr.passExtendDate", { code: pass.code }), initial: pass.expiresOn, required: true, confirmLabel: t("c.next"), cancelLabel: t("c.neverMind") });
    if (!expiresOn) return;
    const reason = await askText({ title, label: t("fx8.cr.passExtendReason"), required: true, multiline: true, confirmLabel: t("fx8.cr.passExtend"), cancelLabel: t("c.neverMind") });
    if (!reason) return;
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/passes/${pass.id}/extend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expiresOn: expiresOn.trim(), reason }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("fx8.cr.passExtendFailed")));
      setNotice(t("fx8.cr.passExtended", { code: pass.code, date: data.pass.expiresOn }));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("fx8.cr.passExtendFailed"));
    }
  }

  const inputClass =
    "rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";

  return (
    <section id="venue-passes" className="scroll-mt-4 border-t border-slate-200 pt-6">
      <div className="flex items-center gap-2">
        <h2 className="text-lg font-bold">{t("cr.passesTitle")}</h2>
        <HelpTip place="credit.passes" venueId={venueId} />
      </div>
      <p className="mt-1 text-sm text-slate-600">
        {t("cr.passesIntro")}
      </p>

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

      {/* Nothing to sell at the counter until a manager sets passes up (OPS-14): said, to the desk and to the manager. */}
      {productsRead && products.length === 0 && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="nothing-to-sell">
          {may("passProducts") ? t("cr.nothingToSellManager") : t("cr.nothingToSellDesk")}
        </p>
      )}

      <form onSubmit={issue} className="mt-4 flex flex-wrap items-end gap-2">
        {venues.length > 1 && (
          <label className="flex flex-col text-xs font-medium text-slate-600">
            {t("c.venue")}
            <select
              value={venueId}
              onChange={(e) => setVenueId(Number(e.target.value))}
              className={`mt-1 w-52 ${inputClass}`}
            >
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.pass")}
          <select
            required
            value={productId}
            onChange={(e) => {
              setProductId(e.target.value);
              setOtherTerms(false);
            }}
            className={`mt-1 w-72 ${inputClass}`}
          >
            <option value="">{products.length > 0 ? t("p8b.prod.pick") : t("p8b.prod.noneYet")}</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {productTerms(t, p)} · {money(p.price)}
              </option>
            ))}
            {manager && <option value="custom">{t("p8b.prod.custom")}</option>}
          </select>
        </label>
        {product && manager && (
          <label className="flex items-center gap-1.5 self-center text-xs font-medium text-slate-600">
            <input
              type="checkbox"
              checked={otherTerms}
              onChange={(e) => {
                setOtherTerms(e.target.checked);
                if (e.target.checked) setForm({ ...form, price: String(product.price), expiresOn: "" });
              }}
              className="accent-brand-600"
            />
            {t("p8b.prod.otherTerms")}
          </label>
        )}
        {custom && (
        <>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.passName")}
          <input
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className={`mt-1 w-56 ${inputClass}`}
          />
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.sport")}
          <select
            value={form.sport}
            onChange={(e) => setForm({ ...form, sport: e.target.value })}
            className={`mt-1 w-40 ${inputClass}`}
          >
            <option value="">{t("cr.anySport")}</option>
            {sports.map((sp) => (
              <option key={sp} value={sp}>
                {sportLabel(t.customer, sp)}
              </option>
            ))}
          </select>
        </label>
        {coaches.length > 0 && (
          <label className="flex flex-col text-xs font-medium text-slate-600">
            {t("cr.for")}
            <select
              value={form.coachId}
              onChange={(e) => setForm({ ...form, coachId: e.target.value })}
              className={`mt-1 w-48 ${inputClass}`}
            >
              <option value="">{t("cr.courtTime")}</option>
              {coaches.map((c) => (
                <option key={c.id} value={c.id}>
                  {t("cr.lessonsWith", { name: c.name })}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.spends")}
          <select
            value={form.kind}
            onChange={(e) => setForm({ ...form, kind: e.target.value as "session" | "time" })}
            className={`mt-1 w-40 ${inputClass}`}
          >
            <option value="session">{t("cr.entries")}</option>
            <option value="time">{t("cr.courtTime")}</option>
          </select>
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("ent.cr.covers")}
          <select
            value={form.scope}
            onChange={(e) => setForm({ ...form, scope: e.target.value as BenefitScope })}
            className={`mt-1 w-56 ${inputClass}`}
          >
            <option value="booking">{t("ent.cr.scopeBooking")}</option>
            <option value="resource">{t("ent.cr.scopeResource")}</option>
            <option value="participant">{t("ent.cr.scopeParticipant")}</option>
            <option value="places">{t("ent.cr.scopePlaces")}</option>
          </select>
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {form.kind === "time" ? t("cr.hoursOfCourtTime") : t("cr.entries")}
          <input
            type="number"
            min={form.kind === "time" ? 0.25 : 1}
            step={form.kind === "time" ? 0.25 : 1}
            max={form.kind === "time" ? MAX_PASS_MINUTES / 60 : MAX_PASS_ENTRIES}
            required
            value={form.entries}
            onChange={(e) => setForm({ ...form, entries: e.target.value })}
            className={`mt-1 w-24 ${inputClass}`}
          />
        </label>
        {form.kind === "session" && (
          <label className="flex flex-col text-xs font-medium text-slate-600">
            {t("cr.entryCovers")}
            <input
              type="number"
              min={1}
              max={1440}
              placeholder={t("cr.wholeBooking")}
              value={form.entryMinutes}
              onChange={(e) => setForm({ ...form, entryMinutes: e.target.value })}
              className={`mt-1 w-32 ${inputClass}`}
            />
          </label>
        )}
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.longestBooking")}
          <input
            type="number"
            min={1}
            max={1440}
            placeholder={t("cr.any")}
            value={form.maxMinutes}
            onChange={(e) => setForm({ ...form, maxMinutes: e.target.value })}
            className={`mt-1 w-28 ${inputClass}`}
          />
        </label>
        </>
        )}
        {(custom || otherTerms) && (
          <>
            <label className="flex flex-col text-xs font-medium text-slate-600">
              {t("cr.price")}
              <input
                type="number"
                step={0.01}
                min={0}
                required
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                className={`mt-1 w-24 ${inputClass}`}
              />
            </label>
            <label className="flex flex-col text-xs font-medium text-slate-600">
              {t("cr.expires")}
              <input
                type="date"
                required={custom}
                min={todayLocal()}
                value={form.expiresOn}
                onChange={(e) => setForm({ ...form, expiresOn: e.target.value })}
                className={`mt-1 ${inputClass}`}
              />
              <StaffDateWords value={form.expiresOn} />
            </label>
            <label className="flex flex-col text-xs font-medium text-slate-600">
              {t("p8b.price.reason")}
              <input
                required
                minLength={5}
                maxLength={300}
                value={priceReason}
                onChange={(e) => setPriceReason(e.target.value)}
                placeholder={t("p8b.price.reasonExample")}
                className={`mt-1 w-64 ${inputClass}`}
              />
            </label>
          </>
        )}
        {product && !otherTerms && <p className="self-center text-xs text-slate-600">{t("p8b.prod.sellsAt", { price: money(product.price), days: product.validDays })}</p>}
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.holder")}
          <input
            required
            autoComplete="off"
            placeholder={t("c.name")}
            value={form.holderName}
            onChange={(e) => setForm({ ...form, holderName: e.target.value })}
            className={`mt-1 w-40 ${inputClass}`}
          />
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("c.phone")}
          <input
            required
            type="tel"
            inputMode="tel"
            autoComplete="off"
            placeholder={region().phone.example}
            value={form.holderPhone}
            onChange={(e) => setForm({ ...form, holderPhone: e.target.value })}
            className={`mt-1 w-36 ${inputClass}`}
          />
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.accountEmail")}
          <input
            type="email"
            autoComplete="off"
            placeholder="they@example.com"
            value={form.accountEmail}
            onChange={(e) => setForm({ ...form, accountEmail: e.target.value })}
            className={`mt-1 w-48 ${inputClass}`}
          />
        </label>
        {(product ? product.scope : form.scope) === "participant" && venueId > 0 && (
          <div className="w-full text-xs font-medium text-slate-500">
            {t("ent.cr.passFor")}
            <ParticipantPicker venueId={venueId} phone={form.holderPhone} guardianName={form.holderName} value={passFor} onChange={setPassFor} />
          </div>
        )}
        <MethodSelect value={via} onChange={setVia} required={price > 0} />
        <button
          type="submit"
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          {t("cr.sellPass")}
        </button>
      </form>

      {venueId > 0 && (
        <ManagerOnly may="passProducts">
          <PassProducts venueId={venueId} products={products} sports={sports} coaches={coaches} onChanged={() => void load()} />
        </ManagerOnly>
      )}

      <ListFilter
        query={query}
        onChange={setQuery}
        more={more}
        statuses={[
          { value: "active", label: "p8b.list.active" },
          { value: "lapsing", label: "p8b.list.lapsing" },
          { value: "used", label: "p8b.list.used" },
          { value: "expired", label: "p8b.list.expired" },
          { value: "cancelled", label: "p8b.list.cancelled" },
        ]}
      />

      <ScrollRegion label={t("cr.passesTitle")} className="mt-5 rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[760px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="px-3 py-2">{t("cr.code")}</th>
              <th className="px-3 py-2">{t("cr.pass")}</th>
              <th className="px-3 py-2">{t("cr.holder")}</th>
              <th className="px-3 py-2">{t("cr.left")}</th>
              <th className="px-3 py-2">{t("cr.expires")}</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {passes.map((pass) => (
              <tr key={pass.id} className="border-b border-slate-100 last:border-0">
                <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-semibold">
                  {pass.code}
                </td>
                <td className="px-3 py-2">
                  {pass.name}
                  <span className="ml-1 text-xs text-slate-500">
                    {pass.sport ? <ActivityGlyph sport={pass.sport} label={sportLabel(t.customer, pass.sport)} /> : t("cr.allSports")}
                    {pass.coachName && ` · ${t("cr.passLessonsWith", { name: pass.coachName })}`}
                    {pass.scope && pass.scope !== "booking" && ` · ${scopeLabel(t, pass.scope)}`}
                  </span>
                  <PriceSetNote set={(pass as Pass & { priceSet?: PriceSet | null }).priceSet ?? null} price={pass.price} />
                  {pass.boughtOnline && (
                    <span className="block text-xs text-brand-700">
                      {t("pso.list.boughtOnline", { gateway: pass.boughtOnline.gateway, reference: pass.boughtOnline.reference })}
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2">
                  {pass.holderName}
                  {pass.broughtAcross && (
                    <span title={t("imp.markerTitle")} data-testid="brought-across" className="ml-1 rounded-full bg-sky-100 px-1.5 text-xs font-medium text-sky-800">
                      {t("imp.marker")}
                    </span>
                  )}
                  {pass.holderParticipantName && <span className="block text-xs text-slate-600">{t("ent.cr.forName", { name: pass.holderParticipantName })}</span>}
                  <span className="block text-xs text-slate-500">{pass.holderPhone}</span>
                </td>
                <td className="whitespace-nowrap px-3 py-2">
                  <span className="font-semibold">{pass.remaining}</span>
                  <span className="text-slate-500">
                    {" "}
                    {pass.kind === "time"
                      ? t("cr.ofMinutes", { total: pass.entries })
                      : pass.entryMinutes
                        ? t("cr.ofEntriesOf", { total: pass.entries, minutes: pass.entryMinutes })
                        : t("cr.ofBookings", { total: pass.entries })}
                  </span>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-slate-600">{pass.expiresOn}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  {may("passExtend") && pass.status !== "void" && (
                    <button
                      onClick={() => extend(pass)}
                      className="mr-1 rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {t("fx8.cr.passExtend")}
                    </button>
                  )}
                  {pass.unusableReason ? (
                    <span className="text-xs text-slate-500">{t.say(pass.unusablePhrase, pass.unusableReason)}</span>
                  ) : (
                    may("passVoid") && (
                    <button
                      onClick={() => cancel(pass)}
                      className="rounded-md border border-red-200 px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                    >
                      {t("c.cancel")}
                    </button>
                    )
                  )}
                </td>
              </tr>
            ))}
            {passes.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                  {t("cr.noPasses")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </ScrollRegion>
      {confirmDialog}
      {askDialog}
    </section>
  );
}

/** A manager's price on a pass or membership, other than the list's (lib/counter-prices.ts). */
interface PriceSet {
  listPrice: number | null;
  reason: string;
  adminName: string;
}

/** Says, under a sale, that a manager set its price, against what, and why. */
function PriceSetNote({ set, price }: { set: PriceSet | null; price: number }) {
  const t = useStaffT();
  if (!set) return null;
  return (
    <span className="block text-xs text-amber-700">
      {set.listPrice === null
        ? t("p8b.price.setOffList", { price: money(price), who: set.adminName, reason: set.reason })
        : t("p8b.price.setFromList", { price: money(price), list: money(set.listPrice), who: set.adminName, reason: set.reason })}
    </span>
  );
}

const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;

/**
 * The weekdays and hours a new code is limited to, as `POST /api/admin/promos` takes them: none ticked is any day,
 * no times all day; an end at or before the start runs into the next morning, as peak hours do.
 */
function promoWindowBody(form: { days: number[]; fromTime: string; untilTime: string }) {
  const from = parseClock(form.fromTime);
  const until = parseClock(form.untilTime);
  return {
    days: form.days.length === 0 ? null : form.days,
    fromMin: from,
    untilMin: until === null || from === null ? until : until <= from ? until + 1440 : until,
  };
}

/** " · Mon–Fri 09:00–17:00": when an off-peak code may be used. */
function promoWindowChip(t: StaffT, p: PromoCode): string {
  const days = p.days && p.days.length > 0 ? WEEK.filter((d) => p.days!.includes(d)).map((d) => t(`pk.day.${d}`)).join(" ") : "";
  const hours = p.fromMin != null && p.untilMin != null ? `${clockOf(p.fromMin)}–${clockOf(p.untilMin)}` : "";
  return days || hours ? ` · ${t("cr.promoOnly", { when: [days, hours].filter(Boolean).join(" ") })}` : "";
}

/** Create and withdraw the venue's promo codes. */
export function PromosPanel({ venues }: { venues: ManagedVenue[] }) {
  const t = useStaffT();
  const [confirmDialog, ask] = useConfirm();
  // Making, withdrawing and combining promo codes are a manager's (lib/roles.ts).
  const may = useStaffMay();
  const [venueId, setVenueId] = useDashboardVenue(venues);
  const [opportunityDraft, setOpportunityDraft] = useState(() => {
    const day = placeParam("oppDay"), hour = placeParam("oppHour");
    const target = Number(placeParam("venue"));
    return may("promos") && day !== null && hour !== null && /^\d+$/.test(day) && /^\d+$/.test(hour) && target === venueId && venues.some((v) => v.id === target) ? opportunityPromoWindow(Number(day), Number(hour)) : null;
  });
  const [promos, setPromos] = useState<PromoCode[]>([]);
  // Codes migration 0413 set aside where two already shared a name at a branch (lib/promo-names.ts): said beside each.
  const [setAside, setSetAside] = useState<SetAsideName[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useAnnounce(error);
  // What an action did is said as well as shown (docs/development/design-system.md#announcing).
  useEffect(() => {
    if (notice) announce(notice);
  }, [notice]);
  const [form, setForm] = useState<PromoForm>({
    code: "",
    description: "",
    kind: "percent",
    value: "20",
    sport: "",
    minHours: "1",
    validFrom: todayLocal(),
    validTo: "",
    maxUses: "",
    // Once each to begin with: a code passed round should not go to one person's every booking.
    maxPerCustomer: "1",
    // Not with a concession price unless said (lib/discounts.ts).
    combinable: false,
    // An off-peak code: no days ticked is any day; no times is all day (the venue's time).
    days: opportunityDraft?.days ?? [],
    fromTime: opportunityDraft?.fromTime ?? "",
    untilTime: opportunityDraft?.untilTime ?? "",
    // Only for a customer's first booking here (or at any branch, for a code that covers others).
    firstTime: false,
    // Other branches of the business where it is also good.
    branchIds: [] as number[],
  });
  // Consume the draft parameters once so visiting Credit later does not resurrect them.
  useEffect(() => {
    if (placeParam("oppDay") !== null || placeParam("oppHour") !== null) setPlaceParams({ oppDay: null, oppHour: null });
    if (opportunityDraft) document.getElementById("venue-promotions")?.scrollIntoView?.({ block: "start" });
    // The draft is intentionally consumed only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Whether a concession price and a code go together at this venue: never (one discount at a time), or where the code allows.
  const [stacking, setStacking] = useState<"never" | "promotion">("never");
  // The business's other branches this member of staff manages: a new code may also cover them.
  const [branches, setBranches] = useState<{ id: number; name: string }[]>([]);
  // The code a form was filled from (*Duplicate*): said above the form until it is created or started afresh.
  const [copiedFrom, setCopiedFrom] = useState<string | null>(null);
  const codeField = useRef<HTMLInputElement>(null);

  const venue = venues.find((v) => v.id === venueId) ?? null;
  const sports = [...new Set((venue?.courts ?? []).map((c) => c.sport))];

  const load = useCallback(async () => {
    if (!venueId) return;
    const res = await fetch(`/api/admin/promos?venueId=${venueId}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = await readJson(res);
    setPromos(data.promos);
    setStacking(data.stacking === "promotion" ? "promotion" : "never");
    setBranches(Array.isArray(data.branches) ? data.branches : []);
    setSetAside(Array.isArray(data.setAside) ? data.setAside : []);
  }, [venueId]);

  /** A new code's form filled from this one, for checking before it is created (lib/promo-math.ts `promoCopyForm`). */
  function duplicate(p: PromoCode) {
    setOpportunityDraft(null);
    setError(null);
    setForm(promoCopyForm(p, todayLocal(), promos.map((c) => c.code), branches.map((b) => b.id)));
    setCopiedFrom(p.code);
    setNotice(null);
    announce(t("cr.promoCopied", { code: p.code }));
    codeField.current?.scrollIntoView?.({ block: "center" });
    codeField.current?.focus();
  }

  function startAfresh() {
    setCopiedFrom(null);
    setForm({ ...form, code: "", description: "", firstTime: false, branchIds: [] });
  }

  useEffect(() => {
    load();
  }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/promos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          venueId,
          code: form.code,
          description: form.description,
          kind: form.kind,
          value: Number(form.value),
          sport: form.sport || null,
          minHours: Number(form.minHours),
          validFrom: form.validFrom,
          validTo: form.validTo,
          maxUses: form.maxUses === "" ? null : Number(form.maxUses),
          maxPerCustomer: form.maxPerCustomer === "" ? null : Number(form.maxPerCustomer),
          combinable: form.combinable,
          ...promoWindowBody(form),
          firstTime: form.firstTime,
          branchIds: form.branchIds.filter((id) => branches.some((b) => b.id === id)),
          ...(copiedFrom ? { copiedFrom } : {}),
        }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("cr.promoCreateFailed")));
      setNotice(t("cr.promoLive", { code: data.promo.code }));
      setOpportunityDraft(null);
      setCopiedFrom(null);
      setForm({ ...form, code: "", description: "" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cr.promoCreateFailed"));
    }
  }

  async function saveStacking(value: "never" | "promotion") {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/promos/stacking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, stacking: value }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("stk.stackingFailed")));
      setStacking(data.stacking);
      setNotice(t("stk.stackingSaved", { rule: t(data.stacking === "promotion" ? "stk.stackingPromotion" : "stk.stackingNever") }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("stk.stackingFailed"));
    }
  }

  async function withdraw(promo: PromoCode) {
    if (!(await ask({ title: t("cr.promoWithdrawTitle", { code: promo.code }), body: t("cr.promoWithdrawBody"), confirmLabel: t("cr.withdraw"), cancelLabel: t("c.neverMind"), tone: "danger" }))) return;
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/promos/${promo.id}/void`, { method: "POST" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("cr.promoWithdrawFailed")));
      setNotice(t("cr.promoWithdrawn", { code: promo.code }));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cr.promoWithdrawFailed"));
    }
  }

  const inputClass =
    "rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";

  return (
    <section id="venue-promotions" className="scroll-mt-4 border-t border-slate-200 pt-6">
      <div className="flex items-center gap-2">
        <h2 className="text-lg font-bold">{t("cr.promosTitle")}</h2>
        <HelpTip place="credit.promos" venueId={venueId} />
      </div>
      <p className="mt-1 text-sm text-slate-600">
        {t("cr.promosIntro")}
      </p>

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

      <ManagerOnly may="promos">
        {opportunityDraft && <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600" data-testid="opportunity-promo-draft"><span>{t("rpt.opp.draftNote")}</span><button type="button" className="text-brand-700 underline" onClick={() => { setOpportunityDraft(null); setForm((old) => ({ ...old, days: [], fromTime: "", untilTime: "" })); }}>{t("rpt.opp.clearDraft")}</button></div>}
      {copiedFrom && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs text-brand-900" data-testid="promo-copy-note">
          <span>{t("cr.promoCopyNote", { code: copiedFrom })}</span>
          <button type="button" onClick={startAfresh} className="font-medium text-brand-700 underline">
            {t("cr.promoCopyCancel")}
          </button>
        </div>
      )}
      <form onSubmit={create} className="mt-4 flex flex-wrap items-end gap-2">
        {venues.length > 1 && (
          <label className="flex flex-col text-xs font-medium text-slate-600">
            {t("c.venue")}
            <select
              value={venueId}
              onChange={(e) => { setVenueId(Number(e.target.value)); if (opportunityDraft) { setOpportunityDraft(null); setForm((old) => ({ ...old, days: [], fromTime: "", untilTime: "" })); } }}
              className={`mt-1 w-52 ${inputClass}`}
            >
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.code")}
          <input
            required
            ref={codeField}
            value={form.code}
            onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
            placeholder="RAYA20"
            className={`mt-1 w-32 font-mono ${inputClass}`}
          />
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.promoFor")}
          <input
            required
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder={t("cr.promoExample")}
            className={`mt-1 w-56 ${inputClass}`}
          />
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.type")}
          <select
            value={form.kind}
            onChange={(e) => setForm({ ...form, kind: e.target.value })}
            className={`mt-1 w-28 ${inputClass}`}
          >
            <option value="percent">{t("cr.percentOff")}</option>
            <option value="amount">{t("cr.amountOff")}</option>
          </select>
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {form.kind === "percent" ? t("cr.percent") : t("cr.ringgit")}
          <input
            type="number"
            min={1}
            max={form.kind === "percent" ? MAX_PROMO_PERCENT : MAX_PROMO_AMOUNT}
            required
            value={form.value}
            onChange={(e) => setForm({ ...form, value: e.target.value })}
            className={`mt-1 w-24 ${inputClass}`}
          />
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.sport")}
          <select
            value={form.sport}
            onChange={(e) => setForm({ ...form, sport: e.target.value })}
            className={`mt-1 w-36 ${inputClass}`}
          >
            <option value="">{t("cr.anySport")}</option>
            {sports.map((sp) => (
              <option key={sp} value={sp}>
                {sportLabel(t.customer, sp)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.minHours")}
          <input
            type="number"
            min={1}
            max={MAX_HOURS_PER_BOOKING}
            value={form.minHours}
            onChange={(e) => setForm({ ...form, minHours: e.target.value })}
            className={`mt-1 w-24 ${inputClass}`}
          />
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("c.from")}
          <input
            type="date"
            required
            value={form.validFrom}
            onChange={(e) => setForm({ ...form, validFrom: e.target.value })}
            className={`mt-1 ${inputClass}`}
          />
          <StaffDateWords value={form.validFrom} />
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("c.until")}
          <input
            type="date"
            required
            min={form.validFrom}
            value={form.validTo}
            onChange={(e) => setForm({ ...form, validTo: e.target.value })}
            className={`mt-1 ${inputClass}`}
          />
          <StaffDateWords value={form.validTo} />
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.limit")}
          <input
            type="number"
            min={1}
            value={form.maxUses}
            onChange={(e) => setForm({ ...form, maxUses: e.target.value })}
            placeholder="∞"
            title={t("cr.limitHint")}
            className={`mt-1 w-20 ${inputClass}`}
          />
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.perCustomer")}
          <input
            type="number"
            min={1}
            value={form.maxPerCustomer}
            onChange={(e) => setForm({ ...form, maxPerCustomer: e.target.value })}
            placeholder="∞"
            title={t("cr.perCustomerHint")}
            className={`mt-1 w-20 ${inputClass}`}
          />
        </label>
        <fieldset className="flex flex-col text-xs font-medium text-slate-600" title={t("cr.promoDaysHint")}>
          <legend>{t("cr.promoDays")}</legend>
          <span className="mt-1 flex flex-wrap gap-1">
            {WEEK.map((d) => {
              const on = form.days.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setForm({ ...form, days: on ? form.days.filter((x) => x !== d) : [...form.days, d] })}
                  className={`rounded-md border px-1.5 py-1 text-xs font-medium ${on ? "border-brand-600 bg-brand-50 text-brand-800" : "border-slate-300 text-slate-600"}`}
                >
                  {t(`pk.day.${d}`)}
                </button>
              );
            })}
          </span>
        </fieldset>
        <label className="flex flex-col text-xs font-medium text-slate-600" title={t("cr.promoHoursHint")}>
          {t("cr.promoHoursFrom")}
          <input type="time" step={60} value={form.fromTime} onChange={(e) => setForm({ ...form, fromTime: e.target.value })} className={`mt-1 ${inputClass}`} />
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600" title={t("cr.promoHoursHint")}>
          {t("cr.promoHoursUntil")}
          <input type="time" step={60} value={form.untilTime} onChange={(e) => setForm({ ...form, untilTime: e.target.value })} className={`mt-1 ${inputClass}`} />
        </label>
        <label className="flex items-center gap-1.5 self-center text-xs font-medium text-fg-muted" title={t("stk.combinableHint")}>
          <input
            type="checkbox"
            checked={form.combinable}
            onChange={(e) => setForm({ ...form, combinable: e.target.checked })}
            className="accent-brand-600"
          />
          {t("stk.combinable")}
        </label>
        <label className="flex items-center gap-1.5 self-center text-xs font-medium text-fg-muted" title={t("cr.firstTimeHint")}>
          <input
            type="checkbox"
            checked={form.firstTime}
            onChange={(e) => setForm({ ...form, firstTime: e.target.checked })}
            className="accent-brand-600"
          />
          {t("cr.firstTime")}
        </label>
        {branches.length > 0 && (
          <fieldset className="flex flex-col text-xs font-medium text-slate-600" title={t("cr.alsoAtHint")}>
            <legend>{t("cr.alsoAt")}</legend>
            <span className="mt-1 flex flex-wrap gap-2">
              {branches.map((b) => (
                <label key={b.id} className="flex items-center gap-1 font-normal text-slate-700">
                  <input
                    type="checkbox"
                    checked={form.branchIds.includes(b.id)}
                    onChange={(e) =>
                      setForm({ ...form, branchIds: e.target.checked ? [...form.branchIds, b.id] : form.branchIds.filter((id) => id !== b.id) })
                    }
                    className="accent-brand-600"
                  />
                  {b.name}
                </label>
              ))}
            </span>
          </fieldset>
        )}
        <button
          type="submit"
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          {t("cr.createCode")}
        </button>
      </form>
      </ManagerOnly>

      <ManagerOnly may="promoStacking" note={false}>
      <div className="mt-3 text-xs text-slate-600">
        <label className="flex flex-wrap items-center gap-2 font-medium">
          {t("stk.stacking")}
          <select
            value={stacking}
            onChange={(e) => saveStacking(e.target.value === "promotion" ? "promotion" : "never")}
            className={inputClass}
          >
            <option value="never">{t("stk.stackingNever")}</option>
            <option value="promotion">{t("stk.stackingPromotion")}</option>
          </select>
        </label>
        <p className="mt-1 text-slate-500">{t("stk.stackingNote")}</p>
      </div>
      </ManagerOnly>

      <ScrollRegion label={t("cr.promosTitle")} className="mt-5 rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="px-3 py-2">{t("cr.code")}</th>
              <th className="px-3 py-2">{t("cr.promoFor")}</th>
              <th className="px-3 py-2">{t("cr.takesOff")}</th>
              <th className="px-3 py-2">{t("cr.used")}</th>
              <th className="px-3 py-2">{t("cr.runs")}</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {promos.map((p) => (
              <tr key={p.id} className="border-b border-slate-100 last:border-0">
                <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-semibold">
                  {p.code}
                </td>
                <td className="px-3 py-2">
                  {p.description}
                  <span className="ml-1 text-xs text-slate-500">
                    {p.sport ? <ActivityGlyph sport={p.sport} label={sportLabel(t.customer, p.sport)} /> : t("cr.allSports")}
                    {p.minHours > 1 ? ` · ${t("cr.minHoursShort", { n: p.minHours })}` : ""}
                    {p.combinable ? ` · ${t("stk.combinableChip")}` : ""}
                    {promoWindowChip(t, p)}
                    {p.firstTime ? ` · ${t("cr.firstTimeChip")}` : ""}
                    {p.venueId !== venueId
                      ? ` · ${t("cr.promoFromBranch", { name: p.venueName })}`
                      : (p.branches ?? []).length > 0
                        ? ` · ${t("cr.alsoAtChip", { names: p.branches!.map((b) => b.name).join(", ") })}`
                        : ""}
                  </span>
                  {setAside.filter((x) => x.setAsidePromoId === p.id).map((x) => (
                    <span key={x.venueId} className="mt-1 block text-xs text-amber-900" data-testid="promo-set-aside">
                      {x.venueId === venueId
                        ? t("cr.promoSetAsideHere", { code: x.code, n: x.usesThere })
                        : t("cr.promoSetAsideAt", { code: x.code, name: x.venueName, n: x.usesThere })}
                    </span>
                  ))}
                </td>
                <td className="whitespace-nowrap px-3 py-2 font-semibold">
                  {p.kind === "percent" ? `${p.value}%` : `${money(p.value)}`}
                </td>
                <td className="whitespace-nowrap px-3 py-2">
                  {p.used}
                  <span className="text-slate-500"> / {p.maxUses ?? "∞"}</span>
                  {p.maxPerCustomer !== null && <span className="block text-xs text-slate-500">{t("cr.perCustomerCount", { n: p.maxPerCustomer })}</span>}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-slate-600">
                  {/* In words, as every staff screen writes a day: never 2026-12-15. */}
                  {p.validFrom === p.validTo ? longDate(p.validFrom, t.locale) : `${longDate(p.validFrom, t.locale)} → ${longDate(p.validTo, t.locale)}`}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  {p.unusableReason ? (
                    <span className="text-xs text-slate-500">{t.say(p.unusablePhrase, p.unusableReason)}</span>
                  ) : (
                    // Withdrawn by the branch that made it.
                    may("promoVoid") && p.venueId === venueId && (
                    <button
                      onClick={() => withdraw(p)}
                      className="rounded-md border border-red-200 px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                    >
                      {t("cr.withdraw")}
                    </button>
                    )
                  )}
                  {/* A new code from this one's terms, checked before it is created; this one stays as issued. */}
                  {may("promos") && (
                    <button
                      onClick={() => duplicate(p)}
                      aria-label={t("cr.promoDuplicateLabel", { code: p.code })}
                      className="ml-2 rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      data-testid="promo-duplicate"
                    >
                      {t("cr.promoDuplicate")}
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {promos.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                  {t("cr.noPromos")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </ScrollRegion>
      {confirmDialog}
    </section>
  );
}

/** Sell and cancel memberships at the counter. */
function MembershipsPanel({ venues }: { venues: ManagedVenue[] }) {
  const t = useStaffT();
  const [askDialog, askText] = useAskText();
  const [venueId, setVenueId] = useDashboardVenue(venues);
  const [members, setMembers] = useState<Membership[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useAnnounce(error);
  // What an action did is said as well as shown (docs/development/design-system.md#announcing).
  useEffect(() => {
    if (notice) announce(notice);
  }, [notice]);
  // The membership a manager is cancelling: what goes back is chosen there, with its amount shown first (MembershipCancel).
  const [cancelling, setCancelling] = useState<number | null>(null);
  const [form, setForm] = useState({
    holderName: "",
    holderPhone: "",
    accountEmail: "",
    startsOn: todayLocal(),
    expiresOn: "",
    price: "300",
    tierId: "",
  });
  // Whose it is (a participant the holder acts for, or the holder themself), and the dependants a family one names.
  const [memberFor, setMemberFor] = useState<PickedParticipant | null>(null);
  const [covers, setCovers] = useState<PickedParticipant[]>([]);
  const [coverPick, setCoverPick] = useState<PickedParticipant | null>(null);
  // The venue's plans: a membership is sold on one, at its fee and for its months (X1-19).
  const [tiers, setTiers] = useState<Plan[]>([]);
  const role = useStaffRole();
  const manager = role?.role === "manager";
  // Cancelling, giving days back and the venue's lists are a manager's (lib/roles.ts).
  const may = useStaffMay();
  // A manager's other fee or term, or no plan: with the reason.
  const [otherTerms, setOtherTerms] = useState(false);
  const [priceReason, setPriceReason] = useState("");
  const [via, setVia] = useState<CounterMethod | "">("");
  // Found by code, name or number, by status ("lapsing within 30 days" among them), a page at a time (X1-7).
  const [query, setQuery] = useState<ListQuery>(() => placeParam("review") === "memberships" && Number(placeParam("venue")) === venueId ? { ...FIRST_PAGE, status: "lapsing" } : FIRST_PAGE);
  useEffect(() => {
    if (placeParam("review") !== "memberships") return;
    setPlaceParams({ review: null });
    document.getElementById("venue-memberships")?.scrollIntoView?.({ block: "start" });
  }, []);
  const [more, setMore] = useState(false);
  const plan = tiers.find((p) => String(p.id) === form.tierId) ?? null;
  const ownTerms = !plan || otherTerms;
  const fee = plan && !otherTerms ? plan.price : Number(form.price);

  const load = useCallback(async () => {
    if (!venueId) return;
    const res = await fetch(`/api/admin/memberships?venueId=${venueId}${listParams(query)}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = await readJson(res);
    setMembers(data.memberships);
    setMore(data.more === true);
    const plans = await fetch(`/api/admin/membership-plans?venueId=${venueId}`, { cache: "no-store" });
    if (plans.ok) setTiers((await readJson(plans)).plans);
  }, [venueId, query]);

  useEffect(() => {
    load();
  }, [load]);

  async function sell(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!plan && !manager) return setError(t("p8b.plan.choose"));
    if (fee > 0 && !via) return setError(t("p8b.via.say"));
    try {
      const res = await fetch("/api/admin/memberships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          venueId,
          holderName: form.holderName,
          holderPhone: form.holderPhone,
          accountEmail: form.accountEmail.trim() || undefined,
          startsOn: form.startsOn,
          // On a plan: its fee and months, unless a manager says otherwise, with the reason.
          ...(ownTerms ? { expiresOn: form.expiresOn || undefined, price: Number(form.price), priceReason } : {}),
          ...(plan ? { tierId: plan.id } : {}),
          ...(via ? { via } : {}),
          ...(memberFor ? { holderParticipantId: memberFor.id } : {}),
          ...(covers.length > 0 ? { covers: covers.map((c) => c.id) } : {}),
        }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("cr.memberSellFailed")));
      setNotice(t("cr.memberSold", { code: data.membership.code, name: data.membership.holderParticipantName ?? data.membership.holderName }));
      setForm({ ...form, holderName: "", holderPhone: "", accountEmail: "" });
      setMemberFor(null);
      setCovers([]);
      setVia("");
      setPriceReason("");
      setOtherTerms(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("cr.memberSellFailed"));
    }
  }

  /** Days given back: an injury, time away, a long closure. */
  async function extend(m: Membership) {
    const title = t("cr.extendTitle", { name: m.holderName, code: m.code });
    const answer = await askText({
      title,
      body: t("cr.extendBody", { date: longDate(m.expiresOn, t.locale) }),
      label: t("cr.extendLabel"),
      initial: "14",
      confirmLabel: t("c.next"),
      cancelLabel: t("c.neverMind"),
    });
    if (answer === null) return;
    // The reason is optional: skipped, the days are given without one.
    const reason = (await askText({ title, label: t("cr.extendReason"), multiline: true, confirmLabel: t("cr.giveDaysBack"), cancelLabel: t("c.skip") })) ?? "";
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/admin/memberships/${m.id}/extend`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ days: Number(answer), reason }),
    });
    const data = await readJson(res).catch(() => ({}));
    if (!res.ok) return setError(t.err(data, t("cr.extendFailed")));
    setNotice(t("cr.extended", { code: m.code, date: data.membership.expiresOn }));
    await load();
  }

  const intro = t("cr.membershipsIntro").split("{section}");
  const inputClass =
    "rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";

  return (
    <section id="venue-memberships" className="scroll-mt-4 border-t border-slate-200 pt-6">
      <div className="flex items-center gap-2">
        <h2 className="text-lg font-bold">{t("cr.membershipsTitle")}</h2>
        <HelpTip place="credit.memberships" venueId={venueId} />
      </div>
      <p className="mt-1 text-sm text-slate-600">
        {intro[0]}
        <strong>{t("cr.courtsAndRates")}</strong>
        {intro[1]}
      </p>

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

      {/* Members' requests to freeze their membership (lib/membership-freezes.ts): a manager decides. */}
      {venueId > 0 && <MembershipFreezeQueue venueId={venueId} onDecided={load} />}

      <form onSubmit={sell} className="mt-4 flex flex-wrap items-end gap-2">
        {venues.length > 1 && (
          <label className="flex flex-col text-xs font-medium text-slate-600">
            {t("c.venue")}
            <select
              value={venueId}
              onChange={(e) => setVenueId(Number(e.target.value))}
              className={`mt-1 w-52 ${inputClass}`}
            >
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.member")}
          <input
            required
            autoComplete="off"
            placeholder={t("c.name")}
            value={form.holderName}
            onChange={(e) => setForm({ ...form, holderName: e.target.value })}
            className={`mt-1 w-44 ${inputClass}`}
          />
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("c.phone")}
          <input
            required
            type="tel"
            inputMode="tel"
            autoComplete="off"
            placeholder={region().phone.example}
            value={form.holderPhone}
            onChange={(e) => setForm({ ...form, holderPhone: e.target.value })}
            className={`mt-1 w-36 ${inputClass}`}
          />
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.plan")}
          <select
            value={form.tierId}
            onChange={(e) => {
              setForm({ ...form, tierId: e.target.value });
              setOtherTerms(false);
            }}
            className={`mt-1 w-72 ${inputClass}`}
          >
            <option value="">{manager ? t("p8b.plan.none") : tiers.length > 0 ? t("p8b.plan.pick") : t("p8b.plan.noneYet")}</option>
            {tiers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {t.plural("cr.months", p.months)} · {money(p.price)} ({tierBenefits(t, p)})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("c.from")}
          <input
            type="date"
            required
            value={form.startsOn}
            onChange={(e) => setForm({ ...form, startsOn: e.target.value })}
            className={`mt-1 ${inputClass}`}
          />
          <StaffDateWords value={form.startsOn} />
        </label>
        {plan && manager && (
          <label className="flex items-center gap-1.5 self-center text-xs font-medium text-slate-600">
            <input
              type="checkbox"
              checked={otherTerms}
              onChange={(e) => {
                setOtherTerms(e.target.checked);
                if (e.target.checked) setForm({ ...form, price: String(plan.price), expiresOn: "" });
              }}
              className="accent-brand-600"
            />
            {t("p8b.plan.otherTerms")}
          </label>
        )}
        {plan && !otherTerms && <p className="self-center text-xs text-slate-600">{t("p8b.plan.sellsAt", { price: money(plan.price), months: plan.months })}</p>}
        {ownTerms && (plan || manager) && (
          <>
            <label className="flex flex-col text-xs font-medium text-slate-600">
              {t("c.until")}
              <input
                type="date"
                required={!plan}
                min={form.startsOn}
                value={form.expiresOn}
                onChange={(e) => setForm({ ...form, expiresOn: e.target.value })}
                className={`mt-1 ${inputClass}`}
              />
              <StaffDateWords value={form.expiresOn} />
            </label>
            <label className="flex flex-col text-xs font-medium text-slate-600">
              {t("cr.fee")}
              <input
                type="number"
                step={0.01}
                min={0}
                required
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                className={`mt-1 w-24 ${inputClass}`}
              />
            </label>
            <label className="flex flex-col text-xs font-medium text-slate-600">
              {t("p8b.price.reason")}
              <input
                required
                minLength={5}
                maxLength={300}
                value={priceReason}
                onChange={(e) => setPriceReason(e.target.value)}
                placeholder={t("p8b.price.reasonExample")}
                className={`mt-1 w-64 ${inputClass}`}
              />
            </label>
          </>
        )}
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.accountEmail")}
          <input
            type="email"
            autoComplete="off"
            placeholder="they@example.com"
            value={form.accountEmail}
            onChange={(e) => setForm({ ...form, accountEmail: e.target.value })}
            className={`mt-1 w-48 ${inputClass}`}
          />
        </label>
        {venueId > 0 && (
          <div className="grid w-full gap-2 text-xs font-medium text-slate-500 sm:grid-cols-2">
            <div>
              {t("ent.cr.memberFor")}
              <ParticipantPicker venueId={venueId} phone={form.holderPhone} guardianName={form.holderName} value={memberFor} onChange={setMemberFor} />
            </div>
            <div>
              {t("ent.cr.alsoCovers")}
              <ParticipantPicker venueId={venueId} phone={form.holderPhone} guardianName={form.holderName} value={coverPick} onChange={setCoverPick} />
              <button
                type="button"
                disabled={!coverPick || covers.some((c) => c.id === coverPick.id) || coverPick.id === memberFor?.id}
                onClick={() => {
                  if (coverPick) setCovers([...covers, coverPick]);
                  setCoverPick(null);
                }}
                className="mt-1 rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {t("ent.cr.addCovered")}
              </button>
              {covers.length > 0 && (
                <ul className="mt-1 flex flex-wrap gap-1">
                  {covers.map((c) => (
                    <li key={c.id} className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">
                      {c.displayName}{" "}
                      <button type="button" onClick={() => setCovers(covers.filter((x) => x.id !== c.id))} aria-label={t("ent.cr.removeCovered", { name: c.displayName })}>
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
        <MethodSelect value={via} onChange={setVia} required={fee > 0} />
        <button
          type="submit"
          disabled={!plan && !manager}
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
        >
          {t("cr.sellMembership")}
        </button>
      </form>

      {venueId > 0 && (
        <ManagerOnly may="membershipPlans">
          <MembershipPlans venueId={venueId} sports={[...new Set((venues.find((v) => v.id === venueId)?.courts ?? []).map((c) => c.sport))]} />
        </ManagerOnly>
      )}

      <ListFilter
        query={query}
        onChange={setQuery}
        more={more}
        statuses={[
          { value: "active", label: "p8b.list.active" },
          { value: "lapsing", label: "p8b.list.lapsing" },
          { value: "upcoming", label: "p8b.list.upcoming" },
          { value: "expired", label: "p8b.list.expired" },
          { value: "cancelled", label: "p8b.list.cancelled" },
        ]}
      />

      <ScrollRegion label={t("cr.membershipsTitle")} className="mt-5 rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[700px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="px-3 py-2">{t("cr.code")}</th>
              <th className="px-3 py-2">{t("cr.member")}</th>
              <th className="px-3 py-2">{t("cr.runs")}</th>
              <th className="px-3 py-2">{t("cr.feeHeading")}</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id} className="border-b border-slate-100 last:border-0">
                <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-semibold">
                  {m.code}
                  {m.broughtAcross && (
                    <span title={t("imp.markerTitle")} data-testid="brought-across" className="ml-1 rounded-full bg-sky-100 px-1.5 text-xs font-medium text-sky-800">
                      {t("imp.marker")}
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2">
                  {m.holderName}
                  <span className="block text-xs text-slate-500">
                    {m.holderPhone}
                    {m.tierName && ` · ${m.tierName}`}
                  </span>
                  {m.tierName && m.benefits && (
                    <span className="block text-xs text-slate-600" data-testid="membership-benefits">
                      {m.benefits.source === "backfilled"
                        ? t("mbr.cr.termsBackfilled", { benefits: tierBenefits(t, m.benefits) })
                        : t("mbr.cr.terms", { benefits: tierBenefits(t, m.benefits), v: m.benefits.version ?? "" })}
                      {m.benefits.version !== null && m.benefits.tierVersion !== null && m.benefits.tierVersion !== m.benefits.version && (
                        <span className="block text-amber-700">{t("mbr.cr.planChanged")}</span>
                      )}
                    </span>
                  )}
                  {m.holderParticipantName && <span className="block text-xs text-slate-600">{t("ent.cr.forName", { name: m.holderParticipantName })}</span>}
                  {m.covers && m.covers.length > 0 && (
                    <span className="block text-xs text-slate-600">{t("ent.cr.coversNames", { names: m.covers.map((c) => c.name).join(", ") })}</span>
                  )}
                  {m.covers && m.covers.length > 0 && <MembershipCovers membership={m} venueId={venueId} onChanged={load} />}
                  <MembershipSuspension membership={m} onChanged={load} />
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-slate-600">
                  {m.startsOn} → {m.expiresOn}
                </td>
                <td className="whitespace-nowrap px-3 py-2 font-semibold">
                  {money(m.price)}
                  {m.online && <span className="ml-1.5 rounded bg-violet-100 px-1.5 py-0.5 text-xs font-medium text-violet-700">{t("cr.onlineBadge")}</span>}
                  <span className="whitespace-normal font-normal">
                    <PriceSetNote set={(m as Membership & { priceSet?: PriceSet | null }).priceSet ?? null} price={m.price} />
                  </span>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  {m.unusableReason ? (
                    <span className="text-xs text-slate-500">{t.say(m.unusablePhrase, m.unusableReason)}</span>
                  ) : (
                    <>
                      {may("membershipExtend") && (
                      <button
                        onClick={() => extend(m)}
                        className="mr-1.5 rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {t("cr.giveDaysBack")}
                      </button>
                      )}
                      {may("membershipVoid") && (
                      <button
                        onClick={() => {
                          setError(null);
                          setNotice(null);
                          setCancelling(m.id);
                        }}
                        className="rounded-md border border-red-200 px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                      >
                        {t("c.cancel")}
                      </button>
                      )}
                      {may("membershipVoid") && cancelling === m.id && (
                        <MembershipCancel
                          membership={m}
                          onClose={() => setCancelling(null)}
                          onDone={(said) => {
                            setCancelling(null);
                            setNotice(said);
                            void load();
                          }}
                        />
                      )}
                    </>
                  )}
                </td>
              </tr>
            ))}
            {members.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-slate-500">
                  {t("cr.noMembers")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </ScrollRegion>
      {askDialog}
    </section>
  );
}

interface Plan {
  id: number;
  name: string;
  months: number;
  price: number;
  /** A tier's own benefits (lib/membership-plans.ts): this share of the public price, and how far ahead; null: the venue's. */
  ratePercent: number | null;
  aheadDays: number | null;
  /** What the member's price covers: the whole booking its member takes part in, or the members' own places only. */
  scope?: BenefitScope;
  /** Whom customers buy it for online (lib/membership-purchases.ts), and a family plan's limit besides its holder. */
  offeredFor?: OfferedFor;
  familyLimit?: number | null;
  /** A family plan's people put on in place of others per term (none by default; lib/membership-purchases.ts). */
  coverSwaps?: number;
  /** Whether a suspension moves its memberships' end by the days suspended (off by default; lib/membership-suspensions.ts). */
  extendOnSuspension?: boolean;
  /** Its members come in with no booking where a resource takes entries (off by default; lib/entries.ts). */
  admitsEntry?: boolean;
  admitsEntrySport?: string | null;
  /** The classes its members' places cost nothing in (none by default; lib/class-allowances.ts). */
  classesIncluded?: ClassesIncluded;
  /** The shortest and longest freeze its members may ask for (null: 7 and 90 days; lib/membership-freezes.ts). */
  freezeMinDays?: number | null;
  freezeMaxDays?: number | null;
}

const OFFERED_FOR: OfferedFor[] = ["account", "participant", "individual", "family"];
const OFFERED_FOR_LABELS: Record<OfferedFor, "mbo.cr.forAccount" | "mbo.cr.forParticipant" | "mbo.cr.forIndividual" | "mbo.cr.forFamily"> = {
  account: "mbo.cr.forAccount",
  participant: "mbo.cr.forParticipant",
  individual: "mbo.cr.forIndividual",
  family: "mbo.cr.forFamily",
};
/** A new family plan's limit until a manager chooses another. */
const DEFAULT_FAMILY_LIMIT = 4;

/** What a pass, a concession or a plan's price covers, in a few words (lib/entitlements.ts). */
function scopeLabel(t: StaffT, scope: BenefitScope): string {
  return t(scope === "resource" ? "ent.cr.scopeResource" : scope === "participant" ? "ent.cr.scopeParticipant" : scope === "places" ? "ent.cr.scopePlaces" : "ent.cr.scopeBooking");
}

const RATE_CHOICES = [95, 90, 85, 80, 75, 70, 60, 50];
const AHEAD_CHOICES = [7, 14, 21, 30, 45, 60, 90];

/** What a tier gives, in a few words. */
function tierBenefits(t: StaffT, p: Pick<Plan, "ratePercent" | "aheadDays">): string {
  const parts = [
    p.ratePercent !== null ? t("cr.tierPays", { percent: p.ratePercent }) : t("cr.tierMemberRates"),
    p.aheadDays !== null ? t("cr.tierBooksAhead", { days: p.aheadDays }) : null,
  ];
  return parts.filter(Boolean).join(", ");
}

/** Membership plans customers can join or renew on online, paid to the venue. */
function MembershipPlans({ venueId, sports }: { venueId: number; sports: string[] }) {
  const t = useStaffT();
  const [confirmDialog, ask] = useConfirm();
  // The venue's tab by the name on this account's tab bar (B92).
  const tabName = useTabName();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [online, setOnline] = useState(true);
  const [form, setForm] = useState({ name: "", months: "12", price: "", ratePercent: "", aheadDays: "" });
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/membership-plans?venueId=${venueId}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = await readJson(res);
    setPlans(data.plans);
    setOnline(data.online);
  }, [venueId]);

  useEffect(() => {
    load();
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const send = (confirmAboveMemberRate: boolean) =>
      fetch("/api/admin/membership-plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          venueId,
          name: form.name,
          months: Number(form.months),
          price: Number(form.price),
          ratePercent: form.ratePercent ? Number(form.ratePercent) : null,
          aheadDays: form.aheadDays ? Number(form.aheadDays) : null,
          ...(confirmAboveMemberRate ? { confirmAboveMemberRate: true } : {}),
        }),
      });
    let res = await send(false);
    let data = await readJson(res).catch(() => ({}));
    // A price level above a court's member rate: the server's warning, saved only when the manager confirms it.
    if (res.status === 409 && data.needsConfirm && (await ask({ title: t("cr.planAboveTitle"), body: t.err(data), confirmLabel: t("cr.planAboveGo"), cancelLabel: t("c.neverMind") }))) {
      res = await send(true);
      data = await readJson(res).catch(() => ({}));
    }
    if (!res.ok) return setError(t.err(data, t("cr.planAddFailed")));
    setForm({ name: "", months: "12", price: "", ratePercent: "", aheadDays: "" });
    await load();
  }

  async function benefits(
    plan: Plan,
    change: {
      ratePercent?: number | null;
      aheadDays?: number | null;
      scope?: BenefitScope;
      offeredFor?: OfferedFor;
      familyLimit?: number | null;
      coverSwaps?: number;
      extendOnSuspension?: boolean;
      admitsEntry?: boolean;
      classesIncluded?: ClassesIncluded;
      freezeDays?: { min: number | null; max: number | null };
    }
  ) {
    setError(null);
    const send = (confirmAboveMemberRate: boolean) =>
      fetch("/api/admin/membership-plans", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, id: plan.id, ratePercent: plan.ratePercent, aheadDays: plan.aheadDays, ...change, ...(confirmAboveMemberRate ? { confirmAboveMemberRate: true } : {}) }),
      });
    let res = await send(false);
    let data = await readJson(res).catch(() => ({}));
    // A price level above a court's member rate: the server's warning, saved only when the manager confirms it.
    if (res.status === 409 && data.needsConfirm && (await ask({ title: t("cr.planAboveTitle"), body: t.err(data), confirmLabel: t("cr.planAboveGo"), cancelLabel: t("c.neverMind") }))) {
      res = await send(true);
      data = await readJson(res).catch(() => ({}));
    }
    if (!res.ok) return setError(t.err(data, t("cr.planChangeFailed")));
    await load();
  }

  async function retire(plan: Plan) {
    if (!(await ask({ title: t("cr.planRetireTitle", { name: plan.name }), body: t("cr.planRetireBody"), confirmLabel: t("cr.stopOffering"), cancelLabel: t("c.neverMind") }))) return;
    setError(null);
    const res = await fetch(`/api/admin/membership-plans?venueId=${venueId}&id=${plan.id}`, { method: "DELETE" });
    const data = await readJson(res).catch(() => ({}));
    if (!res.ok) return setError(t.err(data, t("cr.planRetireFailed")));
    await load();
  }

  const inputClass = "rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";
  return (
    <div className="mt-5 rounded-xl border border-violet-200 bg-violet-50/40 p-4">
      <div className="flex items-center gap-2">
        <h3 className="font-semibold">{t("cr.plansTitle")}</h3>
        <HelpTip place="credit.plans" venueId={venueId} />
      </div>
      <p className="mt-0.5 text-sm text-slate-600">
        {t("cr.plansIntro")}
      </p>
      {!online && (
        <p className="mt-2 text-sm font-medium text-amber-700">
          {t("cr.plansNotShowing", { place: tabName("venues") })}
        </p>
      )}
      {error && <p className="mt-2 text-sm font-medium text-red-700">{error}</p>}
      {plans.length > 0 && (
        <ul className="mt-3 divide-y divide-violet-100 text-sm">
          {plans.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-1.5">
              <span>
                <span className="font-medium">{p.name}</span>{" "}
                <span className="text-slate-500">
                  · {t.plural("cr.months", p.months)} · {money(p.price)}
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                  {t("cr.membersPay")}
                  <select aria-label={t("q8b.l.memberRate")}
                    value={p.ratePercent ?? ""}
                    onChange={(e) => benefits(p, { ratePercent: e.target.value === "" ? null : Number(e.target.value) })}
                    className="rounded border border-slate-300 px-1 py-0.5"
                  >
                    <option value="">{t("cr.memberRateOption")}</option>
                    {RATE_CHOICES.map((r) => (
                      <option key={r} value={r}>
                        {t("cr.ofPublicPrice", { percent: r })}
                      </option>
                    ))}
                  </select>
                  {t("cr.andBook")}
                  <select aria-label={t("q8b.l.aheadDays")}
                    value={p.aheadDays ?? ""}
                    onChange={(e) => benefits(p, { aheadDays: e.target.value === "" ? null : Number(e.target.value) })}
                    className="rounded border border-slate-300 px-1 py-0.5"
                  >
                    <option value="">{t("cr.asFarAheadAsMembers")}</option>
                    {AHEAD_CHOICES.map((d) => (
                      <option key={d} value={d}>
                        {t("cr.daysAhead", { days: d })}
                      </option>
                    ))}
                  </select>
                  {t("ent.cr.planScope")}
                  <select aria-label={t("q8b.l.planScope")}
                    value={p.scope ?? "booking"}
                    onChange={(e) => benefits(p, { scope: e.target.value as BenefitScope })}
                    className="rounded border border-slate-300 px-1 py-0.5"
                  >
                    <option value="booking">{t("ent.cr.planScopeBooking")}</option>
                    <option value="participant">{t("ent.cr.planScopeOwn")}</option>
                  </select>
                  {t("mbo.cr.offeredFor")}
                  <select aria-label={t("q8b.l.offeredFor")}
                    value={p.offeredFor ?? "account"}
                    onChange={(e) => {
                      const offeredFor = e.target.value as OfferedFor;
                      benefits(p, { offeredFor, familyLimit: offeredFor === "family" ? (p.familyLimit ?? DEFAULT_FAMILY_LIMIT) : null });
                    }}
                    className="rounded border border-slate-300 px-1 py-0.5"
                  >
                    {OFFERED_FOR.map((f) => (
                      <option key={f} value={f}>
                        {t(OFFERED_FOR_LABELS[f])}
                      </option>
                    ))}
                  </select>
                  {p.offeredFor === "family" && (
                    <select aria-label={t("q8b.l.familyLimit")}
                      value={p.familyLimit ?? DEFAULT_FAMILY_LIMIT}
                      onChange={(e) => benefits(p, { familyLimit: Number(e.target.value) })}
                      className="rounded border border-slate-300 px-1 py-0.5"
                    >
                      {Array.from({ length: MAX_MEMBERSHIP_COVERS }, (_, i) => i + 1).map((n) => (
                        <option key={n} value={n}>
                          {t.plural("mbo.cr.upTo", n)}
                        </option>
                      ))}
                    </select>
                  )}
                  {p.offeredFor === "family" && (
                    <select aria-label={t("q8b.l.coverSwaps")}
                      value={p.coverSwaps ?? 0}
                      onChange={(e) => benefits(p, { coverSwaps: Number(e.target.value) })}
                      className="rounded border border-slate-300 px-1 py-0.5"
                    >
                      {Array.from({ length: MAX_MEMBERSHIP_COVERS + 1 }, (_, i) => i).map((n) => (
                        <option key={n} value={n}>
                          {n === 0 ? t("mb6.cr.noSwaps") : t.plural("mb6.cr.swaps", n)}
                        </option>
                      ))}
                    </select>
                  )}
                  <label className="inline-flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={p.extendOnSuspension === true}
                      onChange={(e) => benefits(p, { extendOnSuspension: e.target.checked })}
                    />
                    {t("ms7.cr.planExtends")}
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <input type="checkbox" checked={p.admitsEntry === true} onChange={(e) => benefits(p, { admitsEntry: e.target.checked })} />
                    {t("nbk.plan.admits")}
                  </label>
                  <PlanClassesIncluded
                    t={t}
                    value={p.classesIncluded ?? { kind: "none", perMonth: null, activities: null }}
                    sports={sports}
                    onChange={(classesIncluded) => benefits(p, { classesIncluded })}
                  />
                  <PlanFreezeDays t={t} min={p.freezeMinDays ?? null} max={p.freezeMaxDays ?? null} onChange={(freezeDays) => benefits(p, { freezeDays })} />
                </span>
              </span>
              <button
                onClick={() => retire(p)}
                className="rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-white"
              >
                {t("cr.stopOffering")}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="mt-3 flex flex-wrap items-end gap-2">
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.plan")}
          <input
            required
            placeholder={t("cr.planExample")}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className={`mt-1 w-40 ${inputClass}`}
          />
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.monthsField")}
          <input
            type="number"
            min={1}
            max={12}
            required
            value={form.months}
            onChange={(e) => setForm({ ...form, months: e.target.value })}
            className={`mt-1 w-20 ${inputClass}`}
          />
        </label>
        <label className="flex flex-col text-xs font-medium text-slate-600">
          {t("cr.fee")}
          <input
            type="number"
            step={0.01}
            min={1}
            required
            value={form.price}
            onChange={(e) => setForm({ ...form, price: e.target.value })}
            className={`mt-1 w-24 ${inputClass}`}
          />
        </label>
        <button type="submit" className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-700">
          {t("cr.addPlan")}
        </button>
      </form>
      {confirmDialog}
    </div>
  );
}
