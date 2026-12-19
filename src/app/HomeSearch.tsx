"use client";

import { GlyphTile } from "@/components/Glyph";
import { useT } from "@/components/Language";
import { DAY_PARTS, type DayPart } from "@/lib/day-parts";
import {
  HOME_LENGTHS,
  HOME_LEVELS,
  HOME_MODE_SPECS,
  homeQuery,
  homeSearchHref,
  readHomeChoice,
  sportForMode,
  type HomeChoice,
  type HomeLevel,
  type HomeMode,
  type HomeModeOffer,
  type HomeNearChoice,
} from "@/lib/home-modes";
import { sportLabel } from "@/lib/i18n";
import { lengthLabel } from "@/lib/length-label";
import { readJson } from "@/lib/read-response";
import { addRecent, clearRecent, readRecent, RECENT_KEY, recentKey, removeRecent, type RecentSearch } from "@/lib/recent-searches";
import { announce } from "@/components/ui/Announcer";
import { intlTag } from "@/lib/region";
import { addDays, todayISO } from "@/lib/time";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import "@/lib/phrases/home";

/** Days offered, today first: the classes and games pages look two weeks ahead, and so does this. */
const DAYS = 14;
/**
 * What this browser remembers of the last search made here: its way in and its place (never sent anywhere). Not the
 * activity: the activity scopes the whole page, which the server draws from the address, so a choice only this browser
 * knew would show a panel the page below disagrees with (ADR 0096 as amended on 10 December 2026).
 */
const MEMORY = "mysenam.home";

interface Remembered {
  mode?: HomeMode;
  near?: HomeNearChoice | null;
}

function remembered(): Remembered {
  try {
    const raw = window.localStorage.getItem(MEMORY);
    return raw ? (JSON.parse(raw) as Remembered) : {};
  } catch {
    return {};
  }
}

function remember(c: HomeChoice) {
  try {
    window.localStorage.setItem(MEMORY, JSON.stringify({ mode: c.mode, near: c.near } satisfies Remembered));
  } catch {
    // A private window or blocked storage: the next visit starts afresh.
  }
}

/**
 * The front page's ways in and its search, one panel (ADR 0096): choosing what to do (book a venue, join a class,
 * find a game, drop in) changes the fields below it in place, keeping the activity, place and day where the new
 * mode has them; *Find* hands the choices to the page that searches them. The choices are written into the front
 * page's address as they change, so Back, a refresh or a shared link finds them again.
 *
 * The activity is the whole page's (decision D-2, option B): a guest starts on all activities; a signed-in customer on
 * their usual one (`usualSport`, from the server, shown in the field), and either way a change of activity asks the
 * server to draw the page again for it (the venue list, its prices, the games, classes and places to drop in).
 */
