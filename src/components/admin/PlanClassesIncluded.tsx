"use client";

import { useEffect, useState } from "react";
import type { ClassesIncluded } from "@/lib/types";
import { MAX_CLASSES_PER_MONTH } from "@/lib/types";
import type { StaffT } from "@/lib/staff-i18n";
import { sportLabel } from "@/lib/i18n";

/**
 * A plan's *Classes included* (lib/class-allowances.ts; docs/features/pricing.md#classes-included-in-a-membership): none,
 * unlimited, or a number a month (1–60), of the activities ticked or every class. Each change is saved at once, for the
 * memberships sold from now on, as the plan's other benefits are.
 */
export function PlanClassesIncluded({
  t,
  value,
  sports,
  onChange,
}: {
  t: StaffT;
  value: ClassesIncluded;
  /** The activities the venue's resources offer, to limit the classes to. */
  sports: string[];
  onChange: (next: ClassesIncluded) => void;
}) {
  const [n, setN] = useState(String(value.perMonth ?? 8));
  useEffect(() => setN(String(value.perMonth ?? 8)), [value.perMonth]);
  const acts = value.activities ?? [];
  const toggle = (sport: string, on: boolean) => {
    const next = on ? [...acts, sport] : acts.filter((a) => a !== sport);
    onChange({ ...value, activities: next.length > 0 ? next : null });
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5" data-testid="plan-classes">
      {t("mci.cr.classes")}
      <select
        aria-label={t("mci.cr.classes")}
        value={value.kind}
        onChange={(e) => {
          const kind = e.target.value as ClassesIncluded["kind"];
          onChange(kind === "none" ? { kind, perMonth: null, activities: null } : { ...value, kind, perMonth: kind === "monthly" ? Number(n) || 8 : null });
        }}
        className="rounded border border-slate-300 px-1 py-0.5"
      >
        <option value="none">{t("mci.cr.none")}</option>
        <option value="unlimited">{t("mci.cr.unlimited")}</option>
        <option value="monthly">{t("mci.cr.monthly")}</option>
      </select>
      {value.kind === "monthly" && (
        <input
          type="number"
          min={1}
          max={MAX_CLASSES_PER_MONTH}
          aria-label={t("mci.cr.perMonth")}
          value={n}
          onChange={(e) => setN(e.target.value)}
          onBlur={() => {
            const k = Number(n);
            if (Number.isInteger(k) && k !== value.perMonth) onChange({ ...value, perMonth: k });
          }}
          className="w-14 rounded border border-slate-300 px-1 py-0.5"
        />
      )}
      {value.kind !== "none" && sports.length > 1 && (
        <span className="inline-flex flex-wrap items-center gap-1">
          {t("mci.cr.only")}
          {sports.map((s) => (
            <label key={s} className="inline-flex items-center gap-0.5">
              <input type="checkbox" checked={acts.includes(s)} onChange={(e) => toggle(s, e.target.checked)} />
              {sportLabel(t.customer, s)}
            </label>
          ))}
        </span>
      )}
    </span>
  );
}
