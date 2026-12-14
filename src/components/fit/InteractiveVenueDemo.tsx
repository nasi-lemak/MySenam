"use client";

import { useReducer, useState } from "react";
import { demoPrice, demoReducer, demoTotals, initialSlots, type Role, type Action } from "@/lib/venue-demo";
import type { DemoText } from "./venue-demo-text";
import { ctaCount } from "@/lib/venue-sales-events";
import { StatusPill, type StatusTone } from "@/components/StatusPill";

const roles: Role[] = ["customer", "desk", "owner"];
/** Each sample status as the dashboard shows one: a word and an icon, never colour alone (components/StatusPill.tsx). */
const statusTone: Record<string, StatusTone> = { free: "neutral", reserved: "warning", paid: "success", arrived: "info" };
const actionStyle = "min-h-11 rounded-lg border border-brand-600 px-3 py-2 text-sm font-semibold text-brand-800 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2";

export default function InteractiveVenueDemo({ text: t, currency }: { text: DemoText; currency: string }) {
  const [role, setRole] = useState<Role>("customer");
  const [slots, dispatch] = useReducer(demoReducer, undefined, initialSlots);
  const [updates, setUpdates] = useState(0);
  const totals = demoTotals(slots);
  const money = (value: number) => currency + value.toFixed(2);
  const act = (action: Action) => { dispatch(action); setUpdates((n) => n + 1); };

  return (
    <section id="interactive-demo" aria-labelledby="interactive-demo-h" className="scroll-mt-20 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <h2 id="interactive-demo-h" className="text-2xl font-bold text-slate-900">{t.title}</h2>
      <p className="mt-2 max-w-3xl text-slate-700">{t.lead}</p>
      <p className="mt-3 rounded-lg bg-slate-100 p-3 text-sm font-medium text-slate-800">{t.notice}</p>
      <noscript><p className="mt-3">{t.noscript}</p></noscript>
      <div role="group" aria-label={t.roles} className="mt-5 flex flex-wrap gap-2">
        {roles.map((item) => (
          <button key={item} type="button" aria-pressed={role === item} onClick={() => setRole(item)}
            className={role === item ? "min-h-11 rounded-lg border border-brand-800 bg-brand-800 px-3 py-2 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2" : actionStyle}>
            {t[item]}
          </button>
        ))}
      </div>
      <p className="mt-4 text-sm text-slate-700">{t[role === "customer" ? "customerHelp" : role === "desk" ? "deskHelp" : "ownerHelp"]}</p>
      {role === "owner" && (
        <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[[t.booked, totals.booked + "/" + totals.capacity], [t.occupancy, Math.round((totals.booked / totals.capacity) * 100) + "%"], [t.takings, money(totals.paid)], [t.arrivals, totals.arrived]].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-slate-200 p-3">
              <dt className="text-sm text-slate-600">{label}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="mt-4 grid grid-flow-col grid-cols-2 grid-rows-3 gap-2 sm:gap-3 lg:grid-flow-row lg:grid-cols-3 lg:grid-rows-2">
        {slots.map((slot) => {
          const hour = String(slot.hour).padStart(2, "0") + ":00–" + String(slot.hour + 1).padStart(2, "0") + ":00";
          const name = t.court.replace("{n}", String(slot.court)) + " · " + hour;
          const action = role === "customer" && slot.status === "free" ? "book"
            : role === "desk" && slot.status === "reserved" ? "pay"
            : role === "desk" && slot.status === "paid" ? "arrive"
            : role === "owner" && slot.status === "free" && slot.hour < 12 && !slot.discount ? "offer" : null;
          return (
            <article key={slot.id} aria-label={name} className="flex min-w-0 flex-col gap-2 rounded-xl border border-slate-200 p-3">
              <h3 className="font-semibold">{name}</h3>
              <p><StatusPill tone={statusTone[slot.status] ?? "neutral"}>{t[slot.status]}</StatusPill></p>
              <p className="font-semibold tabular-nums">{slot.discount && <del className="mr-2 text-sm font-normal text-slate-600">{money(slot.price)}</del>}{money(demoPrice(slot))}</p>
              {slot.discount && <p className="text-sm text-brand-800">{t.discount}</p>}
              {/* What the lighting automation would do, as text only: the sample controls no device. */}
              <p className="text-xs text-slate-600">{slot.status === "free" ? t.lightsOff : t.lightsOn}</p>
              {action && <button type="button" className={actionStyle + " mt-auto"} onClick={() => act({ type: action, id: slot.id })} aria-label={t[action] + " · " + name}>{t[action]}</button>}
            </article>
          );
        })}
      </div>
      <p aria-live="polite" aria-atomic="true" className="mt-3 min-h-5 text-sm text-slate-700">{updates > 0 && <span key={updates}>{t.updated}</span>}</p>
      <button type="button" className={actionStyle} onClick={() => { act({ type: "reset" }); setRole("customer"); }}>{t.reset}</button>
      <p className="mt-4 text-sm"><a href="/list-your-venue" data-count={ctaCount("demo-setup")} className="font-semibold text-brand-800 underline">{t.ready}</a></p>
    </section>
  );
}
