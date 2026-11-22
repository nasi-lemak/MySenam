"use client";

import { ClockField } from "@/components/ClockField";
import { formatMinute, LATEST_MINUTE } from "@/lib/interval";
import { useStaffT } from "./StaffLanguage";

/** A venue's staffed times, in minutes of the business day: null for both is always staffed, equal values never (lib/types.ts). */
export interface StaffedHours {
  staffedFromMin: number | null;
  staffedToMin: number | null;
  partlyUnstaffed: "code" | "counter";
}

type Mode = "always" | "set" | "never";

export function staffedMode(hours: Pick<StaffedHours, "staffedFromMin" | "staffedToMin">): Mode {
  if (hours.staffedFromMin === null || hours.staffedToMin === null) return "always";
  return hours.staffedFromMin === hours.staffedToMin ? "never" : "set";
}

/**
 * When somebody is on the counter, to the minute (docs/features/venue-operations.md, "Resources nobody is standing
 * next to"): always, never, or from one time to another. An end at or before the start is the next morning while that
 * is within the business day (08:00 to 01:00 is until 1 AM); later than that it is a window across midnight, as
 * 22:00 to 06:00 is. A time that would make the two ends equal is not taken: "never" is chosen as such.
 */
export function StaffedHoursEditor({
  value,
  openMin,
  closeMin,
  onChange,
  inputClass,
}: {
  value: StaffedHours;
  /** The venue's usual hours, which a newly set window starts from. */
  openMin: number;
  closeMin: number;
  onChange: (next: StaffedHours) => void;
  inputClass: string;
}) {
  const t = useStaffT();
  const mode = staffedMode(value);
  const from = value.staffedFromMin;
  const to = value.staffedToMin;

  const setMode = (next: Mode) => {
    if (next === mode) return;
    if (next === "always") onChange({ ...value, staffedFromMin: null, staffedToMin: null });
    else if (next === "never") onChange({ ...value, staffedFromMin: 0, staffedToMin: 0 });
    else onChange({ ...value, staffedFromMin: openMin, staffedToMin: closeMin === openMin ? openMin + 60 : closeMin });
  };

  return (
    <>
      <label className="flex flex-col text-xs font-medium text-slate-500">
        {t("vn.staffedWhen")}
        <select value={mode} onChange={(e) => setMode(e.target.value as Mode)} className={`mt-1 w-36 ${inputClass}`}>
          <option value="always">{t("vn.always")}</option>
          <option value="set">{t("vn.staffedSet")}</option>
          <option value="never">{t("vn.staffedNever")}</option>
        </select>
      </label>
      {mode === "set" && from !== null && to !== null && (
        <>
          <label className="flex flex-col text-xs font-medium text-slate-500">
            {t("c.from")}
            <ClockField
              label={t("vn.staffedFromField")}
              value={from}
              onChange={(m) => {
                if (m !== to) onChange({ ...value, staffedFromMin: m });
              }}
              className={`mt-1 w-28 ${inputClass}`}
            />
          </label>
          <label className="flex flex-col text-xs font-medium text-slate-500">
            {t("vn.toField")}
            <ClockField
              label={t("vn.staffedToField")}
              value={to}
              onChange={(m) => {
                const end = m <= from && m + 1440 <= LATEST_MINUTE ? m + 1440 : m;
                if (end !== from) onChange({ ...value, staffedToMin: end });
              }}
              className={`mt-1 w-28 ${inputClass}`}
            />
          </label>
        </>
      )}
      <span className="pb-1.5 text-xs font-medium text-slate-500" data-testid="staffed-summary">
        {mode === "always"
          ? t("vn.alwaysStaffed")
          : mode === "never"
            ? t("vn.neverStaffed")
            : t("vn.unstaffedOutside", { from: formatMinute(from!, t.locale), to: formatMinute(to!, t.locale) })}
      </span>
    </>
  );
}

/** What to do about a booking staffed for only part of its time; shown only where the venue has set times. */
export function PartlyUnstaffedField({
  value,
  onChange,
  inputClass,
}: {
  value: "code" | "counter";
  onChange: (next: "code" | "counter") => void;
  inputClass: string;
}) {
  const t = useStaffT();
  return (
    <label className="mt-3 flex flex-col text-xs font-medium text-slate-500">
      {t("vn.partly")}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as "code" | "counter")}
        className={`mt-1 w-full max-w-md ${inputClass}`}
      >
        <option value="code">{t("vn.partlyCode")}</option>
        <option value="counter">{t("vn.partlyCounter")}</option>
      </select>
    </label>
  );
}
