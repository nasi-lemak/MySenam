"use client";

import { useEffect, useRef, useState } from "react";
import { withBookingPhone } from "@/lib/booking-phone";
import { readJson } from "@/lib/read-response";
import { COUNTER_METHODS, type CounterMethod } from "@/lib/types";
import { shortDate } from "@/lib/region";
import type { T } from "@/lib/i18n";
import type { KnownCustomer } from "@/lib/counter-lookup";
import { STAFF_TAP } from "@/components/ui/Button";

/**
 * The front desk's pieces of the booking form, at the counter only
 * (docs/features/venue-operations.md#a-walk-in-at-the-counter): the venue's
 * own customers found by the number as it is typed, *Book & paid* by the
 * method staff press (never assumed), and the way back to the day list. The
 * first two are the staff booking sheet's too (components/admin/WalkInSheet.tsx), and what was typed on that sheet
 * reaches this form when staff go on to it (`handOverDetails`).
 */

/** Digits typed before the venue's customers are looked up (lib/counter-lookup.ts `LOOKUP_MIN_DIGITS`). */
const FROM_DIGITS = 6;
/** Typing pauses this long before a lookup: a number typed at speed is one lookup, not ten. */
const PAUSE_MS = 350;

/** Leaving the page: one place, so a test can see where it would go. */
export const counterNavigation = {
  to(url: string): void {
    window.location.assign(url);
  },
};

/** Opened from the dashboard (`desk=1`): booked, the counter goes back to the day list. */
export function fromDesk(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("desk") === "1";
}

/** The day list on the booking's day with the booking picked out and scrolled to (components/admin/BookingsTab.tsx `found`). */
export function dayListUrl(date: string, code: string): string {
  return `/admin?tab=bookings&date=${encodeURIComponent(date)}&found=${encodeURIComponent(code)}`;
}

/** Where the staff booking sheet leaves what was typed for the full form: this browser tab's session storage only. */
const HANDED_KEY = "mysenam.deskDetails";
/** Details handed over are taken within this long, or not at all. */
const HANDED_MS = 10 * 60_000;

interface Handed {
  name: string;
  phone: string;
  email: string;
}

/**
 * The staff booking sheet's *Full booking form* (components/admin/WalkInSheet.tsx): the name, number and email typed
 * there go with it, never in the address (where they would stay in the browser's history and the server's logs), but
 * in this tab's session storage, for that venue, read once by the form opened from the dashboard (`takeHandedDetails`)
 * and gone after ten minutes. Nothing typed, nothing kept; storage refusing is a form to type again, as before.
 */
export function handOverDetails(venueId: number, d: Handed): void {
  try {
    if (d.name.trim() === "" && d.phone.trim() === "" && d.email.trim() === "") {
      window.sessionStorage.removeItem(HANDED_KEY);
      return;
    }
    window.sessionStorage.setItem(
      HANDED_KEY,
      JSON.stringify({ venueId, name: d.name.trim(), phone: d.phone.trim(), email: d.email.trim(), at: Date.now() })
    );
  } catch {
    // Nowhere to keep them: the full form is typed again.
  }
}

