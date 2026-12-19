"use client";

import { readJson } from "@/lib/read-response";
import { sportsOf } from "@/lib/court-activities";
import { useCallback, useEffect, useState } from "react";
import type { Coach, CoachHours } from "@/lib/coaching";
import type { CoachContact, NewCoachLink } from "@/lib/coach-schedule";
import { type Sport } from "@/lib/types";
import { formatMinute } from "@/lib/interval";
import { ClockField } from "@/components/ClockField";
import { longDate, money } from "@/lib/region";
import type { ManagedVenue } from "./shared";
import { sportLabel } from "@/lib/i18n";
import type { StaffPhrase } from "@/lib/staff-i18n";
import { useStaffClock, useStaffT } from "./StaffLanguage";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { LanguageChoice } from "./LanguageChoice";
import { useAnnounce } from "./useAnnounce";
import { announce } from "@/components/ui/Announcer";
import { CopyButton } from "@/components/ui/CopyButton";
import {
  isTeachingLanguage,
  LESSON_FORMATS,
  TEACHING_AGE_MAX,
  TEACHING_LANGUAGES,
  TEACHING_LEVELS,
  teachingLanguageName,
  type LessonFormat,
  type TeachingLanguage,
} from "@/lib/coach-teaching-shared";
import type { Level } from "@/lib/games";
import { offeredLocales } from "@/lib/i18n";

const DAYS: StaffPhrase[] = ["coach.day.0", "coach.day.1", "coach.day.2", "coach.day.3", "coach.day.4", "coach.day.5", "coach.day.6"];

/** What they prefer to teach in one activity, as typed (B142, lib/coach-teaching-shared.ts): every part optional. */
interface TeachDraft {
  levels: Level[];
  ageMin: string;
  ageMax: string;
  formats: LessonFormat[];
  specialities: string;
  qualifications: string;
}

interface Draft {
  id?: number;
  name: string;
  bio: string;
  sports: Sport[];
  rate: string;
  days: number[];
  from: number;
  until: number;
  languages: TeachingLanguage[];
  teach: Partial<Record<Sport, TeachDraft>>;
}

const NOTHING_SAID: TeachDraft = { levels: [], ageMin: "", ageMax: "", formats: [], specialities: "", qualifications: "" };

const blank = (sports: Sport[]): Draft => ({ name: "", bio: "", sports: sports.slice(0, 1), rate: "80", days: [1, 2, 3, 4, 5], from: 9 * 60, until: 17 * 60, languages: [], teach: {} });

/**
 * A venue's coaches for one-to-one lessons: who, what they coach, their fee
 * an hour on top of the court, and when they take lessons. Customers book
 * them from the venue's page; a lesson is a booking like any other.
 */
