"use client";

import Link from "next/link";
import { announce } from "@/components/ui/Announcer";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { readJson } from "@/lib/read-response";
import { withBookingPhone } from "@/lib/booking-phone";
import { clockTime, money, region, shortDate } from "@/lib/region";
import { formatHour } from "@/lib/time";

/** What `GET /api/bookings/renew` answers: what renewing the series would book, and each week's price at today's rates. */
interface Plan {
  seriesCode: string;
  code: string;
  lastDate: string;
  from: string;
  weeks: number;
  maxWeeks: number;
  venueName: string;
  courtName: string;
  startMin: number;
  endMin: number;
}

interface Renewed {
  booked: number;
  asked: number;
  skipped: string[];
  holdUntil: string | null;
  link: string | null;
}

/**
 * Renewing a weekly booking that ends soon (lib/series-renewal.ts): shown on a week of a series that is offered renewal, nothing
 * otherwise. The customer picks how many weeks (the series' own length to start with), sees about what they cost at today's
 * prices, and renews: a new weekly booking through `POST /api/bookings`, the weeks somebody else has taken skipped and named, and
 * held for payment where the venue holds bookings until paid. `open` starts it unfolded (the email's link).
 */
export function SeriesRenew({
  code,
  phone,
  signedIn,
  open: openAtFirst = false,
  timeZone,
  onRenewed,
}: {
  code: string;
  phone: string;
  /** Signed out, a weekly booking cannot be made (`SERIES_NEEDS_ACCOUNT`): the way to sign in is shown instead. */
  signedIn: boolean | null;
  open?: boolean;
  timeZone?: string;
  onRenewed?: () => void;
}) {
  const t = useT();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [prices, setPrices] = useState<(number | null)[]>([]);
  const [open, setOpen] = useState(openAtFirst);
  const [weeks, setWeeks] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Renewed | null>(null);
  // The check could not be made (too many lookups from this address, the server or the network): said, with a retry (B314).
  const [checkFailed, setCheckFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    let live = true;
    setPlan(null);
    setChecking(true);
    // The phone goes in its header, never the address (lib/booking-phone.ts, B152).
    fetch(`/api/bookings/renew?code=${encodeURIComponent(code)}`, withBookingPhone(phone))
      .then(async (res) => {
        const data = await readJson(res);
        if (!live) return;
        // Not offered (not found, not this customer's to manage, not yet, renewed, too late): nothing to show.
        setCheckFailed(res.status === 429 || res.status >= 500);
        if (!res.ok || !data.renewal) return;
        setPlan(data.renewal as Plan);
        setPrices(Array.isArray(data.prices) ? (data.prices as (number | null)[]) : []);
        setWeeks((data.renewal as Plan).weeks);
      })
      .catch(() => {
        if (live) setCheckFailed(true);
      })
      .finally(() => {
        if (live) setChecking(false);
      });
    return () => {
      live = false;
    };
  }, [code, phone, attempt]);

  if (!plan && checkFailed)
    return (
      <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="series-renew-unchecked">
        <p role="status">{t("renew.checkFailed")}</p>
        <button
          type="button"
          disabled={checking}
          onClick={() => setAttempt((a) => a + 1)}
          className="mt-1 min-h-11 font-semibold text-brand-700 underline disabled:opacity-50"
        >
          {t("renew.checkAgain")}
        </button>
      </div>
    );
  if (!plan) return null;

  const estimate = prices.slice(0, weeks).reduce<number>((sum, p) => sum + (p ?? 0), 0);
  const time = `${formatHour(plan.startMin / 60, t.locale)} – ${formatHour(plan.endMin / 60, t.locale)}`;

  async function renew() {
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ renews: plan.seriesCode, phone, weeks }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("renew.failed"));
      setDone({
        booked: Array.isArray(data.bookings) ? data.bookings.length : 1,
        asked: weeks,
        skipped: Array.isArray(data.skipped) ? (data.skipped as { date: string }[]).map((s) => s.date) : [],
        holdUntil: typeof data.holdUntil === "string" ? data.holdUntil : null,
        link: typeof data.link === "string" ? data.link : null,
      });
      onRenewed?.();
      announce(t("renew.done", { n: Array.isArray(data.bookings) ? data.bookings.length : 1, total: weeks }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("renew.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 rounded-lg border border-brand-200 bg-brand-50/60 px-3 py-3 text-sm" data-testid="series-renew">
      <p className="font-semibold text-brand-900">{t("renew.title", { date: shortDate(plan.lastDate, t.locale, true) })}</p>
      {done ? (
        <div className="mt-2 space-y-1 text-slate-700" data-testid="series-renewed">
          <p className="font-medium text-emerald-800">{t("renew.done", { n: done.booked, total: done.asked })}</p>
          {done.skipped.length > 0 && <p>{t("renew.skipped", { dates: done.skipped.map((d) => shortDate(d, t.locale)).join(", ") })}</p>}
          {done.holdUntil && (
            <p className="text-amber-900">{t("renew.held", { time: clockTime(new Date(done.holdUntil), timeZone ?? region().timeZone, t.locale) })}</p>
          )}
          {done.link && (
            <a href={done.link} className="inline-block font-semibold text-brand-700 underline">
              {t("renew.view")}
            </a>
          )}
        </div>
      ) : (
        <>
          <p className="mt-1 text-slate-700">
            {t("renew.intro", { court: plan.courtName, venue: plan.venueName, time, from: shortDate(plan.from, t.locale, true) })}
          </p>
          {!open ? (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="mt-2 rounded-lg border border-brand-300 bg-white px-3 py-1.5 text-sm font-semibold text-brand-700 hover:bg-brand-50"
            >
              {t("renew.open")}
            </button>
          ) : (
            <div className="mt-2 space-y-2">
              <label className="flex items-center gap-2 text-slate-700">
                {t("renew.weeks")}
                <input
                  type="number"
                  min={1}
                  max={plan.maxWeeks}
                  value={weeks}
                  onChange={(e) => setWeeks(Math.min(plan.maxWeeks, Math.max(1, Math.round(Number(e.target.value) || 1))))}
                  className="w-20 rounded-md border border-slate-300 px-2 py-1"
                />
              </label>
              {estimate > 0 && <p className="text-xs text-slate-600">{t("renew.estimate", { amount: money(estimate), n: weeks })}</p>}
              {signedIn === false && weeks > 1 ? (
                <Link
                  href={`/login?next=${encodeURIComponent(typeof window === "undefined" ? "/my-booking" : window.location.pathname + window.location.search)}`}
                  className="inline-block font-semibold text-brand-700 underline"
                >
                  {t("renew.signIn")}
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => void renew()}
                  disabled={busy}
                  className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  {busy ? t("auth.working") : t("renew.button", { n: weeks })}
                </button>
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="mt-2 font-medium text-red-700">
              {error}
            </p>
          )}
        </>
      )}
    </div>
  );
}
