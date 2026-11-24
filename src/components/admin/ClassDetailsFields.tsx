"use client";

import {
  CLASS_AGE_MAX,
  CLASS_DESCRIPTION_MAX,
  CLASS_EQUIPMENT,
  CLASS_LEVELS,
  EQUIPMENT_NOTE_MAX,
  type ClassDetails,
  type ClassEquipment,
  type ClassLevel,
} from "@/lib/class-details-shared";
import { useStaffT } from "./StaffLanguage";

/** The fields as typed: ages as text, so an empty box says "any age". */
export interface DetailsForm {
  level: string;
  ageMin: string;
  ageMax: string;
  description: string;
  equipment: string;
  equipmentNote: string;
}

export function detailsForm(d: Partial<ClassDetails> | null | undefined): DetailsForm {
  return {
    level: d?.level ?? "",
    ageMin: d?.ageMin == null ? "" : String(d.ageMin),
    ageMax: d?.ageMax == null ? "" : String(d.ageMax),
    description: d?.description ?? "",
    equipment: d?.equipment ?? "",
    equipmentNote: d?.equipmentNote ?? "",
  };
}

/** What the server reads (lib/class-entry.ts `readClassDetails`): empty is "not said". */
export function detailsBody(f: DetailsForm): ClassDetails {
  const age = (v: string) => (v.trim() === "" ? null : Number(v));
  const description = f.description.trim();
  const note = f.equipmentNote.trim();
  return {
    level: (f.level || null) as ClassLevel | null,
    ageMin: age(f.ageMin),
    ageMax: age(f.ageMax),
    description: description || null,
    equipment: (f.equipment || null) as ClassEquipment | null,
    equipmentNote: f.equipment && note ? note : null,
  };
}

/**
 * What a class says about itself, as a manager sets it (docs/features/programmes.md#what-a-class-says-about-itself): a level,
 * the ages it takes, a short description and the equipment. Used by the class editor and the form that schedules a class.
 */
export function ClassDetailsFields({ value, onChange }: { value: DetailsForm; onChange: (next: DetailsForm) => void }) {
  const t = useStaffT();
  const set = (patch: Partial<DetailsForm>) => onChange({ ...value, ...patch });
  const input = "mt-0.5 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";
  const label = "block text-xs font-medium text-slate-600";
  return (
    <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3" data-testid="class-details-fields">
      <legend className="px-1 text-xs font-semibold text-slate-700">{t("cdt.s.details")}</legend>
      <label className={label}>
        {t("cdt.s.level")}
        <select value={value.level} onChange={(e) => set({ level: e.target.value })} className={input}>
          <option value="">{t("cdt.s.notSaid")}</option>
          {CLASS_LEVELS.map((l) => (
            <option key={l} value={l}>
              {t(`cdt.s.level.${l}`)}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-end gap-2">
        <label className={`${label} flex-1`}>
          {t("cdt.s.ageFrom")}
          <input type="number" min={0} max={CLASS_AGE_MAX} step={1} value={value.ageMin} onChange={(e) => set({ ageMin: e.target.value })} className={input} />
        </label>
        <label className={`${label} flex-1`}>
          {t("cdt.s.ageTo")}
          <input type="number" min={0} max={CLASS_AGE_MAX} step={1} value={value.ageMax} onChange={(e) => set({ ageMax: e.target.value })} className={input} />
        </label>
      </div>
      <p className="text-xs text-slate-500">{t("cdt.s.agesHint")}</p>
      <label className={label}>
        {t("cdt.s.description")}
        <textarea
          rows={3}
          maxLength={CLASS_DESCRIPTION_MAX}
          value={value.description}
          onChange={(e) => set({ description: e.target.value })}
          className={input}
        />
        <span className="mt-1 block font-normal text-slate-500">{t("cdt.s.descriptionHint", { max: CLASS_DESCRIPTION_MAX })}</span>
      </label>
      <label className={label}>
        {t("cdt.s.equipment")}
        <select value={value.equipment} onChange={(e) => set({ equipment: e.target.value })} className={input}>
          <option value="">{t("cdt.s.notSaid")}</option>
          {CLASS_EQUIPMENT.map((q) => (
            <option key={q} value={q}>
              {t(`cdt.s.equip.${q}`)}
            </option>
          ))}
        </select>
      </label>
      {value.equipment !== "" && (
        <label className={label}>
          {t("cdt.s.equipNote")}
          <input maxLength={EQUIPMENT_NOTE_MAX} value={value.equipmentNote} onChange={(e) => set({ equipmentNote: e.target.value })} className={input} />
        </label>
      )}
    </fieldset>
  );
}
