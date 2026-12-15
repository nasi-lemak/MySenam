"use client";

import { useCallback, useState } from "react";
import { useT } from "@/components/Language";
import { RegisterPanel, type RegisterKey } from "@/components/RegisterPanel";
import { translateError } from "@/lib/i18n";
import "@/lib/phrases/classes";

/**
 * A coach's roll call for one of their own lessons, or a class they are the instructor of (`classes.coach_id`), at their private link
 * (lib/attendance.ts): the names of who is on it, Present, Late, Absent or Excused for each, and a walk-in by name. Opens on the session's
 * day; a closed register is a manager's to correct. The coach never sees another coach's session, a booker's number, or anything else of the
 * venue; a booked child's emergency contact is on their line on the session's day until it ends (lib/emergency-contacts.ts).
 */
export default function CoachRegister({ token, kind, id }: { token: string; kind: "lesson" | "class"; id: number }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const say = useCallback((key: RegisterKey, vars?: Record<string, string | number>) => t(`clsb.c.${key}`, vars), [t]);
  const load = useCallback(() => fetch(`/api/coach/${token}/register?kind=${kind}&id=${id}`, { cache: "no-store" }), [token, kind, id]);
  const send = useCallback(
    (body: Record<string, unknown>) =>
      fetch(`/api/coach/${token}/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, kind, id }) }),
    [token, kind, id]
  );
  return (
    <div className="mt-2 w-full">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="rounded-md border border-brand-300 px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50">
        {t("clsb.c.rollCall")}
      </button>
      {open && (
        <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <RegisterPanel load={load} send={send} say={say} errorText={(data, fallback) => translateError(t, data) || fallback} />
        </div>
      )}
    </div>
  );
}
