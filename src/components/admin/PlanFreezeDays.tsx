"use client";

import { useEffect, useState } from "react";
import type { StaffT } from "@/lib/staff-i18n";

/**
 * The shortest and longest freeze a member may ask for on a plan's memberships (lib/membership-freezes.ts): blank is the
 * install's 7 and 90 days. Saved when a field is left, as the plan's other settings are saved when changed.
 */
export function PlanFreezeDays({
  t,
  min,
  max,
  onChange,
}: {
  t: StaffT;
  min: number | null;
  max: number | null;
  onChange: (next: { min: number | null; max: number | null }) => void;
}) {
  const [lo, setLo] = useState(min === null ? "" : String(min));
  const [hi, setHi] = useState(max === null ? "" : String(max));
  useEffect(() => setLo(min === null ? "" : String(min)), [min]);
  useEffect(() => setHi(max === null ? "" : String(max)), [max]);
  const read = (v: string) => (v.trim() === "" ? null : Number(v));
  const save = () => {
    const next = { min: read(lo), max: read(hi) };
    if (next.min !== min || next.max !== max) onChange(next);
  };
  const cls = "w-14 rounded border border-slate-300 px-1 py-0.5";
  return (
    <span className="inline-flex flex-wrap items-center gap-1" data-testid="plan-freeze">
      {t("frz.cr.planFreeze")}
      <input type="number" min={1} max={365} placeholder="7" aria-label={t("frz.cr.freezeMin")} value={lo} onChange={(e) => setLo(e.target.value)} onBlur={save} className={cls} />
      –
      <input type="number" min={1} max={365} placeholder="90" aria-label={t("frz.cr.freezeMax")} value={hi} onChange={(e) => setHi(e.target.value)} onBlur={save} className={cls} />
      {t("frz.cr.days")}
    </span>
  );
}
