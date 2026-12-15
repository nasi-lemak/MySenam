"use client";

import { useCallback, useEffect, useState } from "react";
import { announce } from "@/components/ui/Announcer";
import { readJson } from "@/lib/read-response";
import { translateError } from "@/lib/i18n";
import { useT } from "@/components/Language";
import { addDays, todayISO } from "@/lib/time";
import { DateWords } from "@/components/DateWords";
import "@/lib/phrases/account";

interface Request {
  id: number;
  from: string;
  until: string;
  status: "open" | "approved" | "declined" | "withdrawn";
  declineReason: string | null;
}

interface Freezable {
  membershipId: number;
  code: string;
  venueName: string;
  expiresOn: string;
  forName: string | null;
  limits: { min: number; max: number };
  request: Request | null;
}

/**
 * Asking the venue to freeze a membership, from the account page (lib/membership-freezes.ts;
 * docs/features/pricing.md#a-member-asks-to-freeze-their-membership): for each membership the account holds, or a child's
 * own it is a guardian of, the dates (from tomorrow, the plan's shortest to longest) and an optional reason; an open
 * request with *Withdraw*; the venue's decision once made. Nothing shown where there is no membership to ask about.
 */
export default function MembershipFreeze() {
  const t = useT();
  const [list, setList] = useState<Freezable[] | null>(null);
  const load = useCallback(() => {
    fetch("/api/my/membership/freeze", { cache: "no-store" })
      .then((r) => (r.ok ? readJson(r) : { memberships: [] }))
      .then((d) => setList(d.memberships ?? []))
      .catch(() => setList([]));
  }, []);
  useEffect(load, [load]);
  if (!list || list.length === 0) return null;
  return (
    <section data-testid="membership-freeze">
      <h2 className="text-lg font-bold">{t("frz.title")}</h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {list.map((m) => (
          <FreezeCard key={m.membershipId} m={m} onChange={load} />
        ))}
      </ul>
    </section>
  );
}

function FreezeCard({ m, onChange }: { m: Freezable; onChange: () => void }) {
  const t = useT();
  const tomorrow = addDays(todayISO(), 1);
  const [asking, setAsking] = useState(false);
  const [from, setFrom] = useState(tomorrow);
  const [until, setUntil] = useState(addDays(tomorrow, m.limits.min - 1));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const r = m.request;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/my/membership/freeze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ membershipId: m.membershipId, from, until, ...(reason.trim() ? { reason: reason.trim() } : {}) }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("frz.failed"));
      setAsking(false);
      setNote(t("frz.sent"));
      announce(t("frz.sent"));
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("frz.failed"));
    } finally {
      setBusy(false);
    }
  }

  async function withdraw(id: number) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/my/membership/freeze?id=${id}`, { method: "DELETE" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("frz.failed"));
      setNote(t("frz.withdrawn"));
      announce(t("frz.withdrawn"));
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("frz.failed"));
    } finally {
      setBusy(false);
    }
  }

  const input = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";
  return (
    <li className="rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
      <div className="font-semibold">{m.venueName}</div>
      <div className="text-xs text-slate-500">{t("frz.line", { venue: m.venueName, code: m.code, until: m.expiresOn })}</div>
      {m.forName && <div className="text-xs text-slate-600">{t("frz.for", { name: m.forName })}</div>}
      {r?.status === "open" && (
        <div className="mt-2" role="status">
          <p className="text-amber-900">{t("frz.open", { from: r.from, until: r.until })}</p>
          <button type="button" disabled={busy} onClick={() => withdraw(r.id)} className="mt-1 text-xs font-medium text-brand-700 underline disabled:opacity-50">
            {t("frz.withdraw")}
          </button>
        </div>
      )}
      {r?.status === "approved" && <p className="mt-2 text-emerald-800">{t("frz.approved", { from: r.from, until: r.until })}</p>}
      {r?.status === "declined" && <p className="mt-2 text-red-800">{t("frz.declined", { from: r.from, until: r.until, reason: r.declineReason ?? "" })}</p>}
      {note && <p className="mt-2 text-xs text-slate-600">{note}</p>}
      {r?.status !== "open" && !asking && (
        <button type="button" onClick={() => setAsking(true)} className="mt-2 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-brand-500">
          {t("frz.ask")}
        </button>
      )}
      {asking && (
        <form onSubmit={send} className="mt-3 space-y-2">
          <p className="text-xs text-slate-600">{t("frz.limits", { min: m.limits.min, max: m.limits.max })}</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-medium text-slate-700">
              {t("frz.from")}
              <input type="date" required min={tomorrow} max={m.expiresOn} value={from} onChange={(e) => setFrom(e.target.value)} className={input} />
              <DateWords value={from} />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              {t("frz.until")}
              <input type="date" required min={from} value={until} onChange={(e) => setUntil(e.target.value)} className={input} />
              <DateWords value={until} />
            </label>
          </div>
          <label className="block text-xs font-medium text-slate-700">
            {t("frz.reason")}
            <textarea maxLength={300} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className={input} />
          </label>
          {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => setAsking(false)} className="flex-1 rounded-lg border border-slate-300 py-1.5 text-xs font-medium text-slate-600">
              {t("frz.cancel")}
            </button>
            <button type="submit" disabled={busy} className="flex-1 rounded-lg bg-brand-600 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
              {t("frz.send")}
            </button>
          </div>
        </form>
      )}
      {!asking && error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
    </li>
  );
}
