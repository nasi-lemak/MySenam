"use client";

import { readJson } from "@/lib/read-response";
import { useState } from "react";
import { money } from "@/lib/region";
import { COUNTER_METHODS, PAID_VIA_LABELS, type CounterMethod, type PaidVia } from "@/lib/types";
import type { AddonPurchaseView } from "@/lib/addon-purchases";
import { useStaffT } from "./StaffLanguage";
import { useAnnounce } from "./useAnnounce";

/** 28 px at the desk with a mouse; 44 on a touch screen, the tablet at the counter (B97). */
const CHIP = "inline-flex min-h-7 items-center rounded-full px-2.5 text-xs font-semibold transition pointer-coarse:min-h-11";

type Offered = { id: number; name: string; kind: "rental" | "sale"; price: number; left: number | null };

/**
 * Extras added after booking, at the desk (lib/addon-purchases.ts): what the customer or a player added and still owes,
 * to take by the method staff choose (none preselected); what was paid, and how; and adding more at the counter, taken
 * at once the same way, on a receipt of its own.
 */
export function DeskExtras({
  code,
  confirmed,
  purchases,
  onDone,
}: {
  code: string;
  confirmed: boolean;
  purchases: AddonPurchaseView[];
  onDone: (notice?: string) => void;
}) {
  const t = useStaffT();
  const [offered, setOffered] = useState<Offered[] | null>(null);
  const [picked, setPicked] = useState<Record<number, number>>({});
  const [taking, setTaking] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useAnnounce(error);

  const linesText = (p: AddonPurchaseView) =>
    p.lines.map((l) => (l.kind === "rental" ? t("bk.addonHire", { qty: l.quantity, name: l.name }) : `${l.quantity} × ${l.name}`)).join(", ");

  async function post(payload: Record<string, unknown>, notice: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/bookings/extras", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, ...payload }) });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("bk.paymentFailed")));
      setTaking(null);
      setOffered(null);
      setPicked({});
      onDone(notice);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("bk.paymentFailed"));
    }
    setBusy(false);
  }

  async function openPicker() {
    setError(null);
    try {
      const res = await fetch(`/api/admin/bookings/extras?code=${encodeURIComponent(code)}`, { cache: "no-store" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data));
      setOffered((data.offered ?? []) as Offered[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("c.failed"));
    }
  }

  const total = Math.round((offered ?? []).reduce((s, a) => s + (picked[a.id] ?? 0) * a.price, 0) * 100) / 100;
  const chosen = Object.entries(picked)
    .filter(([, q]) => q > 0)
    .map(([id, q]) => ({ addonId: Number(id), quantity: q }));

  const methods = (onPick: (via: CounterMethod) => void, label: string) => (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className="text-xs text-slate-500">{label}</span>
      {COUNTER_METHODS.map((m) => (
        <button key={m} type="button" disabled={busy} onClick={() => onPick(m)} className={`${CHIP} bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100`}>
          {t(`c.via.${m}`)}
        </button>
      ))}
      <button type="button" onClick={() => setTaking(null)} aria-label={t("c.cancel")} className="inline-flex min-h-6 min-w-6 items-center justify-center px-1 text-xs text-slate-500 pointer-coarse:min-h-11 pointer-coarse:min-w-11">
        ✕
      </button>
    </span>
  );

  return (
    <div className="mt-1 text-xs" data-testid={`desk-extras-${code}`}>
      {purchases.map((p) =>
        p.status === "paid" ? (
          <span key={p.id} className="block text-emerald-700" title={p.receipt ? t("xa.bk.receipt", { receipt: p.receipt }) : undefined}>
            🎒 {t("xa.bk.paid", { lines: linesText(p), amount: money(p.amount), via: p.via ? (p.via in PAID_VIA_LABELS ? t(`c.via.${p.via as PaidVia}`) : p.via) : t("xa.bk.free") })}
            {p.boughtBy === "player" && ` · ${t("xa.bk.player", { name: p.name })}`}
          </span>
        ) : taking === p.id ? (
          <span key={p.id} className="mt-1 block">
            {methods((via) => void post({ action: "collect", purchaseId: p.id, via }, t("xa.bk.taken", { amount: money(p.amount), code })), t("xa.bk.takeBy", { amount: money(p.amount) }))}
          </span>
        ) : (
          <span key={p.id} className="mt-1 flex flex-wrap items-center gap-1">
            <button
              type="button"
              disabled={!confirmed}
              onClick={() => setTaking(p.id)}
              className="rounded bg-amber-50 px-2 py-0.5 text-left font-medium text-amber-800 ring-1 ring-amber-200 pointer-coarse:min-h-11"
            >
              🎒 {t(p.paying ? "xa.bk.paying" : "xa.bk.owed", { lines: linesText(p), amount: money(p.amount) })}
              {p.boughtBy === "player" && ` · ${t("xa.bk.player", { name: p.name })}`}
            </button>
            {confirmed && (
              <button type="button" disabled={busy} onClick={() => void post({ action: "remove", purchaseId: p.id }, t("xa.bk.removed", { code }))} className="inline-flex min-h-6 items-center text-slate-500 underline pointer-coarse:min-h-11">
                {t("xa.bk.remove")}
              </button>
            )}
          </span>
        )
      )}
      {confirmed &&
        (offered === null ? (
          <button type="button" onClick={() => void openPicker()} className="mt-1 inline-flex min-h-6 items-center font-medium text-brand-700 underline pointer-coarse:min-h-11" data-testid={`desk-extras-add-${code}`}>
            {t("xa.bk.add")}
          </button>
        ) : (
          <div className="mt-1 rounded-lg border border-brand-200 bg-brand-50/60 px-2 py-1.5">
            <p className="font-medium text-slate-700">{t("xa.bk.title")}</p>
            {offered.length === 0 && <p className="text-slate-500">{t("xa.bk.none")}</p>}
            <ul className="mt-1 space-y-1">
              {offered.map((a) => {
                const q = picked[a.id] ?? 0;
                const most = Math.min(20, a.left ?? 20);
                const set = (n: number) => setPicked({ ...picked, [a.id]: Math.max(0, Math.min(most, n)) });
                return (
                  <li key={a.id} className="flex items-center justify-between gap-2">
                    <span>
                      {a.name} {money(a.price)}
                      {a.kind === "rental" ? ` · ${t("xa.bk.hire")}` : ""}
                      {a.left !== null ? ` · ${t("xa.bk.left", { n: a.left })}` : ""}
                    </span>
                    <span className="flex items-center gap-1">
                      <button type="button" onClick={() => set(q - 1)} disabled={q === 0} aria-label={t("xa.bk.less", { name: a.name })} className="h-6 w-6 rounded border border-slate-300 disabled:opacity-30 pointer-coarse:h-11 pointer-coarse:w-11">
                        −
                      </button>
                      <span className="w-4 text-center tabular-nums">{q}</span>
                      <button type="button" onClick={() => set(q + 1)} disabled={q >= most} aria-label={t("xa.bk.more", { name: a.name })} className="h-6 w-6 rounded border border-slate-300 disabled:opacity-30 pointer-coarse:h-11 pointer-coarse:w-11">
                        +
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {chosen.length > 0 &&
                (total > 0 ? (
                  methods((via) => void post({ chosen, via }, t("xa.bk.added", { amount: money(total), code })), t("xa.bk.takeBy", { amount: money(total) }))
                ) : (
                  <button type="button" disabled={busy} onClick={() => void post({ chosen }, t("xa.bk.added", { amount: money(0), code }))} className={`${CHIP} bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200`}>
                    {t("xa.bk.addFree")}
                  </button>
                ))}
              <button type="button" onClick={() => { setOffered(null); setPicked({}); }} aria-label={t("c.cancel")} className="inline-flex min-h-6 min-w-6 items-center justify-center px-1 text-slate-500 pointer-coarse:min-h-11 pointer-coarse:min-w-11">
                ✕
              </button>
            </div>
          </div>
        ))}
      {error && <p className="mt-1 font-medium text-red-700">{error}</p>}
    </div>
  );
}
