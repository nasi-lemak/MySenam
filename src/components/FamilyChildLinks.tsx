"use client";

import Link from "next/link";
import { useState } from "react";
import { readJson } from "@/lib/read-response";
import { useT } from "@/components/Language";
import type { ManagedPerson } from "@/lib/managed-people";

/**
 * On a child's row of the people an account manages (components/ManagedPeople.tsx), for their guardian only (the row is on the
 * guardian's own account page, and what it opens is read through the guardian's live relationship): a link to the child's ratings
 * (`/ratings?for=`) and to their attendance on this page (`#attendance-<id>`, components/MyAttendance.tsx), and the guardian's
 * choice of a copy of the day-before reminder of the child's sessions somebody else books (lib/family-bookings.ts; off by default).
 */
export default function FamilyChildLinks({ person }: { person: ManagedPerson }) {
  const t = useT();
  const [copy, setCopy] = useState(person.reminderCopy === true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(on: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/my/family", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ participantId: person.id, reminderCopy: on }),
      });
      if (!res.ok) throw new Error();
      const data = await readJson(res);
      setCopy(((data.copies as number[] | undefined) ?? []).includes(person.id));
    } catch {
      setError(t("fam.copyFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-1 space-y-1 text-xs" data-testid="family-child">
      <div className="flex flex-wrap gap-3">
        <Link href={`/ratings?for=${person.id}`} className="font-medium text-brand-700 underline">
          {t("fam.ratings")}
        </Link>
        <a href={`#attendance-${person.id}`} className="font-medium text-brand-700 underline">
          {t("fam.attendance")}
        </a>
      </div>
      <label className="flex items-start gap-2 text-slate-700">
        <input type="checkbox" className="mt-0.5" checked={copy} disabled={busy} onChange={(e) => void toggle(e.target.checked)} />
        <span>
          {t("fam.copy", { name: person.displayName })} <span className="text-slate-500">{t("fam.copyNote")}</span>
        </span>
      </label>
      {error && (
        <p role="alert" className="font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
