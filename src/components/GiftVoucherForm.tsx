"use client";

import { readJson } from "@/lib/read-response";
import { announce } from "@/components/ui/Announcer";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { money, region } from "@/lib/region";
import { knownContact } from "@/lib/known-contact";
import "@/lib/phrases/venue";

/** Who is buying a gift voucher, for whom, and how much: then off to pay. */
export default function GiftVoucherForm({ venueId, venueName, min, max }: { venueId: number; venueName: string; min: number; max: number }) {
  const t = useT();
  const [form, setForm] = useState({ amount: "50", buyerName: "", buyerEmail: "", buyerPhone: "", recipientName: "", message: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const amount = Number(form.amount);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm({ ...form, [k]: e.target.value });

  // The buyer's own details: from the account, or from this device's last booking; only fields still empty.
  useEffect(() => {
    let live = true;
    void knownContact().then((c) => {
      if (live && c)
        setForm((f) => ({ ...f, buyerName: f.buyerName || c.name, buyerEmail: f.buyerEmail || c.email, buyerPhone: f.buyerPhone || c.phone }));
    });
    return () => {
      live = false;
    };
  }, []);

  async function pay(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/vouchers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, ...form, amount }),
      });
      const data = await readJson(res);
      if (!res.ok || typeof data.url !== "string") throw new Error(translateError(t, data) || t("pay.failed"));
      window.location.assign(data.url);
    } catch (err) {
      const message = err instanceof Error ? err.message : t("pay.failed");
      setError(message);
      announce(message);
      setBusy(false);
    }
  }

  const input = "mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";
  const label = "block text-sm font-medium text-slate-700";
  return (
    <form onSubmit={pay} className="mt-4 space-y-3">
      <label className={label}>
        {t("gift.amount")} ({region().currency.symbol})
        <input type="number" required min={min} max={max} step={0.01} value={form.amount} onChange={set("amount")} className={input} />
      </label>
      <label className={label}>
        {t("gift.yourName")}
        <input required minLength={2} autoComplete="name" value={form.buyerName} onChange={set("buyerName")} className={input} />
      </label>
      <label className={label}>
        {t("gift.yourEmail")}
        <input type="email" required autoComplete="email" value={form.buyerEmail} onChange={set("buyerEmail")} className={input} />
      </label>
      <label className={label}>
        {t("gift.yourPhone")}
        <input type="tel" inputMode="tel" autoComplete="tel" value={form.buyerPhone} onChange={set("buyerPhone")} className={input} />
      </label>
      <label className={label}>
        {t("gift.to")}
        <input autoComplete="off" value={form.recipientName} onChange={set("recipientName")} maxLength={100} className={input} />
      </label>
      <label className={label}>
        {t("gift.message")}
        <textarea autoComplete="off" value={form.message} onChange={set("message")} maxLength={300} rows={3} className={input} />
      </label>
      <p className="text-xs text-slate-500">{t("gift.terms", { venue: venueName })}</p>
      {error && <p className="text-sm font-medium text-red-700">{error}</p>}
      <button
        disabled={busy || !(amount >= min && amount <= max)}
        className="w-full rounded-lg bg-accent py-2.5 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50"
      >
        {t("gift.pay", { amount: amount >= min ? money(amount) : "" })}
      </button>
    </form>
  );
}
