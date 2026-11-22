"use client";

import { useState } from "react";
import { readJson } from "@/lib/read-response";
import type { ClassSession } from "@/lib/types";
import { useStaffT } from "./StaffLanguage";

/**
 * Whether customers may move their own place to another session of a weekly class at the same price, before the cutoff
 * (POST /api/admin/classes/:id/place-moves; lib/class-place-moves.ts): off by default, for every session of the series. A manager's
 * (the desk sees nothing of it, `ManagerOnly`). A one-off session has no other session to move to, so it says so instead.
 */
export function ClassPlaceMoveSetting({ session, onSaved }: { session: ClassSession; onSaved?: (on: boolean) => void }) {
  const t = useStaffT();
  const [on, setOn] = useState(session.customerMoves === true);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!session.seriesCode) return <p className="text-xs text-slate-500">{t("pmvs.oneOff")}</p>;

  async function save() {
    setBusy(true);
    setError(null);
    setSaid(null);
    try {
      const res = await fetch(`/api/admin/classes/${session.id}/place-moves`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ on }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(t.err(data, t("pmvs.failed")));
      setSaid(data.on ? t("pmvs.savedOn") : t("pmvs.savedOff"));
      onSaved?.(data.on === true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("pmvs.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3" data-testid="class-place-moves">
      <legend className="px-1 text-xs font-semibold text-slate-700">{t("pmvs.title")}</legend>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="mt-1" />
        <span>{t("pmvs.offer")}</span>
      </label>
      <p className="text-xs text-slate-500">{t("pmvs.help")}</p>
      <button type="button" disabled={busy} onClick={() => void save()} className="rounded-md border border-brand-500 px-3 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-50">
        {t("pmvs.save")}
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
