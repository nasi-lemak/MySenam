"use client";

import { readJson } from "@/lib/read-response";
import { useInUse } from "./MoreSettings";
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ACTIVITY_CATEGORIES, BUILTIN_ACTIVITIES, RESOURCE_MODELS, RESOURCE_NOUNS } from "@/lib/activity-catalogue";
import { type Activity } from "@/lib/activity-registry";
import { ActivityGlyph, GlyphTile } from "@/components/Glyph";
import { GENERIC_GLYPHS, isGlyphName } from "@/lib/icons/glyphs";
import { courtSports, mostPerBookingAllowed } from "@/lib/court-activities";
import { sportLabel } from "@/lib/i18n";
import { region } from "@/lib/region";
import { MAX_CAPACITY, MAX_DEPOSIT, type Court } from "@/lib/types";
import type { StaffT } from "@/lib/staff-i18n";
import { useStaffClock, useStaffT } from "./StaffLanguage";
import { ParticipantPicker, type PickedParticipant } from "./ParticipantPicker";
import { StaffDateWords } from "./StaffDateWords";
import { useAskText } from "@/components/ui/ConfirmDialog";
import { announce } from "@/components/ui/Announcer";
import { useAnnounce } from "./useAnnounce";
import { useDraft, useUnsaved } from "./unsaved";
import { STAFF_TAP } from "@/components/ui/Button";

/**
 * Resources and the activities they are booked for (ADR 0011), as an
 * operator sets them up: pick an activity, start from its template, change
 * any of it; let a court be booked for more than one activity; add an
 * activity of the venue's own; record staff sign-offs.
 */

/**
 * A phrase whose `{marks}` are elements (a select, an emphasised word), in
 * the order the language puts them. Pass the phrase without those values, so
 * its marks are still there to fill.
 */
export function withMarks(text: string, marks: Record<string, ReactNode>): ReactNode[] {
  return text
    .split(/(\{\w+\})/)
    .filter((part) => part !== "")
    .map((part, i) => {
      const mark = /^\{(\w+)\}$/.exec(part)?.[1];
      return <Fragment key={i}>{mark !== undefined && mark in marks ? marks[mark] : part}</Fragment>;
    });
}

/** An activity's name in the staff's language, from the names it was given. */
const nameOf = (t: StaffT, a: Activity) => a.names[t.locale] ?? a.names.en;

const input = "rounded-md border border-slate-300 px-2 py-1.5 text-sm font-normal text-slate-900 focus:border-brand-500 focus:outline-none";
const label = "flex flex-col text-xs font-medium text-fg-muted";

async function json<T>(res: Response, t: StaffT): Promise<T> {
  const data = await readJson(res);
  if (!res.ok) throw new Error(t.err(data));
  return data as T;
}

/** The activities this venue may offer: the platform's, and its own. */
export function useVenueActivities(venueId: number): { activities: Activity[]; reload: () => void } {
  const t = useStaffT();
  const [activities, setActivities] = useState<Activity[]>([]);
  const reload = useCallback(() => {
    fetch(`/api/admin/activities?venueId=${venueId}`, { cache: "no-store" })
      .then((r) => json<{ activities: Activity[] }>(r, t))
      .then((d) => setActivities(d.activities))
      .catch(() => setActivities([]));
  }, [venueId, t]);
  useEffect(() => reload(), [reload]);
  return { activities, reload };
}

/** A picker of activities, by category. */
function ActivityPicker({
  activities,
  value,
  onChange,
  label,
}: {
  activities: Activity[];
  value: string;
  onChange: (key: string) => void;
  label?: string;
}) {
  const t = useStaffT();
  const id = useId();
  // The label points at the select rather than wrapping it, so the select is named by the label alone, not also by the activity chosen.
  return (
    <div className="flex flex-col text-xs font-medium text-slate-500">
      <label htmlFor={id}>{label ?? t("res.activity")}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={`mt-1 ${input}`}>
        {ACTIVITY_CATEGORIES.map((cat) => {
          const here = activities.filter((a) => a.category === cat);
          if (here.length === 0) return null;
          return (
            <optgroup key={cat} label={t(`res.cat.${cat}`)}>
              {here.map((a) => (
                <option key={a.key} value={a.key}>
                  {nameOf(t, a)}
                  {a.businessId !== null || a.venueId !== null ? ` (${t("res.yours")})` : ""}
                </option>
              ))}
            </optgroup>
          );
        })}
      </select>
    </div>
  );
}