export function HomeSearch({
  offers,
  start,
  usualSport = "",
  scope,
}: {
  offers: HomeModeOffer[];
  start: Partial<HomeChoice>;
  usualSport?: string;
  /** The activity the server drew the page for ("" all), so the field follows a link of the page's own (*Show all activities*). */
  scope?: string;
}) {
  const t = useT();
  const router = useRouter();
  const today = todayISO();
  const enabled = offers.map((o) => o.mode);
  const offerFor = (m: HomeMode) => offers.find((o) => o.mode === m)?.sports ?? [];
  const firstChoice = (from: Partial<HomeChoice>): HomeChoice => {
    const mode = from.mode && enabled.includes(from.mode) ? from.mode : (enabled[0] ?? "venue");
    const spec = HOME_MODE_SPECS[mode];
    const date = from.date && from.date >= today && from.date <= addDays(today, DAYS - 1) ? from.date : "";
    return {
      mode,
      sport: sportForMode(from.sport, offerFor(mode), spec.anyActivity, usualSport),
      date,
      time: from.time ?? "any",
      minutes: from.minutes ?? null,
      level: from.level ?? "",
      near: from.near ?? null,
    };
  };
  const [choice, setChoice] = useState<HomeChoice>(() => firstChoice(start));
  const [place, setPlace] = useState(start.near?.where ?? "");
  const [status, setStatus] = useState<null | "locating" | "locationFailed" | "notFound" | "searching" | "needsActivity">(null);
  // *More options* starts open when the address chose one of them (a length), so a choice is never hidden.
  const [more, setMore] = useState(Boolean(start.minutes));
  const wrote = useRef(false);
  // The choices from before the address was read: never written back over it.
  const unread = useRef(choice);
  // Whether the activity is somebody's choice (picked here, or from the address) rather than the default (the usual
  // one, or all): only a choice is carried to another way in; otherwise each way starts on the default again.
  const picked = useRef(start.sport !== undefined);
  const ids = useId();
  // This browser's recent searches (lib/recent-searches.ts), read once arrived: the server has none to draw.
  const [recent, setRecent] = useState<RecentSearch[]>([]);

  // On arriving (and on coming Back, when the page may be the one kept from before): the address first, then the way
  // and place this browser remembers, then the defaults: a court search, on all activities, or on a signed-in
  // customer's usual one.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const fromAddress = readHomeChoice(q, enabled);
    const memory = q.has("for") || q.has("sport") ? {} : remembered();
    const merged: Partial<HomeChoice> = {
      ...(memory.mode ? { mode: memory.mode } : {}),
      ...(memory.near ? { near: memory.near } : {}),
      ...fromAddress,
    };
    const next = firstChoice(merged);
    picked.current = merged.sport !== undefined;
    setChoice(next);
    setPlace(next.near?.where ?? "");
    if (next.minutes) setMore(true);
    setRecent(readRecent());
    // Only the address read once; the choices write it from here on.
    wrote.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arriving
  }, []);

  // A clear in another tab (including clearing all browser storage), or a
  // page restored from the browser's back/forward cache, must not keep showing
  // the previous visitor's search chips.
  useEffect(() => {
    const refresh = () => setRecent(readRecent());
    const changed = (event: StorageEvent) => {
      if (event.key === RECENT_KEY || event.key === null) refresh();
    };
    window.addEventListener("storage", changed);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener("pageshow", refresh);
    };
  }, []);

  // The address follows the choices, without a new history entry for each one. The activity is written where it is not
  // the page's default; a change of activity has the server draw the page again for it (without a jump to the top),
  // anything else only changes the address.
  useEffect(() => {
    if (!wrote.current || choice === unread.current) return;
    const now = new URLSearchParams(window.location.search);
    const qs = homeQuery(choice, now, usualSport);
    const url = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    if (url === `${window.location.pathname}${window.location.search}${window.location.hash}`) return;
    if ((new URLSearchParams(qs).get("sport") ?? "") !== (now.get("sport") ?? "")) router.replace(url, { scroll: false });
    else window.history.replaceState(window.history.state, "", url);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the choices alone decide the address
  }, [choice]);

  // The page drawn again for another activity by one of its own links, or Back: the field follows it, so the next
  // change here does not put the old activity back.
  const drawnFor = useRef(scope);
  useEffect(() => {
    if (scope === undefined || drawnFor.current === scope) return;
    drawnFor.current = scope;
    picked.current = scope !== usualSport;
    setChoice((c) => (c.sport === scope ? c : { ...c, sport: sportForMode(scope, offerFor(c.mode), HOME_MODE_SPECS[c.mode].anyActivity, usualSport) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the page's activity alone
  }, [scope]);

  const spec = HOME_MODE_SPECS[choice.mode];
  const sports = offerFor(choice.mode);
  const has = (f: (typeof spec.fields)[number]) => spec.fields.includes(f);

  function pickMode(mode: HomeMode) {
    if (status === "needsActivity") setStatus(null);
    setChoice((c) => {
      const s = HOME_MODE_SPECS[mode];
      return { ...c, mode, sport: sportForMode(picked.current ? c.sport : undefined, offerFor(mode), s.anyActivity, usualSport) };
    });
  }

  // A radio group moves with the arrow keys, and only the chosen card is a tab stop.
  function onModeKey(e: React.KeyboardEvent, i: number) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = enabled[(i + step + enabled.length) % enabled.length];
    pickMode(next);
    document.getElementById(`${ids}-mode-${next}`)?.focus();
  }

  function locate() {
    if (choice.near && choice.near.where === null) {
      setChoice((c) => ({ ...c, near: null }));
      return;
    }
    if (!navigator.geolocation) return setStatus("locationFailed");
    setStatus("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setStatus(null);
        setPlace("");
        setChoice((c) => ({ ...c, near: { lat: pos.coords.latitude, lng: pos.coords.longitude, km: c.near?.km ?? 10, where: null } }));
      },
      () => setStatus("locationFailed"),
      { timeout: 10_000 }
    );
  }

  async function go(e: React.FormEvent) {
    e.preventDefault();
    // A court search, or dropping in, is for one activity: with all of them chosen and more than one offered, the search page
    // could only ask for one, below its whole form (B305). Asked here, beside the field, before leaving the page.
    if ((choice.mode === "venue" || choice.mode === "dropin") && !choice.sport && sports.length > 1) {
      setStatus("needsActivity");
      document.getElementById(`${ids}-sport`)?.focus();
      return;
    }
    let near = choice.near;
    const typed = place.trim();
    // A place typed and not yet looked up is looked up now; an empty one means anywhere, unless it is the phone's own.
    if (typed && near?.where !== typed) {
      setStatus("searching");
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(typed)}`);
        const data = (await readJson(res)) as { found?: { lat: number; lng: number } | null };
        if (!res.ok || !data.found) return setStatus("notFound");
        near = { lat: data.found.lat, lng: data.found.lng, km: near?.km ?? 10, where: typed };
      } catch {
        return setStatus("notFound");
      }
    } else if (!typed && near?.where) near = null;
    const final = { ...choice, near };
    setChoice(final);
    remember(final);
    setRecent(addRecent(final));
    setStatus(null);
    router.push(homeSearchHref(final, today));
  }

  // A recent search run again from today: its choices in the panel, and its search. "Near you" asks the phone afresh,
  // as its position was never kept.
  function runAgain(r: RecentSearch) {
    const spec = HOME_MODE_SPECS[r.mode];
    const launch = (near: HomeNearChoice | null) => {
      const final: HomeChoice = { mode: r.mode, sport: r.sport, date: "", time: r.time, minutes: r.minutes, level: r.level, near };
      picked.current = true;
      setChoice(final);
      setPlace(near?.where ?? "");
      remember(final);
      setRecent(addRecent(final));
      setStatus(null);
      router.push(homeSearchHref({ ...final, sport: spec.fields.includes("activity") ? final.sport : "" }, today));
    };
    if (!r.place) return launch(null);
    if ("where" in r.place) return launch({ lat: r.place.lat, lng: r.place.lng, km: r.place.km, where: r.place.where });
    const km = r.place.km;
    if (!navigator.geolocation) return setStatus("locationFailed");
    setStatus("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => launch({ lat: pos.coords.latitude, lng: pos.coords.longitude, km, where: null }),
      () => setStatus("locationFailed"),
      { timeout: 10_000 }
    );
  }

  function forget(r: RecentSearch) {
    const left = removeRecent(recentKey(r));
    setRecent(left);
    // The next one along takes the focus, else the panel's first field: the focus never falls off the page.
    window.setTimeout(() => {
      const next = document.querySelector<HTMLElement>(`[data-testid="home-recent"] button[data-run]`);
      (next ?? document.getElementById(`${ids}-sport`))?.focus();
    }, 0);
  }

  function forgetAll() {
    setRecent(clearRecent());
    announce(t("recent.cleared"));
    window.setTimeout(() => document.getElementById(`${ids}-sport`)?.focus(), 0);
  }

  // Only what can be searched here now: a way still offered, an activity it still has.
  const shownRecent = recent.filter((r) => enabled.includes(r.mode) && (r.sport === "" || offerFor(r.mode).includes(r.sport)));
  const recentLabel = (r: RecentSearch) =>
    [
      enabled.length > 1 ? t(`home.mode.${r.mode}`) : null,
      r.sport ? sportLabel(t, r.sport) : t("home.field.anyActivity"),
      r.time !== "any" && HOME_MODE_SPECS[r.mode].fields.includes("time") ? t(`quick.time.${r.time}`) : null,
      r.minutes && HOME_MODE_SPECS[r.mode].fields.includes("length") ? lengthLabel(t, r.minutes) : null,
      r.level && HOME_MODE_SPECS[r.mode].fields.includes("level") ? t(`games.level.${r.level}`) : null,
      r.place ? ("where" in r.place ? t("recent.near", { where: r.place.where }) : t("recent.nearYou")) : null,
    ]
      .filter(Boolean)
      .join(" · ");

  const dayName = (d: string) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString(intlTag(t.locale), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i));
  const field = "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand-500";
  const label = "mb-1 block text-xs font-semibold text-slate-600";
  // Tamil's longer words do not fit two tiles to a row on a narrow phone: one to a row there, so no label is cut.
  const narrow = t.locale === "ta" ? "grid-cols-1 min-[420px]:grid-cols-2" : "grid-cols-2";
  const cols = enabled.length === 4 ? `${narrow} lg:grid-cols-4` : enabled.length === 3 ? (t.locale === "ta" ? `${narrow} sm:grid-cols-3` : "grid-cols-3") : narrow;
  const hereNow = choice.near !== null && choice.near.where === null;
  // Three to a row on a phone leaves a label about 60 px beside its icon, which broke words in the middle ("Boo k a ven
  // ue"): there the icon goes above the label, which then has the tile's whole width.
  const stacked = enabled.length === 3 && t.locale !== "ta";
  const tile = stacked ? "flex-col items-center text-center sm:flex-row sm:items-center sm:text-left" : "items-center text-left";

  return (
    <div className="mt-4 rounded-2xl bg-white p-3 text-slate-900 shadow-lg sm:p-4" data-testid="home-search">
      {enabled.length > 1 && (
        <div role="radiogroup" aria-label={t("home.mode.label")} className={`grid gap-2 ${cols}`} data-testid="home-modes">
          {enabled.map((m, i) => {
            const on = m === choice.mode;
            const s = HOME_MODE_SPECS[m];
            return (
              <button
                key={m}
                id={`${ids}-mode-${m}`}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                onClick={() => pickMode(m)}
                onKeyDown={(e) => onModeKey(e, i)}
                data-testid={`home-mode-${m}`}
                className={`flex min-h-16 ${tile} gap-2.5 rounded-xl border-2 p-2.5 transition-colors motion-reduce:transition-none sm:p-3 ${
                  on ? "border-brand-600 bg-brand-50" : "border-slate-200 bg-white hover:border-brand-300"
                }`}
              >
                <GlyphTile name={s.glyph} tone={s.tone} size={36} className={on ? "ring-2 ring-brand-600" : ""} />
                <span className="min-w-0">
                  <span className={`block break-words text-sm font-bold leading-tight ${on ? "text-brand-800" : "text-slate-900"}`}>{t(`home.mode.${m}`)}</span>
                  <span className="mt-0.5 hidden text-xs leading-snug text-slate-600 sm:block">{t(`home.mode.${m}Body`)}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      <form onSubmit={go} className={`${enabled.length > 1 ? "mt-3" : ""} grid grid-cols-2 gap-x-2 gap-y-2.5 lg:grid-cols-12 lg:items-end`} aria-label={t(`home.mode.${choice.mode}`)}>
        {has("activity") && (
          <div className="col-span-2 lg:col-span-2">
            <label htmlFor={`${ids}-sport`} className={label}>
              {t("home.field.activity")}
            </label>
            <select
              id={`${ids}-sport`}
              value={choice.sport}
              onChange={(e) => {
                picked.current = true;
                setChoice((c) => ({ ...c, sport: e.target.value }));
                if (status === "needsActivity") setStatus(null);
              }}
              aria-invalid={status === "needsActivity" || undefined}
              aria-describedby={status === "needsActivity" ? `${ids}-needs-activity` : undefined}
              className={field}
            >
              {spec.anyActivity && <option value="">{t("home.field.anyActivity")}</option>}
              {sports.map((s) => (
                <option key={s} value={s}>
                  {sportLabel(t, s)}
                </option>
              ))}
            </select>
          </div>
        )}
        {has("where") && (
          <div className="col-span-2 lg:col-span-3">
            <label htmlFor={`${ids}-where`} className={label}>
              {t("home.field.where")}
            </label>
            <div className="flex gap-1.5">
              {hereNow ? (
                <span className={`${field} flex items-center font-medium`} data-testid="home-near-you">
                  {t("home.field.nearYou")}
                </span>
              ) : (
                <input
                  id={`${ids}-where`}
                  value={place}
                  onChange={(e) => {
                    setPlace(e.target.value);
                    if (status === "notFound" || status === "locationFailed") setStatus(null);
                  }}
                  placeholder={t("home.field.wherePh")}
                  autoComplete="off"
                  className={`${field} min-w-0`}
                />
              )}
              <button
                type="button"
                onClick={locate}
                aria-pressed={hereNow}
                aria-label={hereNow ? t("home.field.anywhere") : t("near.me")}
                title={hereNow ? t("home.field.anywhere") : t("near.me")}
                className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border text-sm font-semibold ${
                  hereNow ? "border-brand-600 bg-brand-50 text-brand-800" : "border-slate-300 bg-white text-slate-700 hover:border-brand-500"
                }`}
              >
                {hereNow ? "×" : <LocateIcon />}
              </button>
            </div>
          </div>
        )}
        {has("date") && (
          <div className={has("time") || has("level") ? "col-span-1 lg:col-span-2" : "col-span-2 lg:col-span-4"}>
            <label htmlFor={`${ids}-date`} className={label}>
              {t("home.field.when")}
            </label>
            <select id={`${ids}-date`} value={choice.date || (spec.anyDay ? "" : today)} onChange={(e) => setChoice((c) => ({ ...c, date: e.target.value }))} className={field}>
              {spec.anyDay && <option value="">{t("games.anyDay")}</option>}
              {days.map((d, i) => (
                <option key={d} value={d}>
                  {i === 0 ? t("search.today") : i === 1 ? t("quick.tomorrow") : dayName(d)}
                </option>
              ))}
            </select>
          </div>
        )}
        {has("time") && (
          <div className="col-span-1 lg:col-span-2">
            <label htmlFor={`${ids}-time`} className={label}>
              {t("home.field.time")}
            </label>
            <select id={`${ids}-time`} value={choice.time} onChange={(e) => setChoice((c) => ({ ...c, time: e.target.value as DayPart }))} className={field}>
              {(Object.keys(DAY_PARTS) as DayPart[]).map((k) => (
                <option key={k} value={k}>
                  {t(`quick.time.${k}`)}
                </option>
              ))}
            </select>
          </div>
        )}
        {has("level") && (
          <div className="col-span-1 lg:col-span-2">
            <label htmlFor={`${ids}-level`} className={label}>
              {t("home.field.level")}
            </label>
            <select id={`${ids}-level`} value={choice.level} onChange={(e) => setChoice((c) => ({ ...c, level: e.target.value as HomeLevel | "" }))} className={field}>
              <option value="">{t("cdt.filter.anyLevel")}</option>
              {HOME_LEVELS.map((l) => (
                <option key={l} value={l}>
                  {t(`games.level.${l}`)}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="col-span-2 lg:col-span-3">
          <button
            type="submit"
            disabled={status === "searching" || status === "locating"}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-bold text-white hover:bg-primary-hover disabled:opacity-70"
            data-testid="home-go"
          >
            <SearchIcon />
            {t(`home.go.${choice.mode}`)}
          </button>
        </div>
        {(has("length") || status) && (
          <div className="col-span-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs lg:col-span-12">
            {status === "locating" && <span className="text-slate-600">{t("near.locating")}</span>}
            {status === "locationFailed" && (
              <span className="text-slate-700" role="status">
                {t("near.locationFailed")}
              </span>
            )}
            {status === "needsActivity" && (
              <span id={`${ids}-needs-activity`} className="font-medium text-danger" role="alert">
                {t("home.needsActivity")}
              </span>
            )}
            {status === "notFound" && (
              <span className="font-medium text-danger" role="alert">
                {t("near.notFound")}
              </span>
            )}
            {has("length") && (
              <button type="button" onClick={() => setMore((m) => !m)} aria-expanded={more} className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline-offset-2 hover:underline lg:min-h-8">
                {more ? t("home.fewer") : t("home.more")}
              </button>
            )}
            {has("length") && more && (
              <label className="flex items-center gap-2 text-slate-700">
                {t("home.field.length")}
                <select
                  value={choice.minutes ?? ""}
                  onChange={(e) => setChoice((c) => ({ ...c, minutes: e.target.value ? Number(e.target.value) : null }))}
                  className="min-h-9 pointer-coarse:min-h-11 rounded-lg border border-slate-300 bg-white px-2 text-sm"
                >
                  <option value="">{t("home.field.usualLength")}</option>
                  {HOME_LENGTHS.map((m) => (
                    <option key={m} value={m}>
                      {lengthLabel(t, m)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        {choice.mode === "dropin" && <p className="col-span-2 text-xs text-slate-600 lg:col-span-12">{t("home.dropin.note")}</p>}
      </form>

      {shownRecent.length > 0 && (
        <div className="mt-3 border-t border-slate-100 pt-2" data-testid="home-recent">
          <div className="flex items-center justify-between gap-2">
            <h2 id={`${ids}-recent`} className="text-xs font-semibold text-slate-600">
              {t("recent.title")}
            </h2>
            <button type="button" onClick={forgetAll} className="inline-flex min-h-11 items-center px-1 text-xs font-semibold text-brand-700 underline-offset-2 hover:underline">
              {t("recent.clear")}
            </button>
          </div>
          <ul className="flex flex-wrap gap-2" aria-labelledby={`${ids}-recent`}>
            {shownRecent.map((r) => {
              const label = recentLabel(r);
              return (
                <li key={recentKey(r)} className="flex max-w-full items-center rounded-full border border-slate-200 bg-white">
                  <button
                    type="button"
                    data-run
                    onClick={() => runAgain(r)}
                    className="inline-flex min-h-11 min-w-0 items-center truncate rounded-l-full pl-3 pr-1 text-left text-xs font-medium text-slate-800 hover:text-brand-800"
                  >
                    <span className="truncate">{label}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => forget(r)}
                    aria-label={t("recent.remove", { search: label })}
                    title={t("recent.remove", { search: label })}
                    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-r-full text-sm text-slate-500 hover:text-danger"
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="mt-1 text-[11px] text-slate-500">{t("recent.note")}</p>
        </div>
      )}
    </div>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true" focusable="false">
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </svg>
  );
}

function LocateIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
    </svg>
  );
}
