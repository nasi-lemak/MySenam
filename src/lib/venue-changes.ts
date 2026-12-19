import type { StaffPhrase, StaffT } from "./staff-i18n";
import { STAFF_DICTIONARIES } from "./staff-i18n";
import type { Venue } from "./types";

/**
 * What a save of a venue's details changed, for the staff activity log: only the fields whose value is not what it
 * was, by the names staff know them by, never the code's (`openMin`). The entry is written in English, the log's own
 * language, and read back in the reader's staff language (`retellVenueChange`); an entry written before this, which
 * listed every field sent by its code name, is shown as it was written.
 */

/** The fields a save can change, in the order the screen shows them, each with its name for staff. */
const FIELDS = [
  ["name", "vch.f.name"],
  ["area", "vch.f.area"],
  ["address", "vch.f.address"],
  ["phone", "vch.f.phone"],
  ["phoneWhatsapp", "vch.f.phoneWhatsapp"],
  ["pin", "vch.f.pin"],
  ["openMin", "vch.f.opens"],
  ["closeMin", "vch.f.closes"],
  ["weekHours", "vch.f.weekHours"],
  ["cancelCutoffHours", "vch.f.cutoff"],
  ["staffed", "vch.f.staffed"],
  ["partlyUnstaffed", "vch.f.partly"],
  ["emergencyPhone", "vch.f.emergencyPhone"],
  ["emergencyInfo", "vch.f.emergencyInfo"],
  ["paymentNote", "vch.f.paymentNote"],
  ["amenities", "vch.f.amenities"],
] as const satisfies readonly (readonly [string, StaffPhrase])[];

export type VenueField = (typeof FIELDS)[number][0];

type Changes = Partial<Record<Exclude<VenueField, "pin" | "staffed" | "amenities"> | "staffedFromMin" | "staffedToMin", unknown>>;

const same = (a: unknown, b: unknown): boolean => {
  const norm = (v: unknown) => (typeof v === "string" ? v.trim() : v === undefined ? null : v);
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
};

/** The fields a save changes from the venue as it was: the ones sent with the value they already had are left out. */
export function changedVenueFields(
  before: Pick<Venue, "name" | "area" | "address" | "phone" | "cancelCutoffHours" | "openMin" | "closeMin" | "weekHours" | "staffedFromMin" | "staffedToMin" | "partlyUnstaffed" | "emergencyPhone" | "emergencyInfo" | "phoneWhatsapp" | "paymentNote" | "lat" | "lng" | "amenities">,
  changes: Changes,
  extra: { pin?: { lat: number; lng: number } | null; amenities?: readonly string[] | null } = {}
): VenueField[] {
  const changed = new Set<VenueField>();
  for (const [field, value] of Object.entries(changes) as [keyof Changes, unknown][]) {
    if (field === "staffedFromMin" || field === "staffedToMin") {
      if (!same(before[field], value)) changed.add("staffed");
      continue;
    }
    const was = field === "partlyUnstaffed" ? (before.partlyUnstaffed ?? "code") : field === "phoneWhatsapp" ? (before.phoneWhatsapp ?? false) : field === "weekHours" ? (before.weekHours ?? null) : field === "paymentNote" ? (before.paymentNote ?? null) : before[field];
    if (!same(was, value)) changed.add(field);
  }
  if (extra.pin && (extra.pin.lat !== before.lat || extra.pin.lng !== before.lng)) changed.add("pin");
  if (extra.amenities && !same([...extra.amenities].sort(), [...before.amenities].sort())) changed.add("amenities");
  return FIELDS.map(([f]) => f).filter((f) => changed.has(f));
}

const PREFIX = "Venue details: ";
const english = (key: StaffPhrase) => STAFF_DICTIONARIES.en[key];

/** The log's entry for these fields, in English: "Venue details: opening time, closing time". */
export function venueChangeDetail(fields: readonly VenueField[]): string {
  return PREFIX + fields.map((f) => english(FIELDS.find(([x]) => x === f)![1])).join(", ");
}

/** An entry written by `venueChangeDetail`, in the reader's staff language; anything else as it was written. */
export function retellVenueChange(detail: string, t: StaffT): string {
  if (!detail.startsWith(PREFIX)) return detail;
  const names = detail.slice(PREFIX.length).split(", ");
  const keys = names.map((n) => FIELDS.find(([, key]) => english(key) === n)?.[1]);
  // An older entry, which listed code names: shown as written.
  if (keys.some((k) => k === undefined)) return detail;
  return t("vch.detail", { fields: keys.map((k) => t(k!)).join(t.locale === "zh" ? "、" : ", ") });
}
