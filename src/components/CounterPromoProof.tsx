"use client";

import Link from "next/link";
import { useState } from "react";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { readJson } from "@/lib/read-response";
import { announce } from "@/components/ui/Announcer";

/** An explicit, limited consent; never a sign-in or a customer lookup. */
export default function CounterPromoProof({ venueId }: { venueId: number }) {
  const t = useT();
  const [code, setCode] = useState("");
  const [proof, setProof] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  // Refused for want of a checked number: the way to check it, then back here (app/account/phone, its `next`).
  const [needsPhone, setNeedsPhone] = useState(false);
  async function generate() {
    setBusy(true); setProof(""); setCopied(false); setError(""); setNeedsPhone(false);
    try {
      const response = await fetch("/api/me/counter-promo", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, code: code.trim() }),
        cache: "no-store",
      });
      const data = await readJson(response);
      if (!response.ok || typeof data.proof !== "string") {
        setNeedsPhone(data.code === "PROMO_COUNTER_VERIFY");
        throw new Error(translateError(t, data) || t("form.failed"));
      }
      setProof(data.proof);
      // Said as shown: what appeared, and for how long it is good.
      announce(`${t("cpromo.proof")}. ${t("cpromo.expires")}`);
    } catch (err) { setError(err instanceof Error ? err.message : t("form.failed")); }
    finally { setBusy(false); }
  }
  return (
    <details className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
      <summary className="min-h-11 cursor-pointer font-medium">{t("cpromo.title")}</summary>
      <p className="my-2 text-slate-600">{t("cpromo.consent")}</p>
      <label className="block">{t("form.promoLabel")}
        <input value={code} maxLength={20} disabled={busy} onChange={(e) => { setCode(e.target.value.toUpperCase()); setProof(""); setCopied(false); setError(""); }}
          className="mt-1 block w-full rounded-md border border-slate-300 p-2" autoComplete="off" />
      </label>
      <button type="button" disabled={busy || !/^[A-Z0-9-]{3,20}$/.test(code.trim())} onClick={() => void generate()}
        className="mt-2 min-h-11 rounded-md bg-brand-600 px-3 font-semibold text-white disabled:opacity-50">{t("cpromo.generate")}</button>
      {proof && <div className="mt-3 space-y-2">
        <label className="block">{t("cpromo.proof")}
          <textarea readOnly value={proof} rows={3} onFocus={(e) => e.target.select()} className="block w-full rounded-md border p-2 font-mono text-xs" />
        </label>
        <button type="button" className="min-h-11 underline" onClick={async () => { try { await navigator.clipboard.writeText(proof); setCopied(true); announce(t("cpromo.copied")); } catch { setCopied(false); } }}>{t(copied ? "cpromo.copied" : "cpromo.copy")}</button>
        <p className="text-xs text-slate-600">{t("cpromo.expires")}</p>
      </div>}
      {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
      {needsPhone && <Link href={`/account/phone?next=${encodeURIComponent(`/venue/${venueId}`)}`} className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline">{t("cpromo.verifyLink")}</Link>}
    </details>
  );
}
