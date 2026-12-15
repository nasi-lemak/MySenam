"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { readJson } from "@/lib/read-response";
import { announce } from "@/components/ui/Announcer";
import "@/lib/phrases/venue";

/**
 * The customer's counter code for a first-time offer (lib/counter-promo.ts, ADR 0110; docs/features/pricing.md#first-time-codes):
 * an explicit, limited permission, never a sign-in or a way for staff to look the customer up. Six digits, large enough
 * to read out, and a QR code of them; how long it is still good, counting down; cancel, or a new code (which stops
 * this one). While it is good the card asks now and then whether it has been used, to say so.
 */

/** How often the card asks whether the code has been used, while it is good. */
export const STATUS_EVERY_MS = 15_000;

type State =
  | { kind: "idle" }
  | { kind: "active"; code: string; qr: string; endsAt: number }
  | { kind: "expired" }
  | { kind: "cancelled" }
  | { kind: "used" };

/** Minutes and seconds, as a countdown shows them: 9:05. */
export function countdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export default function CounterPromoCode({ venueId }: { venueId: number }) {
  const t = useT();
  const [promoCode, setPromoCode] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  // Refused for want of a checked number: the way to check it, then back here (app/account/phone, its `next`).
  const [needsPhone, setNeedsPhone] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const active = state.kind === "active" ? state : null;
  const secondsLeft = active ? Math.max(0, Math.ceil((active.endsAt - now) / 1000)) : 0;

  // The countdown, once a second while a code is good; at nought it has expired.
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  useEffect(() => {
    if (active && secondsLeft <= 0) {
      setState({ kind: "expired" });
      announce(t("cpromo.expired"));
    }
  }, [active, secondsLeft, t]);

  // Used at the counter meanwhile: said on the card.
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/me/counter-promo?venueId=${venueId}`, { cache: "no-store" });
        const data = await readJson(res);
        if (live.current && res.ok && data.state === "used") {
          setState({ kind: "used" });
          announce(t("cpromo.used"));
        }
      } catch {
        // Asked again at the next turn.
      }
    }, STATUS_EVERY_MS);
    return () => clearInterval(timer);
  }, [active, venueId, t]);

  const generate = useCallback(async () => {
    setBusy(true);
    setError("");
    setNeedsPhone(false);
    try {
      const response = await fetch("/api/me/counter-promo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, code: promoCode.trim() }),
        cache: "no-store",
      });
      const data = await readJson(response);
      if (!response.ok || typeof data.code !== "string" || !/^\d{6}$/.test(data.code)) {
        setNeedsPhone(data.code === "PROMO_COUNTER_VERIFY");
        throw new Error(translateError(t, data) || t("form.failed"));
      }
      if (!live.current) return;
      const seconds = typeof data.seconds === "number" ? data.seconds : 600;
      // Counted from when it arrived here, so a phone whose clock is off still counts the right ten minutes.
      setNow(Date.now());
      setState({ kind: "active", code: data.code, qr: typeof data.qr === "string" ? data.qr : "", endsAt: Date.now() + seconds * 1000 });
      announce(`${t("cpromo.codeLabel")}: ${data.code.split("").join(" ")}. ${t("cpromo.left", { time: countdown(seconds) })}`);
    } catch (err) {
      if (live.current) setError(err instanceof Error ? err.message : t("form.failed"));
    } finally {
      if (live.current) setBusy(false);
    }
  }, [promoCode, venueId, t]);

  async function cancel() {
    setBusy(true);
    setError("");
    try {
      // Cancelling is never limited, and the code stops on the screen whatever the answer: nobody is shown it again.
      await fetch(`/api/me/counter-promo?venueId=${venueId}`, { method: "DELETE", cache: "no-store" }).catch(() => undefined);
      if (!live.current) return;
      setState({ kind: "cancelled" });
      announce(t("cpromo.cancelled"));
    } finally {
      if (live.current) setBusy(false);
    }
  }

  const codeOk = /^[A-Z0-9-]{3,20}$/.test(promoCode.trim());
  return (
    <details className="rounded-xl border border-slate-200 bg-white p-3 text-sm" data-testid="counter-promo-code">
      <summary className="min-h-11 cursor-pointer font-medium">{t("cpromo.title")}</summary>
      <p className="my-2 text-slate-600">{t("cpromo.consent")}</p>
      {!active && (
        <>
          <label className="block">
            {t("form.promoLabel")}
            <input
              value={promoCode}
              maxLength={20}
              disabled={busy}
              onChange={(e) => {
                setPromoCode(e.target.value.toUpperCase());
                setError("");
              }}
              className="mt-1 block min-h-11 w-full rounded-md border border-slate-300 p-2 font-mono"
              autoComplete="off"
            />
          </label>
          <button
            type="button"
            disabled={busy || !codeOk}
            onClick={() => void generate()}
            className="mt-2 min-h-11 rounded-md bg-brand-600 px-3 font-semibold text-white disabled:opacity-50"
          >
            {state.kind === "idle" ? t("cpromo.generate") : t("cpromo.regenerate")}
          </button>
        </>
      )}
      {state.kind === "expired" && <p className="mt-2 font-medium text-amber-800" data-testid="cpromo-expired">{t("cpromo.expired")}</p>}
      {state.kind === "cancelled" && <p className="mt-2 font-medium text-slate-700" data-testid="cpromo-cancelled">{t("cpromo.cancelled")}</p>}
      {state.kind === "used" && <p className="mt-2 font-medium text-emerald-700" data-testid="cpromo-used">✓ {t("cpromo.used")}</p>}
      {active && (
        <div className="mt-3 space-y-3 text-center">
          <p className="text-slate-600">{t("cpromo.codeLabel")}</p>
          <p
            className="font-mono text-5xl font-bold tracking-[0.2em] text-brand-900 tabular-nums"
            data-testid="cpromo-digits"
            aria-label={active.code.split("").join(" ")}
          >
            {active.code.slice(0, 3)}&#8201;{active.code.slice(3)}
          </p>
          {active.qr && (
            // eslint-disable-next-line @next/next/no-img-element -- an SVG made by the server for this code, not a photo to optimise
            <img src={`data:image/svg+xml;utf8,${encodeURIComponent(active.qr)}`} alt={t("cpromo.qrAlt")} className="mx-auto h-44 w-44" data-testid="cpromo-qr" />
          )}
          <p className="font-semibold text-brand-800" data-testid="cpromo-left" aria-live="off">
            {t("cpromo.left", { time: countdown(secondsLeft) })}
          </p>
          <p className="text-xs text-slate-600">{t("cpromo.howTo")}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" disabled={busy} onClick={() => void cancel()} className="min-h-11 rounded-md border border-slate-300 px-3 font-medium text-slate-700 disabled:opacity-50">
              {t("cpromo.cancel")}
            </button>
            <button type="button" disabled={busy} onClick={() => void generate()} className="min-h-11 rounded-md border border-brand-300 px-3 font-medium text-brand-800 disabled:opacity-50">
              {t("cpromo.regenerate")}
            </button>
          </div>
          <p className="text-xs text-slate-500">{t("cpromo.regenerateNote")}</p>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
      {needsPhone && (
        <Link href={`/account/phone?next=${encodeURIComponent(`/venue/${venueId}`)}`} className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline">
          {t("cpromo.verifyLink")}
        </Link>
      )}
    </details>
  );
}