/** What the booking sheet handed over for this venue, taken (and so gone) as it is read; null for another venue or when stale. */
export function takeHandedDetails(venueId: number): Handed | null {
  try {
    const raw = window.sessionStorage.getItem(HANDED_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(HANDED_KEY);
    const d = JSON.parse(raw) as Partial<Handed> & { venueId?: unknown; at?: unknown };
    if (d.venueId !== venueId || typeof d.at !== "number" || Date.now() - d.at > HANDED_MS || d.at > Date.now() + 60_000) return null;
    const text = (v: unknown, most: number) => (typeof v === "string" ? v.slice(0, most) : "");
    return { name: text(d.name, 80), phone: text(d.phone, 20), email: text(d.email, 120) };
  } catch {
    return null;
  }
}

/**
 * The venue's own customers on the number being typed, offered to fill the
 * form with one tap: never filled in by itself, so one customer's details are
 * never put on the next one's booking unasked. The list follows the number:
 * typed on, it is looked up again; cleared, it goes.
 */
export function CounterLookup({
  t,
  venueId,
  phone,
  onUse,
}: {
  t: T;
  venueId: number;
  phone: string;
  onUse: (c: { name: string; phone: string; email: string }) => void;
}) {
  const [found, setFound] = useState<KnownCustomer[]>([]);
  const [failed, setFailed] = useState(false);
  // The number last filled in from the list: not offered again for the same number.
  const [used, setUsed] = useState<string | null>(null);
  const asked = useRef(0);
  const digits = phone.replace(/\D/g, "");
  useEffect(() => {
    const mine = ++asked.current;
    if (digits.length < FROM_DIGITS) {
      setFound([]);
      setFailed(false);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/customer-lookup?venueId=${venueId}`, withBookingPhone(digits));
        const data = res.ok ? await readJson(res) : null;
        if (mine !== asked.current) return;
        setFailed(!res.ok);
        setFound(Array.isArray(data?.customers) ? (data.customers as KnownCustomer[]) : []);
      } catch {
        if (mine === asked.current) {
          setFailed(true);
          setFound([]);
        }
      }
    }, PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [digits, venueId]);

  const offered = found.filter((c) => c.phone.replace(/\D/g, "") !== used);
  if (failed) return <p className="mt-1 w-full text-xs text-slate-500">{t("fd.form.lookupFailed")}</p>;
  if (offered.length === 0) return null;
  return (
    <div className="mt-2 w-full rounded-md border border-brand-200 bg-brand-50/60 p-2 text-xs text-slate-700" data-testid="counter-lookup">
      <div className="font-semibold text-brand-800">{t("fd.form.known")}</div>
      <ul className="mt-1 space-y-1">
        {offered.map((c) => (
          <li key={c.phone} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-medium text-slate-900">{c.name}</span>
            <span>{c.phone}</span>
            <span className="text-slate-500">{c.lastDate ? t("fd.form.lastBooked", { date: shortDate(c.lastDate, t.locale) }) : t("fd.form.broughtAcross")}</span>
            {c.strikes && c.strikes.count > 0 && (
              <span className={`rounded-full px-1.5 font-semibold ${c.strikes.count >= c.strikes.limit ? "bg-red-600 text-white" : "bg-amber-100 text-amber-800"}`}>
                {t("fd.form.strikes", { n: c.strikes.count, limit: c.strikes.limit })}
              </span>
            )}
            <span className={c.waiverSigned ? "text-emerald-700" : "text-amber-700"}>{c.waiverSigned ? t("fd.form.waiverYes") : t("fd.form.waiverNo")}</span>
            {c.note && <span className="w-full rounded bg-amber-50 px-1.5 py-0.5 text-amber-900 ring-1 ring-amber-200">{t("fd.form.note", { note: c.note })}</span>}
            <button
              type="button"
              onClick={() => {
                setUsed(c.phone.replace(/\D/g, ""));
                onUse({ name: c.name, phone: c.phone, email: c.email ?? "" });
              }}
              className={`ml-auto min-h-8 ${STAFF_TAP} rounded-md bg-brand-600 px-3 font-semibold text-white hover:bg-brand-700`}
            >
              {t("fd.form.use")}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** *Book & paid*: one button per way the counter takes money; pressing one is the method, so none is ever assumed. */
export function CounterPayButtons({ t, disabled, onPay }: { t: T; disabled: boolean; onPay: (via: CounterMethod, form: HTMLFormElement | null) => void }) {
  return (
    <div role="group" aria-label={t("fd.form.paidAs")} className="flex flex-wrap items-center gap-1.5" data-testid="counter-pay">
      <span className="text-xs font-medium text-slate-600">{t("fd.form.paidAs")}</span>
      {COUNTER_METHODS.map((m) => (
        <button
          key={m}
          type="button"
          disabled={disabled}
          onClick={(e) => onPay(m, e.currentTarget.form)}
          className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {t(`r9.form.via.${m}`)}
        </button>
      ))}
    </div>
  );
}
