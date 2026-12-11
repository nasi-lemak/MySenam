"use client";

import { useId, useState } from "react";
import { priceFor, type PlanTiers } from "@/lib/plan-price";
import { plainAmount } from "@/lib/region";

/**
 * What a venue of a given size would pay a month, by the same function its invoices use (`priceFor`), from the tiers
 * the page was given. Words come from the server, so it needs no dictionary of its own. Without script, the tiers
 * beside it already say the same.
 */
export default function FeeEstimator({ plan, currency, label, result }: { plan: PlanTiers; currency: string; label: string; result: string }) {
  const id = useId();
  const [count, setCount] = useState(4);
  const price = priceFor(Math.max(1, count), plan);
  const text = price ? result.replace("{tier}", price.name).replace("{price}", `${currency}${plainAmount(price.fee)}`) : "";
  return (
    <div className="rounded-xl border border-brand-200 bg-brand-50 p-4">
      <label htmlFor={id} className="block text-sm font-semibold text-slate-900">
        {label}
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          max={500}
          value={count}
          onChange={(e) => setCount(Math.min(500, Math.max(1, Math.floor(Number(e.target.value) || 1))))}
          className="w-24 rounded-md border border-slate-300 bg-white px-2 py-2 text-base"
        />
        <output htmlFor={id} aria-live="polite" className="text-lg font-bold text-brand-900">
          {text}
        </output>
      </div>
    </div>
  );
}