/** Add one resource, or several of the same, from an activity's template. */
export function AddResourcesForm({ venueId, onAdded }: { venueId: number; onAdded: (message: string) => void }) {
  const t = useStaffT();
  const { activities, reload } = useVenueActivities(venueId);
  const [sport, setSport] = useState("badminton");
  const chosen = activities.find((a) => a.key === sport) ?? null;
  const [form, setForm] = useState({ count: "1", name: "", noun: "court", offPeak: "", peak: "", capacity: "1", deposit: "0", perPlayer: false, maxPlayers: "", setting: "" });
  // A name or prices typed and not yet added: asked about before they are thrown away (./unsaved.tsx).
  useUnsaved(form.name.trim() !== "" || form.offPeak !== "" || form.peak !== "");
  const [error, setError] = useState<string | null>(null);
  const [ownOpen, setOwnOpen] = useState(false);
  useAnnounce(error);

  // The fields the operator has changed themselves. A template fills only the others: the activities can arrive after the
  // operator has started typing, or be loaded again, and neither may wipe what they entered.
  const touched = useRef(new Set<string>());
  const edit = (patch: Partial<typeof form>) => {
    for (const key of Object.keys(patch)) touched.current.add(key);
    setForm((f) => ({ ...f, ...patch }));
  };
  // A new activity chosen: start from its template. Once per activity: a reload gives the same activity as a new object.
  const appliedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!chosen || appliedFor.current === chosen.key) return;
    // Another activity picked is the operator asking for that activity's template, so it replaces what was typed.
    if (appliedFor.current !== null) touched.current.clear();
    appliedFor.current = chosen.key;
    const tpl = chosen.template;
    setForm((f) => {
      const fill: Partial<typeof f> = {
        count: String(tpl.count),
        noun: tpl.noun,
        capacity: String(tpl.capacity),
        perPlayer: tpl.perPlayer,
        maxPlayers: tpl.maxPlayers === null ? "" : String(tpl.maxPlayers),
        setting: tpl.setting ?? "",
        deposit: tpl.model === "hire" ? f.deposit : "0",
      };
      const next = { ...f };
      for (const [key, value] of Object.entries(fill)) if (!touched.current.has(key)) (next as Record<string, unknown>)[key] = value;
      return next;
    });
  }, [chosen]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const count = Number(form.count);
    try {
      const data = await json<{ courts: Court[] }>(
        await fetch("/api/admin/courts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            venueId,
            sport,
            ...(count > 1 || form.name.trim() === "" ? { count } : { name: form.name.trim() }),
            noun: form.noun,
            offPeakRate: Number(form.offPeak),
            peakRate: Number(form.peak),
            capacity: Number(form.capacity),
            deposit: Number(form.deposit),
            perPlayer: form.perPlayer,
            maxPlayers: form.maxPlayers.trim() === "" ? null : Number(form.maxPlayers),
            setting: form.setting || null,
          }),
        }),
        t
      );
      onAdded(t("res.added", { names: data.courts.map((c) => c.name).join(", ") }));
      setForm((f) => ({ ...f, name: "", offPeak: "", peak: "" }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("c.failed"));
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-dashed border-slate-300 bg-white p-4">
      <h3 className="font-semibold">{t("res.addTitle")}</h3>
      <p className="text-sm text-slate-500">{t("res.addIntro")}</p>
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <ActivityPicker activities={activities} value={sport} onChange={setSport} />
        <label className="flex flex-col text-xs font-medium text-fg-muted">
          {t("res.howMany")}
          <input type="number" min={1} max={20} value={form.count} onChange={(e) => edit({ count: e.target.value })} className={`mt-1 w-20 ${input}`} />
        </label>
        {form.count === "1" && (
          <label className="flex flex-col text-xs font-medium text-fg-muted">
            {t("res.nameOptional")}
            <input value={form.name} onChange={(e) => edit({ name: e.target.value })} placeholder={t("res.nameExample")} className={`mt-1 w-36 ${input}`} />
          </label>
        )}
        <label className="flex flex-col text-xs font-medium text-fg-muted">
          {t("res.eachIsA")}
          <select value={form.noun} onChange={(e) => edit({ noun: e.target.value })} className={`mt-1 ${input}`}>
            {RESOURCE_NOUNS.map((n) => (
              <option key={n} value={n}>
                {t(`res.noun.${n}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs font-medium text-fg-muted">
          {t("res.offPeakRate")}
          <input required type="number" step={0.01} min={0} value={form.offPeak} onChange={(e) => edit({ offPeak: e.target.value })} className={`mt-1 w-24 ${input}`} />
        </label>
        <label className="flex flex-col text-xs font-medium text-fg-muted">
          {t("res.peakRate")}
          <input required type="number" step={0.01} min={0} value={form.peak} onChange={(e) => edit({ peak: e.target.value })} className={`mt-1 w-24 ${input}`} />
        </label>
        <label className="flex flex-col text-xs font-medium text-fg-muted" title={t("res.placesTitle")}>
          {t("res.places")}
          <input type="number" min={1} max={MAX_CAPACITY} value={form.capacity} onChange={(e) => edit({ capacity: e.target.value })} className={`mt-1 w-20 ${input}`} />
        </label>
        <label className="flex flex-col text-xs font-medium text-fg-muted" title={t("res.depositTitle")}>
          {t("res.deposit")}
          <input type="number" step={0.01} min={0} max={MAX_DEPOSIT} value={form.deposit} onChange={(e) => edit({ deposit: e.target.value })} className={`mt-1 w-20 ${input}`} />
        </label>
        {form.capacity === "1" && (
          <label className="flex items-center gap-1 text-xs font-medium text-fg-muted">
            <input type="checkbox" checked={form.perPlayer} onChange={(e) => edit({ perPlayer: e.target.checked })} />
            {t("res.perPerson")}
          </label>
        )}
        <label className="flex flex-col text-xs font-medium text-fg-muted" title={t("res.settingTitle")}>
          {t("res.setting")}
          <select value={form.setting} onChange={(e) => edit({ setting: e.target.value })} className={`mt-1 ${input}`}>
            <option value="">{t("res.notSaid")}</option>
            <option value="indoor">{t("res.indoor")}</option>
            <option value="outdoor">{t("res.outdoor")}</option>
          </select>
        </label>
        <label className="flex flex-col text-xs font-medium text-fg-muted">
          {t("res.mostInBooking")}
          <input type="number" min={1} max={mostPerBookingAllowed(Number(form.capacity) || 1)} placeholder={t("res.any")} value={form.maxPlayers} onChange={(e) => edit({ maxPlayers: e.target.value })} className={`mt-1 w-20 ${input}`} />
        </label>
        <button type="submit" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
          {t("c.add")}
        </button>
      </form>
      {chosen && (
        <p className="text-xs text-slate-500">
          <span className="font-semibold">
            <ActivityGlyph sport={chosen.key} icon={chosen.icon} /> {nameOf(t, chosen)}
          </span>
          : {t(`res.model.${chosen.template.model}`)}.{" "}
          <span className={chosen.support === "full" ? "text-emerald-700" : chosen.support === "basic" ? "text-amber-700" : "text-red-700"}>
            {t(`res.support.${chosen.support}`)}
          </span>
          {chosen.supportNote ? ` — ${t.known(`srv.support.${chosen.key}`) ?? chosen.supportNote}` : ""}
          {chosen.template.signOff ? ` ${t("res.needsSignOff")}` : ""}
          {chosen.policy.defaultLength && chosen.policy.defaultLength !== 60 ? ` ${t("res.usualLength", { n: chosen.policy.defaultLength })}` : ""}
        </p>
      )}
      {chosen && (chosen.businessId !== null || chosen.venueId !== null) && (
        <OwnPicture
          key={chosen.key}
          venueId={venueId}
          activity={chosen}
          onSaved={() => {
            reload();
            onAdded(t("gly.saved", { name: nameOf(t, chosen) }));
          }}
        />
      )}
      <button type="button" onClick={() => setOwnOpen(!ownOpen)} className="text-xs font-semibold text-brand-700 hover:underline">
        {ownOpen ? t("c.close") : t("res.ownToggle")}
      </button>
      {ownOpen && (
        <OwnActivityForm
          venueId={venueId}
          onAdded={(key) => {
            reload();
            setSport(key);
            setOwnOpen(false);
          }}
        />
      )}
    </section>
  );
}

/** An activity of the venue's own (every branch of its business): named, filed, and booked like any other. */
function OwnActivityForm({ venueId, onAdded }: { venueId: number; onAdded: (key: string) => void }) {
  const t = useStaffT();
  const [form, setForm] = useState({ en: "", ms: "", zh: "", ta: "", category: "specialist", model: "exclusive", noun: "court", icon: "", aliases: "" });
  // An activity named and not yet added: asked about before it is thrown away (./unsaved.tsx).
  useUnsaved([form.en, form.ms, form.zh, form.ta, form.aliases].some((v) => v.trim() !== ""));
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const data = await json<{ activity: Activity }>(
        await fetch("/api/admin/activities", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            venueId,
            names: { en: form.en, ms: form.ms, zh: form.zh, ta: form.ta },
            category: form.category,
            model: form.model,
            noun: form.noun,
            icon: form.icon,
            aliases: form.aliases.split(",").map((x) => x.trim()).filter(Boolean),
          }),
        }),
        t
      );
      onAdded(data.activity.key);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("c.failed"));
    }
  }
  return (
    <form onSubmit={save} className="space-y-2 rounded-lg bg-slate-50 p-3">
      <p className="text-xs text-slate-500">{t("res.ownIntro")}</p>
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      <div className="flex flex-wrap items-end gap-2">
        {(["en", "ms", "zh", "ta"] as const).map((l) => (
          <label key={l} className="flex flex-col text-xs font-medium text-fg-muted">
            {t("res.nameIn", { language: t(`res.lang.${l}`) })}
            <input required={l === "en"} maxLength={40} value={form[l]} onChange={(e) => setForm({ ...form, [l]: e.target.value })} className={`mt-1 w-36 ${input}`} />
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col text-xs font-medium text-fg-muted">
          {t("res.category")}
          <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={`mt-1 ${input}`}>
            {ACTIVITY_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`res.cat.${c}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs font-medium text-fg-muted">
          {t("res.howBooked")}
          <select value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} className={`mt-1 ${input}`}>
            {RESOURCE_MODELS.map((m) => (
              <option key={m} value={m}>
                {t(`res.model.${m}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs font-medium text-fg-muted">
          {t("res.eachIsA")}
          <select value={form.noun} onChange={(e) => setForm({ ...form, noun: e.target.value })} className={`mt-1 ${input}`}>
            {RESOURCE_NOUNS.map((n) => (
              <option key={n} value={n}>
                {t(`res.noun.${n}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs font-medium text-fg-muted">
          {t("res.aliases")}
          <input value={form.aliases} onChange={(e) => setForm({ ...form, aliases: e.target.value })} className={`mt-1 w-48 ${input}`} />
        </label>
      </div>
      <GlyphPicker value={form.icon} category={form.category} onChange={(icon) => setForm({ ...form, icon })} />
      <button type="submit" className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700">
        {t("res.addActivity")}
      </button>
    </form>
  );
}

/** The picture of one of the venue's own activities, changed (a legacy emoji stays until somebody chooses a glyph). */
function OwnPicture({ venueId, activity, onSaved }: { venueId: number; activity: Activity; onSaved: () => void }) {
  const t = useStaffT();
  const [open, setOpen] = useState(false);
  const [icon, setIcon] = useState(activity.icon);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);
  async function save() {
    setError(null);
    try {
      await json(
        await fetch("/api/admin/activities", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key: activity.key, venueId, icon }),
        }),
        t
      );
      setOpen(false);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("c.failed"));
    }
  }
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={`block min-h-6 ${STAFF_TAP} text-xs font-semibold text-brand-700 hover:underline`}>
        {t("gly.change", { name: nameOf(t, activity) })}
      </button>
    );
  return (
    <div className="space-y-2 rounded-lg bg-slate-50 p-3">
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      <GlyphPicker value={icon} category={activity.category} legacy={isGlyphName(activity.icon) ? undefined : activity.icon} onChange={setIcon} />
      <div className="flex gap-2">
        <button type="button" onClick={() => void save()} className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700">
          {t("c.save")}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">
          {t("c.close")}
        </button>
      </div>
    </div>
  );
}

const PICK = "flex w-20 cursor-pointer flex-col items-center gap-1 rounded-lg border border-slate-200 bg-white p-1.5 text-center text-[11px] leading-tight text-slate-700 has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50 has-[:checked]:font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500";

/**
 * Choosing an activity's picture (docs/development/images.md): the category's
 * own, a generic one, or a built-in activity's, each a radio button under its
 * name, so the arrow keys move through them and a screen reader reads the
 * names. A picture from before glyphs (an emoji) is offered as it is, to keep.
 */
export function GlyphPicker({ value, category, legacy, onChange }: { value: string; category: string; legacy?: string; onChange: (icon: string) => void }) {
  const t = useStaffT();
  const name = useId();
  const chosen = value === "" ? `category/${category}` : value;
  const option = (icon: string, label: string, tile: ReactNode) => (
    <label key={icon} className={PICK}>
      <input type="radio" name={name} value={icon} checked={chosen === icon} onChange={() => onChange(icon)} className="sr-only" />
      {tile}
      <span>{label}</span>
    </label>
  );
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-xs font-medium text-fg-muted">{t("gly.picture")}</legend>
      <p className="text-xs text-slate-500">{t("gly.pictureHelp")}</p>
      <div className="flex flex-wrap gap-1.5">
        {legacy !== undefined && option(legacy, t("gly.keep"), <GlyphTile name={legacy} tone={category} size={32} />)}
        {option(`category/${category}`, t("gly.categoryDefault"), <GlyphTile name={`category/${category}`} tone={category} size={32} />)}
        {GENERIC_GLYPHS.map((g) => option(g, t(`gly.${g.replace("/", ".")}` as never), <GlyphTile name={g} tone={category} size={32} />))}
      </div>
      <details>
        <summary className={`min-h-6 ${STAFF_TAP} cursor-pointer text-xs font-semibold text-brand-700`}>{t("gly.activities")}</summary>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {BUILTIN_ACTIVITIES.map((a) =>
            option(a.icon, sportLabel(t.customer, a.key), <GlyphTile name={a.icon} tone={category} size={32} />)
          )}
        </div>
      </details>
    </fieldset>
  );
}

/** What each court can be booked for besides its main activity, each at the court's rates or its own. */
export function CourtActivitiesEditor({ venueId, courts, onSaved }: { venueId: number; courts: Court[]; onSaved: (message: string) => void }) {
  const t = useStaffT();
  const { activities } = useVenueActivities(venueId);
  const [courtId, setCourtId] = useState(courts[0]?.id ?? 0);
  const court = courts.find((c) => c.id === courtId) ?? courts[0];
  // The court's other activities and their prices as typed, beside the court's own: unsaved, they are asked about before they are lost (./unsaved.tsx).
  const [rows, setRows, takeRows] = useDraft<{ sport: string; offPeak: string; peak: string }[]>([]);
  const [adding, setAdding] = useState("");
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);

  useEffect(() => {
    if (!court) return;
    takeRows(
      court.activities
        .filter((a) => a.sport !== court.sport)
        .map((a) => ({ sport: a.sport, offPeak: a.offPeakRate === null ? "" : String(a.offPeakRate), peak: a.peakRate === null ? "" : String(a.peakRate) }))
    );
  }, [court, takeRows]);

  const offered = useMemo(() => (court ? courtSports(court) : []), [court]);
  if (!court) return null;

  async function save() {
    setError(null);
    try {
      await json(
        await fetch(`/api/admin/courts/${court.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            activities: rows.map((r) => ({
              sport: r.sport,
              offPeakRate: r.offPeak.trim() === "" ? null : Number(r.offPeak),
              peakRate: r.peak.trim() === "" ? null : Number(r.peak),
            })),
          }),
        }),
        t
      );
      takeRows(rows);
      onSaved(
        t("res.bookedFor", {
          court: court.name,
          sports: [court.sport, ...rows.map((r) => r.sport)].map((s) => sportLabel(t.customer, s)).join(", "),
        })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t("c.failed"));
    }
  }

  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h3 className="font-semibold">{t("res.multiTitle")}</h3>
      <p className="text-sm text-slate-500">{t("res.multiIntro")}</p>
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col text-xs font-medium text-fg-muted">
          {t("res.court")}
          <select value={court.id} onChange={(e) => setCourtId(Number(e.target.value))} className={`mt-1 ${input}`}>
            {courts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({sportLabel(t.customer, c.sport)})
              </option>
            ))}
          </select>
        </label>
      </div>
      <ul className="space-y-1 text-sm">
        <li className="text-slate-500">
          <ActivityGlyph sport={court.sport} /> {t("res.mainActivity", { sport: sportLabel(t.customer, court.sport) })}
        </li>
        {rows.map((r, i) => (
          <li key={r.sport} className="flex flex-wrap items-center gap-2">
            <span>
              <ActivityGlyph sport={r.sport} /> {sportLabel(t.customer, r.sport)}
            </span>
            <input
              type="number"
              step={0.01}
              min={0}
              placeholder={t("res.offPeakPh")} aria-label={t("res.offPeakPh")}
              value={r.offPeak}
              onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, offPeak: e.target.value } : x)))}
              className={`w-28 ${input}`}
            />
            <input
              type="number"
              step={0.01}
              min={0}
              placeholder={t("res.peakPh")} aria-label={t("res.peakPh")}
              value={r.peak}
              onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, peak: e.target.value } : x)))}
              className={`w-28 ${input}`}
            />
            <button type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))} className="text-xs text-red-600 hover:underline">
              {t("c.remove")}
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-2">
        <select aria-label={t("res.alsoFor")} value={adding} onChange={(e) => setAdding(e.target.value)} className={input}>
          <option value="">{t("res.alsoFor")}</option>
          {activities
            .filter((a) => !offered.includes(a.key) && !rows.some((r) => r.sport === a.key))
            .map((a) => (
              <option key={a.key} value={a.key}>
                {nameOf(t, a)}
              </option>
            ))}
        </select>
        <button
          type="button"
          disabled={adding === ""}
          onClick={() => {
            setRows([...rows, { sport: adding, offPeak: "", peak: "" }]);
            setAdding("");
          }}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm disabled:opacity-50"
        >
          {t("c.add")}
        </button>
        <button type="button" onClick={save} className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700">
          {t("c.save")}
        </button>
      </div>
    </section>
  );
}

interface SignOffRow {
  id: number;
  businessId: number | null;
  sport: string | null;
  phone: string;
  name: string;
  userId: number | null;
  /** A participant's own (lib/participants.ts), on a guardian's number. */
  managedPersonId: number | null;
  kind: "operational" | "certification";
  reference: string | null;
  note: string | null;
  expiresOn: string | null;
  createdAt: string;
  adminName: string | null;
}

const EMPTY_SIGN_OFF = { name: "", phone: "", email: "", sport: "", kind: "operational", reference: "", expiresOn: "", note: "", wholeBusiness: false };

/**
 * Staff sign-offs and certifications: who has been checked for an activity
 * that asks for one (a belay check, a range briefing), or whose certification
 * staff have seen. Online, only the customer's own account books on one.
 */
export function SignOffsPanel({ venueId, courts }: { venueId: number; courts: Court[] }) {
  const t = useStaffT();
  const clock = useStaffClock();
  const [rows, setRows] = useState<SignOffRow[]>([]);
  useInUse("sign-offs", rows.length > 0);
  const [form, setForm] = useState(EMPTY_SIGN_OFF);
  // Somebody's sign-off typed and not yet recorded: asked about before it is thrown away (./unsaved.tsx).
  useUnsaved([form.name, form.phone, form.email, form.reference, form.note].some((v) => v.trim() !== ""));
  // For the number's holder, or a participant on it (a child; lib/participants.ts): theirs alone.
  const [who, setWho] = useState<PickedParticipant | null>(null);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);
  const [askDialog, askText] = useAskText();
  const sports = useMemo(() => [...new Set(courts.flatMap(courtSports))], [courts]);

  const load = useCallback(() => {
    fetch(`/api/admin/sign-offs?venueId=${venueId}`, { cache: "no-store" })
      .then((r) => json<{ signOffs: SignOffRow[] }>(r, t))
      .then((d) => setRows(d.signOffs))
      .catch((err) => setError(err instanceof Error ? err.message : t("c.failed")));
  }, [venueId, t]);
  useEffect(() => load(), [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await json(
        await fetch("/api/admin/sign-offs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            venueId,
            ...form,
            sport: form.sport || null,
            email: form.email || null,
            reference: form.reference || null,
            expiresOn: form.expiresOn || null,
            ...(who ? { participantId: who.id, email: null } : {}),
          }),
        }),
        t
      );
      setForm({ ...EMPTY_SIGN_OFF, sport: form.sport, kind: form.kind });
      setWho(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("c.failed"));
    }
  }

  async function revoke(row: SignOffRow) {
    const reason = await askText({
      title: t(row.kind === "certification" ? "res.revokeCert" : "res.revokeSignOff", { name: row.name }),
      label: t("res.revokeWhy"),
      multiline: true,
      confirmLabel: t("res.takeBack"),
      cancelLabel: t("c.neverMind"),
      tone: "danger",
    });
    if (reason === null) return;
    setError(null);
    try {
      await json(
        await fetch(`/api/admin/sign-offs?venueId=${venueId}&id=${row.id}&reason=${encodeURIComponent(reason)}`, { method: "DELETE" }),
        t
      );
      announce(t("res.takenBack", { name: row.name }));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("c.failed"));
    }
  }

  const certification = form.kind === "certification";
  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      {askDialog}
      <h3 className="font-semibold">{t("res.soTitle")}</h3>
      <p className="text-sm text-slate-500">
        {withMarks(t("res.soIntro"), {
          signOff: <strong>{t("res.signOffWord")}</strong>,
          certification: <strong>{t("res.certificationWord")}</strong>,
        })}
      </p>
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        {/* Labels above the fields; the person's details are typed by staff, never the browser's own. */}
        <label className={label}>
          {t("res.kind")}
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} className={`mt-1 ${input}`}>
            <option value="operational">{t("res.signOff")}</option>
            <option value="certification">{t("res.certification")}</option>
          </select>
        </label>
        <label className={label}>
          {t("c.name")}
          <input required autoComplete="off" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={`mt-1 w-36 ${input}`} />
        </label>
        <label className={label}>
          {t("c.phone")}
          <input required type="tel" inputMode="tel" autoComplete="off" placeholder={region().phone.example} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={`mt-1 w-36 ${input}`} />
        </label>
        <label className={label}>
          {t("res.accountEmail")}
          <input
            type="email"
            autoComplete="off"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className={`mt-1 w-52 ${input}`}
          />
        </label>
        <label className={label}>
          {t("res.for")}
          <select value={form.sport} onChange={(e) => setForm({ ...form, sport: e.target.value })} className={`mt-1 ${input}`}>
            <option value="">{t("res.anythingHere")}</option>
            {sports.map((s) => (
              <option key={s} value={s}>
                {sportLabel(t.customer, s)}
              </option>
            ))}
          </select>
        </label>
        {certification && (
          <label className={label}>
            {t("res.certRef")}
            <input
              required
              autoComplete="off"
              value={form.reference}
              onChange={(e) => setForm({ ...form, reference: e.target.value })}
              className={`mt-1 w-52 ${input}`}
            />
          </label>
        )}
        <label className={label}>
          {certification ? t("res.runsOut") : t("res.untilOptional")}
          <input
            type="date"
            required={certification}
            value={form.expiresOn}
            onChange={(e) => setForm({ ...form, expiresOn: e.target.value })}
            className={`mt-1 ${input}`}
          />
          <StaffDateWords value={form.expiresOn} />
        </label>
        <label className={label}>
          {t("res.note")}
          <input autoComplete="off" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={`mt-1 w-40 ${input}`} />
        </label>
        <label className="flex items-center gap-1 text-xs text-slate-600">
          <input type="checkbox" checked={form.wholeBusiness} onChange={(e) => setForm({ ...form, wholeBusiness: e.target.checked })} />
          {t("res.everyBranch")}
        </label>
        <button type="submit" className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700">
          {t("res.record")}
        </button>
        <ParticipantPicker venueId={venueId} phone={form.phone} guardianName={form.name} value={who} onChange={setWho} />
      </form>
      {rows.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span>
                {r.kind === "certification" ? `📜 ${r.reference} · ` : ""}
                {r.name}
                {r.managedPersonId ? ` (${t("ptc.ind.participant")})` : ""} · {r.phone} · {r.sport ? (
                  <>
                    <ActivityGlyph sport={r.sport} /> {sportLabel(t.customer, r.sport)}
                  </>
                ) : (
                  t("res.anything")
                )}
                {r.businessId ? ` · ${t("res.everyBranchRow")}` : ""}
                {r.expiresOn ? ` · ${t("res.untilDate", { date: r.expiresOn })}` : ""}
                {` · ${r.userId ? t("res.accountLinked") : t("res.noAccount")}`}
                {` · ${t("res.byOn", { name: r.adminName ?? t("res.staff"), date: clock.day(r.createdAt, venueId) })}`}
                {r.note ? ` · ${r.note}` : ""}
              </span>
              <button type="button" onClick={() => void revoke(r)} className="text-xs text-red-600 hover:underline">
                {t("res.takeBack")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