export function CoachesPanel({ venue }: { venue: ManagedVenue }) {
  const t = useStaffT();
  const clock = useStaffClock();
  const sports = sportsOf(venue.courts);
  const [coaches, setCoaches] = useState<Coach[]>([]);
  const [contacts, setContacts] = useState<Record<number, CoachContact>>({});
  const [emails, setEmails] = useState<Record<number, string>>({});
  // A link just made: shown this once, since only its hash is kept.
  const [fresh, setFresh] = useState<Record<number, NewCoachLink>>({});
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  useAnnounce(error);
  const [confirmDialog, ask] = useConfirm();
  // Who chooses the coach of a new lesson here: the customer (the default), or the venue (lib/lesson-coaches.ts).
  const [choice, setChoice] = useState<"customer" | "venue">("customer");

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/coaches?venueId=${venue.id}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = await readJson(res);
    setCoaches(data.coaches);
    setContacts(data.contacts ?? {});
    setChoice(data.choice === "venue" ? "venue" : "customer");
  }, [venue.id]);

  async function choose(next: "customer" | "venue") {
    setError(null);
    const res = await fetch("/api/admin/coaches", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ venueId: venue.id, action: "choice", choice: next }),
    });
    const data = await readJson(res);
    if (!res.ok) return setError(t.err(data, t("co6.ch.failed")));
    setChoice(data.choice);
    announce(t("c.saved"));
  }

  async function contact(id: number, body: Record<string, unknown>) {
    setError(null);
    const res = await fetch("/api/admin/coaches", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ venueId: venue.id, id, ...body }),
    });
    const data = await readJson(res);
    if (!res.ok) return setError(t.err(data, t("coach.saveFailed")));
    setCoaches(data.coaches);
    setContacts(data.contacts ?? {});
    setFresh(data.link ? { ...fresh, [id]: data.link } : Object.fromEntries(Object.entries(fresh).filter(([k]) => Number(k) !== id)));
    announce(t("c.saved"));
  }
  useEffect(() => {
    void load();
  }, [load]);

  function edit(c: Coach) {
    // One stretch of hours on the days they work: the first one's, which is all this form sets.
    const first: CoachHours | undefined = c.hours[0];
    setDraft({
      id: c.id,
      name: c.name,
      bio: c.bio ?? "",
      sports: c.sports,
      rate: String(c.rate),
      days: [...new Set(c.hours.map((h) => h.weekday))],
      from: first?.from ?? 9 * 60,
      until: first?.until ?? 17 * 60,
      languages: c.teaching?.languages ?? [],
      teach: Object.fromEntries(
        (c.teaching?.activities ?? []).map((a) => [
          a.sport,
          { levels: a.levels, ageMin: a.ageMin === null ? "" : String(a.ageMin), ageMax: a.ageMax === null ? "" : String(a.ageMax), formats: a.formats, specialities: a.specialities ?? "", qualifications: a.qualifications ?? "" },
        ])
      ),
    });
  }

  async function save() {
    if (!draft) return;
    setError(null);
    const res = await fetch("/api/admin/coaches", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        venueId: venue.id,
        id: draft.id,
        name: draft.name,
        bio: draft.bio,
        sports: draft.sports,
        rate: Number(draft.rate),
        hours: draft.days.map((weekday) => ({ weekday, from: draft.from, until: draft.until })),
        // What they prefer to teach, for the activities they coach; blank parts are not said (B142).
        teaching: {
          languages: draft.languages,
          activities: draft.sports.map((sport) => {
            const d = draft.teach[sport] ?? NOTHING_SAID;
            return { sport, levels: d.levels, ageMin: d.ageMin === "" ? null : Number(d.ageMin), ageMax: d.ageMax === "" ? null : Number(d.ageMax), formats: d.formats, specialities: d.specialities, qualifications: d.qualifications };
          }),
        },
      }),
    });
    const data = await readJson(res);
    if (!res.ok) return setError(t.err(data, t("coach.saveFailed")));
    setCoaches(data.coaches);
    setDraft(null);
    announce(t("c.saved"));
  }

  async function retire(c: Coach) {
    if (!(await ask({ title: t("coach.stopTitle", { name: c.name }), body: t("coach.stopBody"), confirmLabel: t("coach.stop"), cancelLabel: t("c.neverMind") }))) return;
    const res = await fetch(`/api/admin/coaches?venueId=${venue.id}&id=${c.id}`, { method: "DELETE" });
    const data = await readJson(res);
    if (!res.ok) return setError(t.err(data, t("coach.saveFailed")));
    setCoaches(data.coaches);
    announce(t("c.saved"));
  }

  const input = "rounded-md border border-slate-300 px-2 py-1 text-sm font-normal text-slate-900";
  const label = "flex flex-col text-xs font-medium text-fg-muted";
  // A chip that is on is filled and ticked, one that is off is outlined: told apart without colour, and said as pressed (B336).
  const toggle = (on: boolean) =>
    `rounded-md border px-2 py-1 text-xs font-medium ${on ? "border-brand-700 bg-brand-700 text-white before:mr-1 before:content-['✓']" : "border-slate-300 bg-white text-slate-600"}`;
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
      <h3 className="font-semibold">{t("coach.title")}</h3>
      <p className="mt-1 text-xs text-slate-500">
        {t("coach.intro")}
      </p>
      <label className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-slate-700">{t("co6.ch.title")}</span>
        <select value={choice} onChange={(e) => void choose(e.target.value === "venue" ? "venue" : "customer")} className={input}>
          <option value="customer">{t("co6.ch.customer")}</option>
          <option value="venue">{t("co6.ch.venue")}</option>
        </select>
      </label>
      <p className="mt-1 text-xs text-slate-500">{t("co6.ch.help")}</p>
      {error && !draft && <p className="mt-1 text-xs font-medium text-red-700">{error}</p>}
      <ul className="mt-2 divide-y divide-slate-100">
        {coaches.map((c) => (
          <li key={c.id} className={`flex flex-wrap items-center justify-between gap-2 py-2 ${c.active ? "" : "opacity-50"}`}>
            <span>
              <span className="font-medium">{c.name}</span> · {c.sports.map((s) => sportLabel(t.customer, s)).join(", ")} ·{" "}
              {t("coach.perHour", { amount: money(c.rate) })}
              <span className="block text-xs text-slate-500">
                {c.active
                  ? c.hours
                      .map((h) => t("coach.hoursSpan", { day: t(DAYS[h.weekday]), from: formatMinute(h.from, t.locale), until: formatMinute(h.until, t.locale) }))
                      .join(", ") || t("coach.noHours")
                  : t("coach.notTaking")}
              </span>
              {/* Set by the coach at their own link (lib/coaching.ts): days off, when nobody can book them. */}
              {c.active && c.timeOff.length > 0 && (
                <span className="block text-xs text-amber-800">
                  {t("coach.away", {
                    list: c.timeOff.map((o) => (o.from === o.until ? longDate(o.from, t.locale) : `${longDate(o.from, t.locale)} – ${longDate(o.until, t.locale)}`) + (o.reason ? ` (${o.reason})` : "")).join(", "),
                  })}
                </span>
              )}
              {c.active && (
                <span className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  <input
                    aria-label={t("coach.emailLabel", { name: c.name })}
                    type="email"
                    autoComplete="off"
                    placeholder={t("coach.emailPh")}
                    value={emails[c.id] ?? contacts[c.id]?.email ?? ""}
                    onChange={(e) => setEmails({ ...emails, [c.id]: e.target.value })}
                    className={`w-52 ${input}`}
                  />
                  <button type="button" className="font-medium text-brand-700 underline" onClick={() => void contact(c.id, { action: "email", email: emails[c.id] ?? contacts[c.id]?.email ?? "" })}>
                    {t("coach.saveEmail")}
                  </button>
                  {/* The language their emails, page and calendar are in; they can choose it at their link too. */}
                  {offeredLocales().length > 1 && (
                    <LanguageChoice
                      label={t("sl8.lang.coach", { name: c.name })}
                      value={contacts[c.id]?.locale}
                      onChange={(locale) => void contact(c.id, { action: "locale", locale: locale || null })}
                      locales={offeredLocales()}
                      className={input}
                    />
                  )}
                  {contacts[c.id]?.linkUntil ? (
                    <>
                      <span className="text-slate-500">{t("coach.linkUntil", { date: longDate(clock.day(contacts[c.id]!.linkUntil!, venue.id), t.locale) })}</span>
                      <button
                        type="button"
                        className="font-medium text-brand-700 underline"
                        onClick={async () => {
                          const yes = await ask({ title: t("coach.newLinkTitle", { name: c.name }), body: t("coach.newLinkBody"), confirmLabel: t("coach.newLink"), cancelLabel: t("c.neverMind"), tone: "danger" });
                          if (yes) void contact(c.id, { action: "link", on: true });
                        }}
                      >
                        {t("coach.newLink")}
                      </button>
                      <button
                        type="button"
                        className="font-medium text-red-700 underline"
                        onClick={async () => {
                          const yes = await ask({ title: t("coach.withdrawTitle", { name: c.name }), body: t("coach.withdrawBody"), confirmLabel: t("coach.withdrawLink"), cancelLabel: t("c.neverMind"), tone: "danger" });
                          if (yes) void contact(c.id, { action: "link", on: false });
                        }}
                      >
                        {t("coach.withdrawLink")}
                      </button>
                    </>
                  ) : (
                    <button type="button" className="font-medium text-brand-700 underline" onClick={() => void contact(c.id, { action: "link", on: true })}>
                      {t("coach.makeLink")}
                    </button>
                  )}
                </span>
              )}
              {c.active && fresh[c.id] && (
                <span className="mt-1 block rounded-md bg-amber-50 p-2 text-xs text-amber-900">
                  {t("coach.shownOnce")}
                  <input readOnly aria-label={t("coach.copyLink")} value={fresh[c.id].pageUrl} className={`mt-1 block w-full ${input}`} onFocus={(e) => e.target.select()} />
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <CopyButton text={fresh[c.id].pageUrl} label={t("coach.copyLink")} copiedLabel={t("c.copied")} failedLabel={t("c.copyFailed")} className="font-medium text-brand-700 underline" testId={`coach-copy-link-${c.id}`} />
                    <CopyButton text={fresh[c.id].calendarUrl} label={t("coach.copyCalendar")} copiedLabel={t("c.copied")} failedLabel={t("c.copyFailed")} className="font-medium text-brand-700 underline" testId={`coach-copy-calendar-${c.id}`} />
                  </span>
                </span>
              )}
            </span>
            <span className="flex gap-3 text-xs font-medium">
              <button onClick={() => edit(c)} className="text-brand-700 underline">
                {c.active ? t("c.change") : t("coach.bringBack")}
              </button>
              {c.active && (
                <button onClick={() => retire(c)} className="text-red-700 underline">
                  {t("coach.stop")}
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {draft ? (
        // A form, so Enter in the name or fee saves the coach; the toggles below are buttons that only toggle.
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          className="mt-3 space-y-2 rounded-lg border border-slate-200 p-3"
        >
          {/* The coach's details, typed by staff: never the browser's own. */}
          <div className="flex flex-wrap items-end gap-2">
            <label className={label}>
              {t("coach.namePh")}
              <input autoComplete="off" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={`mt-1 ${input}`} />
            </label>
            <label className={label}>
              {t("coach.fee")}
              <input type="number" min={0} step={0.01} inputMode="decimal" value={draft.rate} onChange={(e) => setDraft({ ...draft, rate: e.target.value })} className={`mt-1 w-24 ${input}`} />
            </label>
          </div>
          <label className={label}>
            {t("coach.aboutPh")}
            <textarea autoComplete="off" rows={2} value={draft.bio} onChange={(e) => setDraft({ ...draft, bio: e.target.value })} className={`mt-1 w-full ${input}`} />
          </label>
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 text-xs text-slate-600">{t("coach.coaches")}</span>
            {sports.map((s) => (
              <button key={s} type="button" aria-pressed={draft.sports.includes(s)} onClick={() => setDraft({ ...draft, sports: draft.sports.includes(s) ? draft.sports.filter((x) => x !== s) : [...draft.sports, s] })} className={toggle(draft.sports.includes(s))}>
                {sportLabel(t.customer, s)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 text-xs text-slate-600">{t("coach.takesLessons")}</span>
            {DAYS.map((d, i) => (
              <button key={d} type="button" aria-pressed={draft.days.includes(i)} onClick={() => setDraft({ ...draft, days: draft.days.includes(i) ? draft.days.filter((x) => x !== i) : [...draft.days, i] })} className={toggle(draft.days.includes(i))}>
                {t(d)}
              </button>
            ))}
            <ClockField label={t("c.from")} value={draft.from} onChange={(m) => setDraft({ ...draft, from: m })} className={input} />
            {t("coach.to")}
            <ClockField label={t("c.until")} value={draft.until} after={draft.from} onChange={(m) => setDraft({ ...draft, until: m })} className={input} />
          </div>
          <fieldset className="space-y-2 rounded-md border border-slate-200 p-2">
            <legend className="px-1 text-xs font-medium text-slate-700">{t("coach.t.title")}</legend>
            <p className="text-xs text-slate-500">{t("coach.t.help")}</p>
            {/* The install's languages to tap, and any other from the list (B142), each named in the reader's language. */}
            <div className="flex flex-wrap items-center gap-1" data-testid="coach-teach-languages">
              <span className="mr-1 text-xs text-slate-600">{t("coach.t.languages")}</span>
              {TEACHING_LANGUAGES.filter((l) => (offeredLocales() as string[]).includes(l) || draft.languages.includes(l)).map((l) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={draft.languages.includes(l)}
                  onClick={() => setDraft({ ...draft, languages: draft.languages.includes(l) ? draft.languages.filter((x) => x !== l) : [...draft.languages, l] })}
                  className={toggle(draft.languages.includes(l))}
                >
                  {teachingLanguageName(l, t.customer.locale)}
                </button>
              ))}
              <select
                aria-label={t("coach.t.moreLanguages")}
                value=""
                onChange={(e) => isTeachingLanguage(e.target.value) && setDraft({ ...draft, languages: [...draft.languages, e.target.value] })}
                className={`text-xs ${input}`}
              >
                <option value="">{t("coach.t.moreLanguages")}</option>
                {TEACHING_LANGUAGES.filter((l) => !(offeredLocales() as string[]).includes(l) && !draft.languages.includes(l))
                  .map((l) => ({ l, name: teachingLanguageName(l, t.customer.locale) }))
                  .sort((a, b) => a.name.localeCompare(b.name, t.customer.locale))
                  .map(({ l, name }) => (
                    <option key={l} value={l}>
                      {name}
                    </option>
                  ))}
              </select>
            </div>
            {draft.sports.map((s) => {
              const d = draft.teach[s] ?? NOTHING_SAID;
              const set = (next: Partial<TeachDraft>) => setDraft({ ...draft, teach: { ...draft.teach, [s]: { ...d, ...next } } });
              const flip = <K extends string>(list: K[], v: K) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
              const sport = sportLabel(t.customer, s);
              return (
                <div key={s} className="space-y-1 border-t border-slate-100 pt-2" data-testid={`coach-teach-${s}`}>
                  <p className="text-xs font-medium text-slate-700">{sport}</p>
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-xs text-slate-600">{t("coach.t.levels")}</span>
                    {TEACHING_LEVELS.map((l) => (
                      <button key={l} type="button" aria-pressed={d.levels.includes(l)} onClick={() => set({ levels: flip(d.levels, l) })} className={toggle(d.levels.includes(l))}>
                        {t.customer(`games.level.${l}`)}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-xs text-slate-600">{t("coach.t.formats")}</span>
                    {LESSON_FORMATS.map((f) => (
                      <button key={f} type="button" aria-pressed={d.formats.includes(f)} onClick={() => set({ formats: flip(d.formats, f) })} className={toggle(d.formats.includes(f))}>
                        {t.customer(`coach.t.format.${f}`)}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input aria-label={`${t("coach.t.ageFrom")} · ${sport}`} placeholder={t("coach.t.ageFrom")} type="number" min={0} max={TEACHING_AGE_MAX} step={1} value={d.ageMin} onChange={(e) => set({ ageMin: e.target.value })} className={`w-28 ${input}`} />
                    <input aria-label={`${t("coach.t.ageTo")} · ${sport}`} placeholder={t("coach.t.ageTo")} type="number" min={0} max={TEACHING_AGE_MAX} step={1} value={d.ageMax} onChange={(e) => set({ ageMax: e.target.value })} className={`w-28 ${input}`} />
                  </div>
                  <input aria-label={`${t("coach.t.specialPh")} · ${sport}`} placeholder={t("coach.t.specialPh")} maxLength={120} value={d.specialities} onChange={(e) => set({ specialities: e.target.value })} className={`w-full ${input}`} />
                  <input aria-label={`${t("coach.t.qualifiedPh")} · ${sport}`} placeholder={t("coach.t.qualifiedPh")} maxLength={200} value={d.qualifications} onChange={(e) => set({ qualifications: e.target.value })} className={`w-full ${input}`} />
                </div>
              );
            })}
          </fieldset>
          <div className="flex gap-2">
            <button type="submit" className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white">
              {t("coach.save")}
            </button>
            <button type="button" onClick={() => setDraft(null)} className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700">
              {t("c.cancel")}
            </button>
          </div>
          {error && <p className="text-xs font-medium text-red-700">{error}</p>}
        </form>
      ) : (
        <button onClick={() => setDraft(blank(sports))} className="mt-2 rounded-md border border-brand-300 px-3 py-1.5 text-xs font-semibold text-brand-700">
          {t("coach.add")}
        </button>
      )}
      {confirmDialog}
    </section>
  );
}
