"use client";

import { useState } from "react";
import { readJson } from "@/lib/read-response";
import type { ClassSession } from "@/lib/types";
import { useStaffT } from "./StaffLanguage";

/**
 * A weekly class's make-ups for an absence told in advance (POST /api/admin/classes/:id/makeups; lib/class-makeups.ts): off by default;
 * on, with the days after a missed session a make-up may be used in, for every session of the series. A manager's (the desk sees it
 * read-only, `ManagerOnly`). A one-off session has no other session to make up in, so it says so instead.
 */
export function ClassMakeupSetting({ session, onSaved }: { session: ClassSession; onSaved?: (days: number | null) => void }) {
  const t = useStaffT();
  const [on, setOn] = useState(session.makeupDays != null);
  const [days, setDays] = useState(String(session.makeupDays ?? 30));
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!session.seriesCode) return <p className="text-xs text-slate-500">{t("mku.oneOff")}</p>;

  async function save() {
    setBusy(true);
    setError(null);
    setSaid(null);
    try {
      const res = await fetch(`/api/admin/classes/${session.id}/makeups`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ days: on ? Number(days) : null }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("mku.failed")));
      setSaid(data.days === null ? t("mku.savedOff") : t("mku.savedOn", { days: data.days }));
      onSaved?.(data.days ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("mku.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3" data-testid="class-makeups">
      <legend className="px-1 text-xs font-semibold text-slate-700">{t("mku.title")}</legend>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="mt-1" />
        <span>{t("mku.offer")}</span>
      </label>
      {on && (
        <label className="block text-xs font-medium text-slate-600">
          {t("mku.days")}
          <input
            type="number"
            min={1}
            max={365}
            value={days}
            onChange={(e) => setDays(e.target.value)}
            className="mt-0.5 block w-28 rounded-md border border-slate-300 px-3 py-1.5 text-sm"
          />
        </label>
      )}
      <p className="text-xs text-slate-500">{t("mku.help")}</p>
      <button type="button" disabled={busy} onClick={() => void save()} className="rounded-md border border-brand-500 px-3 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-50">
        {t("mku.save")}
      </button>
      {said && (
        <p role="status" className="text-xs text-emerald-700">
          {said}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs font-medium text-red-700">
          {error}
        </p>
      )}
    </fieldset>
  );
}
