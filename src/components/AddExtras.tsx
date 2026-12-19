"use client";

import { readJson } from "@/lib/read-response";
import { withBookingPhone, bookingJsonHeaders } from "@/lib/booking-phone";
import { announce } from "@/components/ui/Announcer";
import { useCallback, useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { translateError, type T } from "@/lib/i18n";
import { money } from "@/lib/region";

/** What `GET /api/bookings/extras` answers (lib/addon-purchases.ts `extrasState`). */
export interface ExtrasStateView {
  bookingCode: string;
  open: boolean;
  payOnline: boolean;
  offered: { id: number; name: string; kind: "rental" | "sale"; price: number; left: number | null }[];
  purchases: {
    id: number;
    lines: { name: string; kind: "rental" | "sale"; quantity: number; unitPrice: number }[];
    amount: number;
    status: "owed" | "paid";
    via: string | null;
    receiptUrl: string | null;
    paying: boolean;
  }[];
}

/** Who is adding: the booking's customer (its code and phone, as My Booking has them), or a player in a game on it. */
export type ExtrasSource = { code: string; phone: string } | { gameId: number };

// The customer's phone goes in its header, never the address (lib/booking-phone.ts, B152).
const sourceQuery = (s: ExtrasSource) => ("gameId" in s ? `gameId=${s.gameId}` : `code=${encodeURIComponent(s.code)}`);

/** "2 × Racket (to hire), 1 × Shuttle tube". */
export function extrasLineText(t: T, lines: ExtrasStateView["purchases"][number]["lines"]): string {
  return lines.map((l) => `${l.quantity} × ${l.name}${l.kind === "rental" ? ` (${t("addons.toHire")})` : ""}`).join(", ");
}

/**
 * Extras added after booking (lib/addon-purchases.ts): on My Booking for the booking's customer, and on a game for a
 * player in it, for themselves. What the venue offers for the booking's hours, folded until asked for and never chosen
 * for anybody; once added, paid online where the venue takes payment online (sent straight to its page), else at the
 * counter, each on a receipt of its own; taken off again while unpaid, until the booking starts. Nothing shows where
 * nothing is offered and nothing was added.
 */
export function AddExtras({ source, player = false }: { source: ExtrasSource; player?: boolean }) {
  const t = useT();
  const [state, setState] = useState<ExtrasStateView | null>(null);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const query = sourceQuery(source);
  const phone = "phone" in source ? source.phone : null;

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/bookings/extras?${query}`, phone === null ? { cache: "no-store" } : withBookingPhone(phone));
      if (!res.ok) return;
      const data = await readJson(res);
      // An answer without the lists (an older server, a proxy's page) shows nothing rather than breaking the booking page.
      if (Array.isArray(data.purchases) && Array.isArray(data.offered)) setState(data as unknown as ExtrasStateView);
    } catch {
      // Nothing to show: the rest of the page stands.
    }
  }, [query, phone]);
  useEffect(() => {
    void load();
  }, [load]);

  // A refusal, shown below the extras and said to a screen reader (docs/development/design-system.md#announcing).
  const fail = (message: string) => {
    setError(message);
    announce(message);
  };

  const body = (extra: Record<string, unknown>) => JSON.stringify({ ...("gameId" in source ? { gameId: source.gameId } : source), ...extra });

  async function pay(purchaseId: number) {
    setBusy(`pay:${purchaseId}`);
    setError(null);
    try {
      const res = await fetch("/api/bookings/extras", { method: "POST", headers: bookingJsonHeaders(), body: body({ action: "pay", purchaseId }) });
      const data = await readJson(res);
      if (!res.ok || typeof data.url !== "string") throw new Error(translateError(t, data) || t("pay.failed"));
      window.location.assign(data.url);
    } catch (err) {
      fail(err instanceof Error ? err.message : t("pay.failed"));
      setBusy(null);
      await load();
    }
  }

  async function add() {
    const chosen = Object.entries(picked)
      .filter(([, q]) => q > 0)
      .map(([id, q]) => ({ addonId: Number(id), quantity: q }));
    if (chosen.length === 0) return;
    setBusy("add");
    setError(null);
    try {
      const res = await fetch("/api/bookings/extras", { method: "POST", headers: bookingJsonHeaders(), body: body({ chosen }) });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("xa.failed"));
      setPicked({});
      setOpen(false);
      if (data.state) setState(data.state as unknown as ExtrasStateView);
      const made = data.purchase as { id: number; status: string; amount: number } | undefined;
      // Online where the venue takes payment online: straight to its page; at the counter otherwise.
      if (made && made.status === "owed" && made.amount > 0 && (data.state as unknown as ExtrasStateView | undefined)?.payOnline) return pay(made.id);
      setBusy(null);
      announce(t("ann.done"));
    } catch (err) {
      fail(err instanceof Error ? err.message : t("xa.failed"));
      setBusy(null);
    }
  }

  async function remove(purchaseId: number) {
    setBusy(`remove:${purchaseId}`);
    setError(null);
    try {
      const res = await fetch("/api/bookings/extras", { method: "POST", headers: bookingJsonHeaders(), body: body({ action: "remove", purchaseId }) });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("xa.failed"));
      if (data.state) setState(data.state as unknown as ExtrasStateView);
      announce(t("ann.done"));
    } catch (err) {
      fail(err instanceof Error ? err.message : t("xa.failed"));
    }
    setBusy(null);
  }

  if (!state || (state.purchases.length === 0 && (!state.open || state.offered.length === 0))) return null;
  const total = Math.round(state.offered.reduce((s, a) => s + (picked[a.id] ?? 0) * a.price, 0) * 100) / 100;
  const count = Object.values(picked).reduce((s, q) => s + q, 0);

  return (
    <div className="mt-4 rounded-xl border border-slate-200 p-3 text-sm" data-testid={player ? "player-extras" : "add-extras"}>
      <p className="font-medium text-slate-800">{t(player ? "xa.yourTitle" : "xa.title")}</p>
      <p className="mt-0.5 text-xs text-slate-500">{t(player ? "xa.playerHint" : "xa.hint")}</p>
      {state.purchases.map((p) => (
        <div key={p.id} className="mt-2 rounded-lg bg-slate-50 px-3 py-2" data-testid={`extras-purchase-${p.id}`}>
          <p className="text-slate-800">
            {extrasLineText(t, p.lines)} · <span className="font-semibold">{p.amount > 0 ? money(p.amount) : t("price.free")}</span>
          </p>
          {p.status === "paid" ? (
            <p className="mt-0.5 text-xs text-emerald-700">
              {p.amount > 0 ? t(p.via === "online" ? "xa.paidOnline" : "xa.paidCounter") : t("price.free")}
              {p.receiptUrl && (
                <a href={p.receiptUrl} target="_blank" rel="noopener" className="ml-2 font-semibold underline">
                  {t("mine.receipt")}
                </a>
              )}
            </p>
          ) : (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              {state.payOnline ? (
                <>
                  <button
                    type="button"
                    onClick={() => void pay(p.id)}
                    disabled={busy !== null}
                    className="rounded-md bg-brand-600 px-2.5 py-1 font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                  >
                    {busy === `pay:${p.id}` ? t("pay.opening") : t(p.paying ? "xa.payContinue" : "xa.pay", { amount: money(p.amount) })}
                  </button>
                  <span className="text-slate-600">{t("xa.orCounter")}</span>
                </>
              ) : (
                <span className="text-slate-600">{t("xa.atCounter")}</span>
              )}
              {state.open && (
                <button type="button" onClick={() => void remove(p.id)} disabled={busy !== null} className="font-medium text-slate-600 underline disabled:opacity-50">
                  {t("xa.remove")}
                </button>
              )}
            </div>
          )}
        </div>
      ))}
      {state.open && state.offered.length > 0 && (
        <>
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="mt-2 font-medium text-brand-700 underline">
            {t("xa.add")}
          </button>
          {open && (
            <div className="mt-2">
              <ul className="grid gap-1.5 sm:grid-cols-2">
                {state.offered.map((a) => {
                  const q = picked[a.id] ?? 0;
                  const most = Math.min(20, a.left ?? 20);
                  const set = (n: number) => setPicked({ ...picked, [a.id]: Math.max(0, Math.min(most, n)) });
                  return (
                    <li key={a.id} className="flex items-center justify-between gap-2 rounded-md border border-slate-200 px-2 py-1.5 text-xs">
                      <span className="min-w-0">
                        <span className="font-medium text-slate-800">{a.name}</span>{" "}
                        <span className="text-slate-500">
                          {money(a.price)}
                          {a.kind === "rental" ? ` ${t("addons.toHire")}` : ""}
                          {a.left !== null && a.left <= 5 && ` · ${a.left === 0 ? t("addons.noneLeft") : t("addons.left", { n: a.left })}`}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        <button type="button" onClick={() => set(q - 1)} disabled={q === 0} aria-label={t("addons.less", { name: a.name })} className="h-7 pointer-coarse:min-h-11 pointer-coarse:min-w-11 w-7 rounded border border-slate-300 font-semibold disabled:opacity-30">
                          −
                        </button>
                        <span className="w-5 text-center font-semibold tabular-nums text-slate-900" aria-live="polite">
                          {q}
                        </span>
                        <button type="button" onClick={() => set(q + 1)} disabled={q >= most} aria-label={t("addons.more", { name: a.name })} className="h-7 pointer-coarse:min-h-11 pointer-coarse:min-w-11 w-7 rounded border border-slate-300 font-semibold disabled:opacity-30">
                          +
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ul>
              <button
                type="button"
                onClick={() => void add()}
                disabled={count === 0 || busy !== null}
                className="mt-2 w-full rounded-lg bg-brand-600 py-2 font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                {busy === "add" ? t("pay.opening") : total > 0 && state.payOnline ? t("xa.confirmPay", { amount: money(total) }) : t("xa.confirm", { amount: total > 0 ? money(total) : t("price.free") })}
              </button>
              {total > 0 && !state.payOnline && <p className="mt-1 text-center text-xs text-slate-600">{t("xa.atCounter")}</p>}
            </div>
          )}
        </>
      )}
      {error && <p className="mt-2 text-center text-xs font-medium text-red-700">{error}</p>}
    </div>
  );
}
