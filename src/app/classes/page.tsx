"use client";
import { LocationAttribution } from "@/components/LocationAttribution";

import { readJson } from "@/lib/read-response";
import { useManagedPeople, useStartingWho, WhoTakesPart, whoBody } from "@/components/WhoTakesPart";
import { explainGuard } from "@/components/ManagedPeople";
import { ActivityGlyph } from "@/components/Glyph";
import { accountDetour } from "@/lib/phone-detour";
import WaiverTick from "@/components/WaiverTick";
import { useCallback, useEffect, useRef, useState } from "react";
import { readListStart } from "@/lib/list-start";
import AddonPicker, { pickedList, pickedTotal, type OfferedAddon, type Picked } from "@/components/AddonPicker";
import { forgetGuest, rememberedGuest, rememberGuest } from "@/lib/guest-memory";
import { rememberBooking } from "@/lib/device-bookings";
import BookingAs, { accountGives } from "@/components/BookingAs";
import ChatLink from "@/components/ChatLink";
import ClassIncluded from "@/components/ClassIncluded";
import PayOnline from "@/components/PayOnline";
import Dialog from "@/components/Dialog";
import WaitlistLeaveLink from "@/components/WaitlistLeaveLink";
import { addDays, formatHour, todayISO } from "@/lib/time";
import { formatMinute } from "@/lib/interval";
import { WhatsAppShare } from "@/components/WhatsAppShare";
import { downloadIcs, googleCalendarUrl, type BookingShareInfo } from "@/lib/booking-links";
import Link from "next/link";
import { ClassSession, Sport } from "@/lib/types";
import { NearPicker, type NearChoice } from "@/components/NearPicker";
import { signedInUser } from "@/components/signed-in";
import { PlayerJourneyLinks } from "@/components/PlayerJourneyLinks";
import { SavedDiscovery } from "@/components/SavedDiscovery";
import { useFavouriteCoaches, CoachSaveButton, SavedCoaches, type CoachFavourites } from "@/components/FavouriteCoaches";
import { UpcomingLearning } from "@/components/UpcomingActivityPreview";
import { LearningSuggestions } from "@/components/LearningSuggestions";
import { journeyHref } from "@/lib/player-journey";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { sportLabel } from "@/lib/i18n";
import type { T } from "@/lib/i18n";
import { localTimeOf, money, shortDate } from "@/lib/region";
import { EmptyState } from "@/components/EmptyState";
import { DateStrip } from "@/components/DateStrip";
import { agesWords, ClassFacts } from "@/components/ClassFacts";
import { CLASS_AGE_MAX, hasAgeRange } from "@/lib/class-details-shared";
import type { Level } from "@/lib/games";
import { DateWords } from "@/components/DateWords";
import { Button, ButtonLink } from "@/components/ui/Button";
import { PLAYER_PAGE, PLAYER_RECORD, PLAYER_PANEL, PLAYER_SECTION_TITLE, PLAYER_LINK, playerChip } from "@/components/ui/player-surface";
import { PlayerHeading } from "@/components/ui/PlayerHeading";
import { announce } from "@/components/ui/Announcer";
import { sourceQuery } from "@/lib/booking-source";
import type { PublicCoach } from "@/lib/coach-finder";
import {
  isLessonFormat,
  isTeachingAgeGroup,
  isTeachingLanguage,
  isTeachingLevel,
  teachingLanguageName,
  type LessonFormat,
  type TeachingAgeGroup,
  type TeachingLanguage,
} from "@/lib/coach-teaching-shared";
import { CoachTeachingFacts } from "@/components/CoachTeachingFacts";
import { startingPriceText } from "@/lib/activity-prices";
import "@/lib/phrases/classes";

function dateLabel(t: T, date: string): string {
  return shortDate(date, t.locale, true);
}

/**
 * Classes and coaching (DSC-24): classes to join, the next two weeks across every venue (ADR 0082), and the coaches
 * venues show on their own pages for one-to-one lessons, by activity, day, area or distance. The choices offered are
 * only those that lead to a class or a coach, each with how many, from the same answers as the lists.
 */
export default function ClassesPage() {
  const t = useT();
  const favourites = useFavouriteCoaches();
  const today = todayISO();
  const dates = Array.from({ length: 14 }, (_, i) => addDays(today, i));
  const [sport, setSport] = useState<Sport | "">("");
  const [date, setDate] = useState("");
  const [area, setArea] = useState("");
  const [near, setNear] = useState<NearChoice | null>(null);
  // What a class says about itself (lib/class-details-shared.ts): a level (that level or all levels) and an age it suits.
  const [level, setLevel] = useState<Level | "">("");
  const [age, setAge] = useState("");
  const [levels, setLevels] = useState<{ level: Level; count: number }[]>([]);
  const [ageRanged, setAgeRanged] = useState(false);
  const [sports, setSports] = useState<{ sport: Sport; count: number }[]>([]);
  const [areas, setAreas] = useState<{ area: string; count: number }[]>([]);
  const [listYourClasses, setListYourClasses] = useState(false);
  const [days, setDays] = useState<Record<string, number> | null>(null);
  const [classes, setClasses] = useState<ClassSession[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enrolling, setEnrolling] = useState<ClassSession | null>(null);
  // Coaching across venues, as each venue's page shows it (lib/coach-finder.ts): the same choices, the activities and
  // areas it has counted beside the classes'.
  const [coaches, setCoaches] = useState<PublicCoach[]>([]);
  const [coachSports, setCoachSports] = useState<{ sport: Sport; count: number }[]>([]);
  const [coachAreas, setCoachAreas] = useState<{ area: string; count: number }[]>([]);
  // How many coaches match, and where the next page starts (null: none left), for *Show more coaches* (B142).
  const [coachTotal, setCoachTotal] = useState(0);
  const [coachNext, setCoachNext] = useState<number | null>(null);
  const [coachMore, setCoachMore] = useState(false);
  // What the venue says a coach teaches, as choices for the coaches only (B142): a language, a level, an age group, a
  // kind of lesson, each counted beside the others; a coach with nothing said for one is never found by it, and a level,
  // ages and a kind of lesson chosen together are all said of one activity.
  const [coachLanguage, setCoachLanguage] = useState<TeachingLanguage | "">("");
  const [coachLevel, setCoachLevel] = useState<Level | "">("");
  const [coachAges, setCoachAges] = useState<TeachingAgeGroup | "">("");
  const [coachFormat, setCoachFormat] = useState<LessonFormat | "">("");
  const [coachFacets, setCoachFacets] = useState<CoachFacets>({ languages: [], levels: [], ageGroups: [], formats: [] });
  // The choices the coaches shown were asked with: a later page is asked with the same, and kept only if they still hold.
  const coachQuery = useRef("");
  // The address may start the choice — `?sport=yoga&date=2026-11-21`, as court search links here — read once before the first load.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const start = readListStart(q, 14);
    if (start.sport) setSport(start.sport as Sport);
    if (start.date) setDate(start.date);
    if (start.level) setLevel(start.level);
    // A place, as the front page hands a search over (ADR 0096).
    if (start.near) setNear(start.near);
    else if (q.get("area")) setArea(q.get("area")!.slice(0, 80));
    const a = q.get("age");
    if (a && /^\d{1,2}$/.test(a)) setAge(a);
    // What a coach teaches, as a shared link may give it (B142).
    const teaches = q.get("coachLang");
    if (isTeachingLanguage(teaches)) setCoachLanguage(teaches);
    const coachLevelAsked = q.get("coachLevel");
    if (isTeachingLevel(coachLevelAsked)) setCoachLevel(coachLevelAsked);
    const coachAgesAsked = q.get("coachAges");
    if (isTeachingAgeGroup(coachAgesAsked)) setCoachAges(coachAgesAsked);
    const coachFormatAsked = q.get("coachFormat");
    if (isLessonFormat(coachFormatAsked)) setCoachFormat(coachFormatAsked);
    // One class, from a link to it (the next term's email): opened to enrol, wherever it is in the diary.
    const one = q.get("class");
    if (one && /^\d{1,10}$/.test(one))
      void fetch(`/api/classes?class=${one}`, { cache: "no-store" })
        .then((r) => readJson(r))
        .then((d) => {
          const found = (d?.classes ?? [])[0] as ClassSession | undefined;
          if (found) setEnrolling(found);
        })
        .catch(() => {});
    setReady(true);
  }, []);

  /** The choices both lists take: the activity, the day, and the area or a place. */
  const placeParams = useCallback(() => {
    const params = new URLSearchParams();
    if (sport) params.set("sport", sport);
    if (date) params.set("date", date);
    if (near) {
      params.set("near", `${near.lat.toFixed(5)},${near.lng.toFixed(5)}`);
      params.set("km", String(near.km));
    } else if (area) params.set("area", area);
    return params;
  }, [sport, date, area, near]);

  // Coaching by activity, place and day (a day: those taking lessons then), and by what the venue says they teach
  // (B142); a class's level or age is not a coach's. Coaching that cannot be read is left out.
  const loadCoaches = useCallback(() => {
    const params = placeParams();
    if (coachLanguage) params.set("lang", coachLanguage);
    if (coachLevel) params.set("level", coachLevel);
    if (coachAges) params.set("ages", coachAges);
    if (coachFormat) params.set("format", coachFormat);
    const asked = params.toString();
    coachQuery.current = asked;
    void fetch(`/api/coaches${asked ? `?${asked}` : ""}`, { cache: "no-store" })
      .then((r) => (r.ok ? readJson(r) : null))
      .then((d) => {
        if (coachQuery.current !== asked) return;
        const list: PublicCoach[] = Array.isArray(d?.coaches) ? d.coaches : [];
        setCoaches(list);
        setCoachTotal(typeof d?.total === "number" ? d.total : list.length);
        setCoachNext(typeof d?.next === "number" ? d.next : null);
        setCoachSports(Array.isArray(d?.sports) ? d.sports : []);
        setCoachAreas(Array.isArray(d?.areas) ? d.areas : []);
        setCoachFacets({
          languages: Array.isArray(d?.languages) ? d.languages : [],
          levels: Array.isArray(d?.levels) ? d.levels : [],
          ageGroups: Array.isArray(d?.ageGroups) ? d.ageGroups : [],
          formats: Array.isArray(d?.formats) ? d.formats : [],
        });
      })
      .catch(() => {
        setCoaches([]);
        setCoachTotal(0);
        setCoachNext(null);
      });
  }, [placeParams, coachLanguage, coachLevel, coachAges, coachFormat]);

  const classVersion = useRef(0);
  const load = useCallback(async () => {
    const version = ++classVersion.current;
    setError(null);
    setClasses(null);
    const params = placeParams();
    if (level) params.set("level", level);
    const ageN = age.trim() === "" ? null : Number(age);
    if (ageN !== null && Number.isInteger(ageN) && ageN >= 0 && ageN <= CLASS_AGE_MAX) params.set("age", String(ageN));
    try {
      const res = await fetch(`/api/classes${params.size ? `?${params}` : ""}`, {
        cache: "no-store",
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("classes.loadFailed"));
      if (version !== classVersion.current) return;
      setClasses(data.classes);
      setSports(data.sports ?? []);
      setAreas(data.areas ?? []);
      setListYourClasses(data.listYourClasses === true);
      setDays(data.days ?? null);
      setLevels(data.levels ?? []);
      setAgeRanged(data.ageRanged === true);
    } catch (err) {
      if (version !== classVersion.current) return;
      setError(err instanceof Error ? err.message : t("classes.loadFailed"));
      setClasses(null);
    }
  }, [placeParams, level, age, t]);

  // The next page of coaches for the same choices, added under those shown (B142).
  const moreCoaches = async () => {
    if (coachNext === null) return;
    const asked = coachQuery.current;
    const params = new URLSearchParams(asked);
    params.set("from", String(coachNext));
    setCoachMore(true);
    try {
      const res = await fetch(`/api/coaches?${params}`, { cache: "no-store" });
      const d = res.ok ? await readJson(res) : null;
      if (coachQuery.current !== asked || !Array.isArray(d?.coaches)) return;
      const page = d.coaches as PublicCoach[];
      setCoaches((shown) => [...shown, ...page.filter((c) => !shown.some((x) => x.id === c.id))]);
      setCoachNext(typeof d.next === "number" ? d.next : null);
    } catch {
      // Left as it is: the button stays to try again.
    } finally {
      setCoachMore(false);
    }
  };

  const filtered = sport !== "" || date !== "" || area !== "" || near !== null || level !== "" || age !== "";
  const showEverything = () => {
    setSport("");
    setDate("");
    setArea("");
    setNear(null);
    setLevel("");
    setAge("");
    setCoachLanguage("");
    setCoachLevel("");
    setCoachAges("");
  };
  // Each activity and area counted for its classes and its coaches together.
  const sum = <K extends string>(lists: { key: K; count: number }[][]) => {
    const n = new Map<K, number>();
    for (const list of lists) for (const { key, count } of list) n.set(key, (n.get(key) ?? 0) + count);
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  const allSports = sum([sports.map((x) => ({ key: x.sport, count: x.count })), coachSports.map((x) => ({ key: x.sport, count: x.count }))]).map(([sport, count]) => ({ sport, count }));
  const allAreas = sum([areas.map((x) => ({ key: x.area, count: x.count })), coachAreas.map((x) => ({ key: x.area, count: x.count }))]).map(([area, count]) => ({ area, count }));
  // The level chosen stays on offer to be let go of, even where it has none now.
  const levelChips = level && !levels.some((l) => l.level === level) ? [...levels, { level, count: 0 }] : levels;
  // The sport chosen stays on offer to be let go of, even where it has none now.
  const sportChips = sport && !allSports.some((s) => s.sport === sport) ? [...allSports, { sport, count: 0 }] : allSports;
  const chip = playerChip;

  useEffect(() => {
    if (ready) loadCoaches();
  }, [loadCoaches, ready]);
  useEffect(() => {
    // Answers still on their way when this effect is left are ignored (the cleanup moves the version on).
    const versions = classVersion;
    if (ready) load();
    return () => { versions.current++; };
  }, [load, ready]);
  const coachFiltered = coachLanguage !== "" || coachLevel !== "" || coachAges !== "" || coachFormat !== "";

  // Classes read best grouped by the day they fall on.
  const byDate = new Map<string, ClassSession[]>();
  for (const session of classes ?? []) {
    byDate.set(session.date, [...(byDate.get(session.date) ?? []), session]);
  }

  return (
    <div className={PLAYER_PAGE}>
      <PlayerHeading title={t("classes.title")} description={t("classes.intro")}>
        <a href="#class-discovery" className={`${PLAYER_LINK} mr-4`}>{t("journey.browseClasses")} <span aria-hidden="true">↓</span></a>
        {/* Coaching is below the classes: one tap to it, saying how many. */}
        {coaches.length > 0 && (
          <a href="#coaching" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary underline underline-offset-2" data-testid="coaching-jump">
            🎓 {t.plural("classes.coachesJump", Math.max(coachTotal, coaches.length))}
          </a>
        )}
      </PlayerHeading>

      <UpcomingLearning enrolling={enrolling !== null} />
      <div id="class-discovery" className={`${PLAYER_RECORD} scroll-mt-20 space-y-3`}>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("quick.sport")}>
          <button onClick={() => setSport("")} aria-pressed={sport === ""} className={chip(sport === "")}>
            {t("classes.all")}
          </button>
          {sportChips.map(({ sport: s, count }) => (
            <button key={s} onClick={() => setSport(s)} aria-pressed={s === sport} className={chip(s === sport)} data-testid={`class-sport-${s}`}>
              <ActivityGlyph sport={s} /> {sportLabel(t, s)} <span className="opacity-70">{count}</span>
            </button>
          ))}
        </div>
        <DateStrip dates={dates} value={date} onChange={setDate} label={t("quick.when")} anyLabel={t("games.anyDay")} counts={days} today={today} />
        {!near && allAreas.length > 1 && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setArea("")} aria-pressed={area === ""} className={chip(area === "")}>
              {t("home.allAreas")}
            </button>
            {allAreas.map((a) => (
              <button key={a.area} onClick={() => setArea(a.area)} aria-pressed={area === a.area} className={chip(area === a.area)}>
                {a.area} <span className="opacity-70">{a.count}</span>
              </button>
            ))}
          </div>
        )}
        <NearPicker value={near} onChange={setNear} />
        {ready && <LearningSuggestions facets={!sport && !error && classes !== null ? sports : []} onPick={setSport} />}
        {ready && <SavedDiscovery choice={{ sport, area, near }} onApply={(saved) => { setSport(saved.sport as Sport); setNear(null); setArea(saved.area); }} />}
        {/* A level, and an age a class suits, offered only where some class says one (ADR 0082). */}
        {levelChips.length > 0 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("cdt.filter.level")} data-testid="class-levels">
            <button onClick={() => setLevel("")} aria-pressed={level === ""} className={chip(level === "")}>
              {t("cdt.filter.anyLevel")}
            </button>
            {levelChips.map(({ level: l, count }) => (
              <button key={l} onClick={() => setLevel(l)} aria-pressed={l === level} className={chip(l === level)} data-testid={`class-level-${l}`}>
                {t(`games.level.${l}`)} <span className="opacity-70">{count}</span>
              </button>
            ))}
          </div>
        )}
        {(ageRanged || age !== "") && (
          <label className="flex items-center gap-2 text-sm text-slate-600">
            {t("cdt.filter.age")}
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={CLASS_AGE_MAX}
              value={age}
              placeholder={t("cdt.filter.agePh")}
              onChange={(e) => setAge(e.target.value)}
              className="w-20 rounded-md border border-slate-300 px-2 py-1 text-sm focus:border-brand-500 focus:outline-none"
              data-testid="class-age"
            />
          </label>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {classes === null ? (
        <div className={`${PLAYER_PANEL} p-8 text-center text-fg-muted`}>
          {t("classes.loading")}
        </div>
      ) : classes.length === 0 && coaches.length > 0 ? (
        // No class to come, but coaches to show below: said for coaching, not as if nothing were here (B143).
        <EmptyState
          title={
            sport ? t("classes.noneForCoaching", { sport: sportLabel(t, sport).toLowerCase() }) : t("classes.noneCoaching")
          }
          sport={sport || undefined}
          glyph="category/studio"
          actions={[
            { label: t("classes.seeCoaches"), href: "#coaching" },
            ...(filtered ? [{ label: t("classes.seeAll"), onClick: showEverything }] : []),
          ]}
        />
      ) : classes.length === 0 ? (
        <EmptyState
          title={sport ? t("classes.noneFor", { sport: sportLabel(t, sport).toLowerCase() }) : t("classes.none")}
          sport={sport || undefined}
          glyph="category/studio"
          body={!filtered && listYourClasses && favourites.confirmedGuest ? t("classes.hostBody") : undefined}
          actions={
            filtered
              ? [
                  { label: t("classes.seeAll"), onClick: showEverything },
                  { label: t("acct.bookOne"), href: journeyHref("/search", { sport, date, near, area }) },
                  { label: t("games.title"), href: journeyHref("/games", { sport, date, near, area }) },
                ]
              : [
                  { label: t("acct.bookOne"), href: "/search" },
                  { label: t("games.title"), href: "/games" },
                  ...(listYourClasses && favourites.confirmedGuest ? [{ label: t("classes.hostAction"), href: "/list-your-venue" }] : []),
                ]
          }
        />
      ) : (
        <div className="space-y-6">
          {[...byDate.entries()].map(([date, sessions]) => (
            <section key={date}>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                {dayHeading(t, date, today)}
              </h2>
              <ul className="mt-2 space-y-2">
                {sessions.map((session) => {
                  const left = session.capacity - session.enrolled;
                  return (
                    <li
                      key={session.id}
                      className={`${PLAYER_RECORD} sm:flex sm:items-center sm:gap-3`}
                      data-testid="class-card"
                    >
                      {/* On a phone the time sits in a narrow column beside the class, and the price and Enrol share the
                          foot of the card, the button at the right; from the small breakpoint all four are one row. */}
                      <div className="flex gap-3 sm:contents">
                      <div className="w-20 shrink-0 font-semibold text-brand-700 sm:w-28">
                        {formatHour(session.startHour, t.locale)}
                        <div className="text-xs font-normal text-slate-500">
                          {t("classes.to", { time: formatHour(session.endHour, t.locale) })}
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-fg break-words">
                          <ActivityGlyph sport={session.sport} /> {session.name}
                          {session.who !== "anyone" && (
                            <span className="ml-2 rounded-full bg-fuchsia-50 px-2 py-0.5 text-xs font-medium text-fuchsia-800">
                              {t(`who.badge.${session.who}`)}
                            </span>
                          )}
                        </div>
                        <div className="text-sm text-fg-muted">
                          {/* What it is, by the activity's own name, then who leads it and where. */}
                          {sportLabel(t, session.sport)} · {t("classes.with", {
                            instructor: session.instructor,
                            venue: session.venueName,
                            area: session.venueArea,
                          })}
                          {session.distanceKm !== undefined && ` · ${t("near.away", { km: session.distanceKm })}`}
                        </div>
                        <LocationAttribution source={session.locationCredit} />
                        <ClassFacts t={t} session={session} today={today} />
                      </div>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 sm:mt-0 sm:justify-end sm:border-0 sm:pt-0">
                      <div className="text-sm sm:text-right">
                        {/* Its price in its own unit: a place for one person at one session. */}
                        <div className="font-bold" data-testid="class-price">{session.price === 0 ? t("price.free") : t("classes.perPerson", { price: money(session.price) })}</div>
                        <div className={left === 0 ? "text-xs text-red-600" : "text-xs text-slate-500"}>
                          {left === 0
                            ? t("classes.full")
                            : t("classes.left", { left, capacity: session.capacity })}
                        </div>
                      </div>
                      <Button onClick={() => setEnrolling(session)} variant={left === 0 ? "secondary" : "primary"} size="lg">
                        {left === 0 ? t("classes.joinWaitlist") : t("classes.enrol")}
                      </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <SavedCoaches favourites={favourites} />
      {(coaches.length > 0 || coachFiltered) && (
        <CoachList
          t={t}
          coaches={coaches}
          favourites={favourites}
          sport={sport}
          listed={listYourClasses}
          more={coachNext !== null ? { busy: coachMore, onMore: () => void moreCoaches() } : null}
          filters={{
            facets: coachFacets,
            language: coachLanguage,
            level: coachLevel,
            ages: coachAges,
            format: coachFormat,
            setLanguage: setCoachLanguage,
            setLevel: setCoachLevel,
            setAges: setCoachAges,
            setFormat: setCoachFormat,
          }}
        />
      )}

      {ready && <PlayerJourneyLinks page="classes" choice={{ sport, date, near, area }} alreadyOffered={!error && classes?.length === 0 && coaches.length === 0 ? (filtered ? [journeyHref("/search", { sport, date, near, area }), journeyHref("/games", { sport, date, near, area })] : ["/search", "/games"]) : []} />}
      {enrolling && (
        <EnrolModal
          t={t}
          session={enrolling}
          onClose={() => setEnrolling(null)}
          onDone={() => {
            setEnrolling(null);
            load();
          }}
        />
      )}
    </div>
  );
}

/** A day's heading in words: *Today* and *Tomorrow* said, then the day itself ("Today · Fri, 11 Dec"). */
function dayHeading(t: T, date: string, today: string): string {
  const day = dateLabel(t, date);
  return date === today ? `${t("search.today")} · ${day}` : date === addDays(today, 1) ? `${t("quick.tomorrow")} · ${day}` : day;
}

/**
 * The coaches venues show on their own pages (lib/coach-finder.ts), and only what those pages show: name, what they
 * coach, the venue and how far, their fee for an hour, labelled as the coach's, with the court or space said apart
 * as on top of it (its price is the booking's quote, shown before booking; B141), the line about them, what the venue
 * says they prefer to teach where it says anything (B142), and the way to book a lesson there: with them by name, or
 * for the activity where the venue assigns the coach. Above them, the choices of what a coach teaches (B142).
 */
function CoachList({
  t,
  coaches,
  favourites,
  sport,
  listed,
  more,
  filters,
}: {
  t: T;
  coaches: PublicCoach[];
  favourites: CoachFavourites;
  sport: Sport | "";
  listed: boolean;
  /** More coaches than shown match: the next page, added under these (B142). */
  more: { busy: boolean; onMore: () => void } | null;
  filters: CoachFilterChoices;
}) {
  const via = listed ? `${sourceQuery("marketplace")}` : "";
  const lessonHref = (c: PublicCoach) => {
    if (!c.venueAssigns) return `/venue/${c.venueId}/coach/${c.id}${via ? `?${via}` : ""}`;
    const s = sport && c.sports.includes(sport) ? sport : c.sports[0];
    return `/venue/${c.venueId}/lesson?sport=${encodeURIComponent(s)}${via ? `&${via}` : ""}`;
  };
  return (
    <section id="coaching" aria-labelledby="coaching-title" className="scroll-mt-20 space-y-3">
      <div>
        <h2 id="coaching-title" className={PLAYER_SECTION_TITLE}>
          🎓 {t("coach.title")}
        </h2>
        <p className="mt-1 text-sm text-slate-600">{t("coach.intro")}</p>
      </div>
      <CoachFilters t={t} filters={filters} />
      {coaches.length === 0 && (
        // Only a choice of what a coach teaches leaves none: said so, with the way back to every coach.
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600" data-testid="coach-none">
          {t("coach.f.none")}{" "}
          <button type="button" onClick={() => clearCoachChoices(filters)} className="min-h-11 font-semibold text-brand-700 underline underline-offset-2">
            {t("coach.f.clear")}
          </button>
        </div>
      )}
      <ul className="grid gap-3 sm:grid-cols-2" data-testid="coach-cards">
        {coaches.map((c) => (
          <li key={c.id} className={`${PLAYER_RECORD} flex flex-col`} data-testid="coach-card">
            <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{c.name}</h3><CoachSaveButton coach={c} favourites={favourites} /></div>
            <p className="text-sm text-slate-700">
              {c.sports.map((s, i) => (
                <span key={s}>
                  {i > 0 && ", "}
                  <ActivityGlyph sport={s} /> {sportLabel(t, s)}
                </span>
              ))}
            </p>
            <p className="text-sm text-slate-600">
              📍 {c.venueName}
              {c.venueArea && ` (${c.venueArea})`}
              {c.distanceKm !== undefined && ` · ${t("near.away", { km: c.distanceKm })}`}
            </p>
            <LocationAttribution source={c.locationCredit} />
            {/* The coach's own fee, and the court or space apart from it: a lesson's total is both (B141). */}
            <p className="mt-1 text-sm font-semibold text-brand-700" data-testid="coach-rate">
              {t("coach.cardFee", { amount: money(c.rate) })}
            </p>
            {/* The court or space at the venue's lowest configured rate for the activity, a starting price (B148). */}
            <p className="text-xs text-slate-600" data-testid="coach-court">
              {c.court ? t("coach.cardCourtFrom", { price: startingPriceText(t, c.court) }) : t("coach.cardCourt")}
            </p>
            {c.bio && <p className="mt-1 line-clamp-3 text-sm text-slate-600">{c.bio}</p>}
            {/* What the venue says they prefer to teach, where it said anything (B142): shown, never a condition. */}
            <CoachTeachingFacts t={t} teaching={c.teaching} className="mt-1" />
            <div className="mt-auto pt-3">
              <ButtonLink href={lessonHref(c)} variant="primary" size="lg">
                {c.venueAssigns ? t("co6.bookSport", { sport: sportLabel(t, sport && c.sports.includes(sport) ? sport : c.sports[0]) }) : t("coach.book")}
{" "}
                <span className="sr-only">· {c.name}</span>
              </ButtonLink>
            </div>
          </li>
        ))}
      </ul>
      {more && (
        <button
          type="button"
          onClick={more.onMore}
          disabled={more.busy}
          className="min-h-11 rounded-lg border border-brand-600 px-5 text-sm font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-50"
          data-testid="coach-more"
        >
          {more.busy ? t("classes.loading") : t("coach.more")}
        </button>
      )}
    </section>
  );
}

/** How many coaches each language, level, age group and kind of lesson has, with the other choices applied (`GET /api/coaches`). */
interface CoachFacets {
  languages: { language: TeachingLanguage; count: number }[];
  levels: { level: Level; count: number }[];
  ageGroups: { ages: TeachingAgeGroup; count: number }[];
  formats: { format: LessonFormat; count: number }[];
}

interface CoachFilterChoices {
  facets: CoachFacets;
  language: TeachingLanguage | "";
  level: Level | "";
  ages: TeachingAgeGroup | "";
  format: LessonFormat | "";
  setLanguage: (v: TeachingLanguage | "") => void;
  setLevel: (v: Level | "") => void;
  setAges: (v: TeachingAgeGroup | "") => void;
  setFormat: (v: LessonFormat | "") => void;
}

/** Let go of every choice of what a coach teaches, the page's other choices kept. */
function clearCoachChoices(filters: CoachFilterChoices) {
  filters.setLanguage("");
  filters.setLevel("");
  filters.setAges("");
  filters.setFormat("");
}

/**
 * The coaches by what their venue says they teach (B142; docs/features/programmes.md#finding-coaching): the language,
 * the level, the age group and the kind of lesson, each offered only where some coach has it (a choice made stays, to
 * be let go of), each with how many, and one tap to let go of them all. Unknown stays unknown: the page says that not
 * every coach has said, and that those who have not are not shown by them.
 */
function CoachFilters({ t, filters }: { t: T; filters: CoachFilterChoices }) {
  const { facets } = filters;
  const keep = <V extends string, R extends { count: number }>(rows: R[], chosen: V | "", of: (r: R) => V, make: (v: V) => R): R[] =>
    chosen && !rows.some((r) => of(r) === chosen) ? [...rows, make(chosen)] : rows;
  const languages = keep(facets.languages, filters.language, (r) => r.language, (language) => ({ language, count: 0 }));
  const levels = keep(facets.levels, filters.level, (r) => r.level, (level) => ({ level, count: 0 }));
  const ageGroups = keep(facets.ageGroups, filters.ages, (r) => r.ages, (ages) => ({ ages, count: 0 }));
  const formats = keep(facets.formats, filters.format, (r) => r.format, (format) => ({ format, count: 0 }));
  if (languages.length === 0 && levels.length === 0 && ageGroups.length === 0 && formats.length === 0) return null;
  const chosen = filters.language !== "" || filters.level !== "" || filters.ages !== "" || filters.format !== "";
  const chip = (on: boolean) =>
    `shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition ${
      on ? "bg-brand-600 text-white shadow" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-brand-400"
    }`;
  const row = <V extends string>(name: string, label: string, chosen: V | "", set: (v: V | "") => void, values: { value: V; text: string; count: number }[]) =>
    values.length > 0 && (
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label} data-testid={`coach-filter-${name}`}>
        <span className="text-sm font-medium text-slate-700">{label}</span>
        <button type="button" onClick={() => set("")} aria-pressed={chosen === ""} className={chip(chosen === "")}>
          {t("coach.f.any")}
        </button>
        {values.map((v) => (
          <button key={v.value} type="button" onClick={() => set(v.value)} aria-pressed={chosen === v.value} className={chip(chosen === v.value)}>
            {v.text} <span className="opacity-70">{v.count}</span>
          </button>
        ))}
      </div>
    );
  return (
    <div className={`${PLAYER_RECORD} space-y-2`} data-testid="coach-filters">
      {row("language", t("coach.f.languages"), filters.language, filters.setLanguage, languages.map((r) => ({ value: r.language, text: teachingLanguageName(r.language, t.locale), count: r.count })))}
      {row("level", t("coach.f.levels"), filters.level, filters.setLevel, levels.map((r) => ({ value: r.level, text: t(`games.level.${r.level}`), count: r.count })))}
      {row("ages", t("coach.f.ages"), filters.ages, filters.setAges, ageGroups.map((r) => ({ value: r.ages, text: t(`coach.f.age.${r.ages}`), count: r.count })))}
      {row("format", t("coach.f.formats"), filters.format, filters.setFormat, formats.map((r) => ({ value: r.format, text: t(`coach.f.format.${r.format}`), count: r.count })))}
      <p className="text-xs text-slate-500">
        {t("coach.f.unknown")}
        {chosen && (
          <>
            {" "}
            <button type="button" onClick={() => clearCoachChoices(filters)} className="min-h-11 font-semibold text-brand-700 underline underline-offset-2" data-testid="coach-filters-clear">
              {t("coach.f.reset")}
            </button>
          </>
        )}
      </p>
    </div>
  );
}

function EnrolModal({
  t,
  session,
  onClose,
  onDone,
}: {
  t: T;
  session: ClassSession;
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  // Still to pay, where the venue takes payment online: the codes, the amount, and the first one's signed link (lib/booking-access.ts).
  const [toPay, setToPay] = useState<{ codes: string[]; amount: number; link: string } | null>(null);
  // Held until paid, at a venue that asks for payment online to hold (lib/holds.ts): until when, in the venue's time.
  const [held, setHeld] = useState<{ until: string; timeZone?: string } | null>(null);
  const [queued, setQueued] = useState<number | null>(null);
  // The private link that takes this entry off the list again (lib/store.ts leaveWaitlistByToken).
  const [leaveToken, setLeaveToken] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [confirmWho, setConfirmWho] = useState(false);
  // Who takes the places: the adult, and people they manage, each a place of their own (lib/participant-bookings.ts).
  const people = useManagedPeople(signedIn);
  const { forIds, meToo, choose: chooseWho } = useStartingWho(people);
  // An account managing people ticks who takes part; with nobody ticked there is no price, and "tick at least
  // one" waits for an attempt to enrol.
  const nobody = people.length > 0 && forIds.length === 0 && !meToo;
  const [triedNobody, setTriedNobody] = useState(false);
  // A class with an age range (lib/class-entry.ts): each person's declared date of birth ("self" or a person's id), or the adult's
  // word that they are within the ages; at the counter, staff's reason for enrolling outside them, offered once a refusal says so.
  const ranged = hasAgeRange(session);
  const [birthDates, setBirthDates] = useState<Record<string, string>>({});
  const [inRange, setInRange] = useState(false);
  const [mayOverride, setMayOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  // A manager at the counter, during a next term's window: a reason to enrol somebody from outside its last term.
  const [mayPass, setMayPass] = useState(false);
  const [passReason, setPassReason] = useState("");
  // The venue's waiver, where it has one (lib/waivers.ts).
  const [agreeWaiver, setAgreeWaiver] = useState(false);
  const [remembered, setRemembered] = useState<string | null>(null);
  // Whether the account gives a name and a phone, to enrol as (components/BookingAs.tsx); null while asked.
  const [known, setKnown] = useState<boolean | null>(null);
  const [picked, setPicked] = useState<Picked>({});
  const [offered, setOffered] = useState<OfferedAddon[]>([]);
  const [extrasNote, setExtrasNote] = useState<string | null>(null);
  const [chat, setChat] = useState<string | null>(null);
  // The booking's own signed link on My Booking (lib/booking-access.ts), and the venue's time zone, once enrolled.
  const [mine, setMine] = useState<{ code: string; link: string | null; timeZone?: string } | null>(null);
  const isFull = session.enrolled >= session.capacity;
  // A weekly class can be joined for every session left at once (lib/store.ts `enrolInTerm`).
  const [term, setTerm] = useState<{ sessions: number; total: number; offPercent: number } | null>(null);
  const [wholeTerm, setWholeTerm] = useState(false);
  const [termNote, setTermNote] = useState<string | null>(null);
  const [promoCode, setPromoCode] = useState("");
  const [promoQuote, setPromoQuote] = useState<{ key: string; discount: number; expectedClassCents: number } | null>(null);
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoError, setPromoError] = useState<string | null>(null);
  // Each person takes a place of their own at the class's price (lib/store.ts enrolPeopleOnce), the extras once.
  const places = forIds.length > 0 ? forIds.length + (meToo ? 1 : 0) : 1;
  // Places a membership includes cost nothing (lib/class-allowances.ts); a whole term is at the term's price.
  const [free, setFree] = useState(0);
  const paying = wholeTerm && term ? places : Math.max(0, places - free);
  const each = wholeTerm && term ? term.total : session.price;
  const promoAllowed = !isFull && !wholeTerm && !nobody && places === 1 && free === 0 && session.price > 0;
  const promoKey = JSON.stringify([session.id, session.price, phone.trim(), signedIn, forIds, meToo, promoCode.trim()]);
  const checkedPromo = promoAllowed && promoQuote?.key === promoKey ? promoQuote : null;
  const wantsPromo = promoAllowed && promoCode.trim() !== "";
  const total = Math.round((each * paying - (checkedPromo?.discount ?? 0) + (wholeTerm && term ? 0 : pickedTotal(offered, picked))) * 100) / 100;
  async function checkPromo() {
    setPromoBusy(true);
    setPromoError(null);
    setPromoQuote(null);
    try {
      const res = await fetch("/api/classes/promo", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classId: session.id, phone, promoCode: promoCode.trim(), ...whoBody(forIds, meToo) }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("q8a.promo.fix"));
      if (!Number.isFinite(data.discount) || !Number.isInteger(data.expectedClassCents)) throw new Error(t("q8a.promo.fix"));
      setPromoQuote({ key: promoKey, discount: data.discount, expectedClassCents: data.expectedClassCents });
    } catch (err) {
      setPromoError(err instanceof Error ? err.message : t("q8a.promo.fix"));
    } finally {
      setPromoBusy(false);
    }
  }

  useEffect(() => {
    if (!session.seriesCode || isFull) return;
    fetch(`/api/classes/term?classId=${session.id}`, { cache: "no-store" })
      .then((r) => readJson(r))
      .then((d) => setTerm(d.term ?? null))
      .catch(() => {});
  }, [session.id, session.seriesCode, isFull]);

  useEffect(() => {
    signedInUser()
      .then((user) => {
        if (!user) {
          setKnown(false);
          const guest = rememberedGuest();
          if (guest) {
            setName((v) => v || guest.name);
            setPhone((v) => v || guest.phone);
            setEmail((v) => v || guest.email);
            setRemembered(guest.name);
          }
          return;
        }
        setSignedIn(true);
        setName((v) => v || user.name);
        setPhone((v) => v || user.phone);
        setEmail((v) => v || user.email);
        setKnown(accountGives(user));
      })
      .catch(() => setKnown(false));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (nobody) {
      setTriedNobody(true);
      return;
    }
    if (wantsPromo && !checkedPromo) {
      setError(t("q8a.promo.fix"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(isFull ? "/api/waitlist" : "/api/classes/enrol", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classId: session.id,
          name,
          phone,
          email,
          confirmWho,
          ...whoBody(forIds, meToo),
          ...(agreeWaiver ? { agreeWaiver: true } : {}),
          ...(ranged ? { birthDates, ...(inRange ? { ageInRange: true } : {}) } : {}),
          ...(ranged && mayOverride && overrideReason.trim() ? { ageOverrideReason: overrideReason.trim() } : {}),
          ...(mayPass && passReason.trim() ? { priorityOverrideReason: passReason.trim() } : {}),
          ...(isFull ? {} : wholeTerm ? { term: true } : { addons: pickedList(picked) }),
          ...(wantsPromo && checkedPromo ? { promoCode: promoCode.trim(), expectedClassCents: checkedPromo.expectedClassCents } : {}),
        }),
      });
      const data = await readJson(res);
      if (!res.ok && accountDetour(data)) return;
      if (!res.ok && typeof data?.code === "string" && (data.code.startsWith("GUARD_") || data.code.startsWith("PBK_"))) throw new Error(explainGuard(t, data));
      // Staff at the counter may enrol outside the ages, with a reason (the server says so only to them).
      if (!res.ok && data?.ageOverridable === true) setMayOverride(true);
      if (!res.ok && data?.priorityOverridable === true) setMayPass(true);
      if (!res.ok && wantsPromo) setPromoQuote(null);
      if (!res.ok)
        throw new Error(
          translateError(t, data) || (isFull ? t("classes.joinFailed") : t("classes.enrolFailed"))
        );
      if (!signedIn) rememberGuest({ name, phone, email });
      const first = (data.bookings ?? [data.booking])[0] as { code?: string } | undefined;
      // A guest's place, listed on My Booking on this device by its own link (lib/device-bookings.ts).
      if (!signedIn && !isFull && typeof first?.code === "string" && typeof data.link === "string")
        rememberBooking({ code: first.code, date: session.date, link: `/my-booking?code=${encodeURIComponent(first.code)}&t=${encodeURIComponent(data.link)}`, venue: session.venueName });
      if (!isFull && typeof first?.code === "string")
        setMine({
          code: first.code,
          link: typeof data.link === "string" ? data.link : null,
          ...(typeof data.timeZone === "string" ? { timeZone: data.timeZone } : {}),
        });
      if (!isFull && typeof data.holdUntil === "string")
        setHeld({ until: data.holdUntil, ...(typeof data.timeZone === "string" ? { timeZone: data.timeZone } : {}) });
      if (!isFull && data.payOnline && typeof data.link === "string") {
        const unpaid = ((data.bookings ?? [data.booking]) as { code: string; totalPrice: number; paymentStatus: string; sharesPaid?: number }[]).filter(
          (b) => b.paymentStatus === "unpaid" && b.totalPrice > 0
        );
        const amount = Math.round(unpaid.reduce((sum, b) => sum + b.totalPrice - (b.sharesPaid ?? 0), 0) * 100) / 100;
        if (unpaid.length > 0 && amount > 0) setToPay({ codes: unpaid.map((b) => b.code), amount, link: data.link });
      }
      if (isFull) {
        setQueued(data.position);
        setLeaveToken(typeof data.leaveToken === "string" ? data.leaveToken : null);
      } else if (wholeTerm) {
        setCode(data.seriesCode);
        setTermNote(
          [
            t("classes.termEnrolled", { n: data.bookings.length, code: data.seriesCode }),
            ...(data.skipped?.length ? [t("classes.termSkipped", { dates: (data.skipped as { date: string }[]).map((x) => x.date).join(", ") })] : []),
          ].join(" ")
        );
      } else {
        setCode(data.booking.code);
        setChat(data.chatNumber ?? null);
        if (data.addonError) setExtrasNote(t("done.addonRejected", { reason: translateError(t, data.addonError) }));
        else if (data.addons?.length)
          setExtrasNote(
            `${t("done.extras")}: ${(data.addons as { name: string; quantity: number }[]).map((a) => `${a.quantity} × ${a.name}`).join(", ")} · ${t("done.total")} ${money(data.booking.totalPrice)}`
          );
      }
      // What the dialog now says, to a screen reader too (docs/development/design-system.md#announcing).
      announce(
        isFull
          ? `${t("classes.queuedTitle")} ${t("classes.queuedBody", { position: data.position, name: session.name })}`
          : `${typeof data.holdUntil === "string" ? t("hold.title") : t("classes.enrolledTitle")} ${t("classes.enrolledWith", { name: session.name, instructor: session.instructor })}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.failed"));
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";

  return (
    <Dialog labelledBy="class-dialog-title" describedBy={code ? "class-dialog-code" : undefined} onClose={queued !== null || code ? onDone : onClose}>
        {queued !== null ? (
          <div className="text-center">
            <div className="text-4xl" aria-hidden="true">⏳</div>
            <h2 id="class-dialog-title" className="mt-2 text-xl font-bold">{t("classes.queuedTitle")}</h2>
            <p className="mt-1 text-sm text-slate-600">
              {t("classes.queuedBody", { position: queued, name: session.name })}
            </p>
            <p className="mt-3 text-xs text-slate-500">
              {t("classes.queuedNote")}
            </p>
            {leaveToken && <WaitlistLeaveLink t={t} token={leaveToken} />}
            <button
              onClick={onDone}
              className="mt-5 w-full rounded-lg bg-brand-600 py-2.5 font-semibold text-white hover:bg-brand-700"
            >
              {t("done.close")}
            </button>
          </div>
        ) : code ? (
          <div className="text-center">
            <div className="text-4xl" aria-hidden="true">{held ? "⏳" : "✅"}</div>
            <h2 id="class-dialog-title" className="mt-2 text-xl font-bold">{held ? t("hold.title") : t("classes.enrolledTitle")}</h2>
            <p className="mt-1 text-sm text-slate-600">
              {t("classes.enrolledWith", {
                name: session.name,
                instructor: session.instructor,
              })}
            </p>
            {held && (
              <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900" data-testid="hold-notice">
                {t("hold.body", { time: localTimeOf(held.until, held.timeZone, t.locale) })}
              </p>
            )}
            {/* When and where, so the confirmation is enough to turn up by. */}
            <p className="mt-1 text-sm font-medium text-slate-800" data-testid="class-when">
              {t("cfx.classWhen", {
                date: dateLabel(t, session.date),
                from: formatMinute(session.startMin, t.locale),
                to: formatMinute(session.endMin, t.locale),
                venue: session.venueName,
              })}
            </p>
            <div id="class-dialog-code" className="mt-4 rounded-xl bg-brand-50 py-3 text-2xl font-bold tracking-widest text-brand-700">
              {code}
            </div>
            {extrasNote && <p className="mt-2 text-xs text-slate-600">{extrasNote}</p>}
            {termNote && <p className="mt-2 text-xs text-slate-600">{termNote}</p>}
            <ChatLink t={t} number={chat} code={code} />
            {/* Pay now online, as a court booking's confirmation offers it (the counter still takes it otherwise). */}
            {toPay && <PayOnline codes={toPay.codes} link={toPay.link} amount={toPay.amount} held={held !== null} />}
            {!held && (
              <p className="mt-2 text-xs text-slate-500">
                {t("classes.enrolledNote")}
              </p>
            )}
            <ClassCalendar t={t} session={session} code={code} timeZone={mine?.timeZone} total={total} />
            {/* For a friend to come too: the class and where to find it, never who the place is for. */}
            <p className="mt-3">
              <WhatsAppShare
                testId="class-share"
                label={t("share.whatsapp")}
                text={t("classes.shareText", {
                  name: session.name,
                  date: dateLabel(t, session.date),
                  from: formatMinute(session.startMin, t.locale),
                  to: formatMinute(session.endMin, t.locale),
                  venue: session.venueName,
                  link: `${window.location.origin}/classes?sport=${encodeURIComponent(session.sport)}&date=${session.date}`,
                })}
              />
            </p>
            <Link
              href={mine?.link ? `/my-booking?code=${encodeURIComponent(mine.code)}&t=${encodeURIComponent(mine.link)}` : "/my-booking"}
              className="mt-3 block text-sm font-medium text-brand-700 underline"
            >
              {t("cfx.viewBooking")}
            </Link>
            <button
              onClick={onDone}
              className="mt-5 w-full rounded-lg bg-brand-600 py-2.5 font-semibold text-white hover:bg-brand-700"
            >
              {t("done.close")}
            </button>
          </div>
        ) : (
          <>
            <h2 id="class-dialog-title" className="text-lg font-bold">{session.name}</h2>
            <p className="mt-1 text-sm text-slate-600">
              {t("classes.summary", {
                from: formatHour(session.startHour, t.locale),
                to: formatHour(session.endHour, t.locale),
                instructor: session.instructor,
                price: session.price,
              })}
            </p>
            <ClassFacts t={t} session={session} full today={todayISO()} />
            {isFull && (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                {t("classes.fullNote")}
              </p>
            )}
            <form onSubmit={submit} className="mt-4 space-y-3">
              {remembered && (
                <button
                  type="button"
                  onClick={() => {
                    forgetGuest();
                    setRemembered(null);
                    setName("");
                    setPhone("");
                    setEmail("");
                  }}
                  className="text-xs text-slate-500 underline"
                >
                  {t("guest.notYou", { name: remembered })}
                </button>
              )}
              <BookingAs t={t} known={known} name={name} phone={phone} email={email} className="space-y-3">
                <label className="block text-sm font-medium text-slate-700">
                  {t("form.name")}
                  <input required minLength={2} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} data-autofocus />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  {t("form.phone")}
                  <input required type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t("auth.phonePlaceholder")} className={inputClass} />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  {t("form.emailOptional")}
                  <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
                </label>
              </BookingAs>
              <WhoTakesPart
                t={t}
                people={people}
                ids={forIds}
                meToo={meToo}
                onChange={chooseWho}
                tried={triedNobody}
              />
              {!isFull && <ClassIncluded t={t} classId={session.id} phone={phone} signedIn={signedIn} ids={forIds} meToo={meToo} onFree={setFree} />}
              {paying > 1 && (
                <p className="text-sm font-medium text-slate-700" data-testid="class-places-total">
                  {t("classes.placesTotal", { n: paying, each: each.toFixed(2), total: (each * paying).toFixed(2) })}
                </p>
              )}
              {/* Shown unless everybody this enrolment is for has agreed already (ADR 0085). */}
              <WaiverTick
                venueId={session.venueId}
                venueName={session.venueName}
                checked={agreeWaiver}
                onChange={setAgreeWaiver}
                self={meToo || forIds.length === 0}
                people={forIds}
              />
              {/* The class's ages, as each person declares them: a date of birth for each person managed, the adult's or their word. */}
              {ranged && (
                <div className="space-y-2 rounded-lg bg-sky-50 p-3 text-sm text-sky-950" data-testid="class-ages-asked">
                  <p className="text-xs">{t("cdt.ages.forClass", { ages: agesWords(t, session) ?? "", date: dateLabel(t, session.date) })}</p>
                  {forIds.map((id) => (
                    <label key={id} className="block text-sm font-medium">
                      {t("fin5.tour.birthDateOf", { name: people.find((p) => p.id === id)?.displayName ?? "" })}
                      <input
                        type="date"
                        required
                        max={session.date}
                        value={birthDates[String(id)] ?? ""}
                        onChange={(e) => setBirthDates({ ...birthDates, [String(id)]: e.target.value })}
                        className={inputClass}
                      />
                      <DateWords value={birthDates[String(id)] ?? ""} weekday={false} />
                    </label>
                  ))}
                  {(meToo || forIds.length === 0) && (
                    <>
                      <label className="block text-sm font-medium">
                        {t("cdt.ages.selfBirth")}
                        <input
                          type="date"
                          max={session.date}
                          value={birthDates.self ?? ""}
                          onChange={(e) => setBirthDates({ ...birthDates, self: e.target.value })}
                          className={inputClass}
                          data-testid="self-birth-date"
                        />
                        <DateWords value={birthDates.self ?? ""} weekday={false} />
                      </label>
                      {!birthDates.self && (
                        <label className="flex items-start gap-2">
                          <input type="checkbox" required checked={inRange} onChange={(e) => setInRange(e.target.checked)} className="mt-0.5" />
                          {t("cdt.ages.selfConfirm", { date: dateLabel(t, session.date) })}
                        </label>
                      )}
                    </>
                  )}
                  {mayOverride && (
                    <label className="block text-sm font-medium" data-testid="age-override">
                      {t("cdt.ages.override")}
                      <input
                        minLength={3}
                        maxLength={300}
                        value={overrideReason}
                        placeholder={t("cdt.ages.overridePh")}
                        onChange={(e) => setOverrideReason(e.target.value)}
                        className={inputClass}
                      />
                    </label>
                  )}
                </div>
              )}
              {mayPass && (
                <label className="block rounded-lg bg-violet-50 p-3 text-sm font-medium text-violet-900" data-testid="priority-override">
                  {t("cdt.priority.override")}
                  <input
                    minLength={3}
                    maxLength={300}
                    value={passReason}
                    placeholder={t("cdt.ages.overridePh")}
                    onChange={(e) => setPassReason(e.target.value)}
                    className={inputClass}
                  />
                </label>
              )}
              {/* A guest says it for themselves; an account has said it already. */}
              {session.who !== "anyone" && !signedIn && (
                <label className="flex items-start gap-2 rounded-lg bg-fuchsia-50 p-3 text-sm text-fuchsia-900">
                  <input type="checkbox" required checked={confirmWho} onChange={(e) => setConfirmWho(e.target.checked)} className="mt-0.5" />
                  {t(`who.confirm.${session.who}`)}
                </label>
              )}
              {term && (
                <label className="flex items-start gap-2 rounded-lg bg-violet-50 p-3 text-sm text-violet-900">
                  <input type="checkbox" checked={wholeTerm} onChange={(e) => setWholeTerm(e.target.checked)} className="mt-0.5" />
                  <span>
                    {t("classes.termOption", { n: term.sessions, total: term.total.toFixed(2) })}
                    {term.offPercent > 0 && <span className="block text-xs">{t("classes.termOff", { pct: term.offPercent })}</span>}
                    {free > 0 && <span className="block text-xs">{t("mci.termNote")}</span>}
                  </span>
                </label>
              )}
              {!isFull && !wholeTerm && (
                <AddonPicker t={t} query={`classId=${session.id}`} picked={picked} onChange={setPicked} onList={setOffered} />
              )}
              {promoAllowed && (
                <div className="space-y-1">
                  <label className="block text-sm font-medium">
                    {t("form.promoLabel")}
                    <input value={promoCode} maxLength={80} onChange={(e) => { setPromoCode(e.target.value); setPromoQuote(null); setPromoError(null); }} className={inputClass} />
                  </label>
                  {promoCode.trim() && (
                    <button type="button" disabled={promoBusy || busy} onClick={() => void checkPromo()} className="min-h-11 rounded-lg border border-brand-300 px-3 text-sm font-semibold text-brand-800 disabled:opacity-50">
                      {promoBusy ? t("q8a.promo.checking") : t("classes.checkPromo")}
                    </button>
                  )}
                  {checkedPromo && <p role="status" className="text-sm text-slate-700">{t("q8a.promo.applied", { code: promoCode.trim(), amount: money(checkedPromo.discount) })}</p>}
                  {promoError && <p role="alert" className="text-sm text-red-600">{promoError}</p>}
                </div>
              )}
              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 rounded-lg border border-slate-300 py-2 text-sm font-medium text-slate-600 hover:border-slate-400"
                >
                  {t("queue.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={busy || promoBusy || (wantsPromo && !checkedPromo)}
                  className="flex-1 rounded-lg bg-accent py-2 text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50"
                >
                  {busy
                    ? isFull
                      ? t("classes.joining")
                      : t("classes.enrolling")
                    : isFull
                      ? t("classes.joinWaitlist")
                      : nobody
                        ? t("classes.enrol")
                        : t("classes.enrolPrice", { price: total })}
                </button>
              </div>
            </form>
          </>
        )}
    </Dialog>
  );
}

/** The class into the customer's calendar, as a court booking's confirmation offers it (lib/booking-links.ts). */
function ClassCalendar({ t, session, code, timeZone, total }: { t: T; session: ClassSession; code: string; timeZone?: string; total: number }) {
  const info: BookingShareInfo = {
    siteName: t.site,
    code,
    date: session.date,
    startHour: session.startMin / 60,
    endHour: session.endMin / 60,
    courtName: session.name,
    venueName: session.venueName,
    ...(timeZone ? { timeZone } : {}),
    totalPrice: total,
  };
  const button = "rounded-lg border border-slate-300 py-2 text-center text-xs font-medium text-slate-700 hover:border-brand-500 hover:text-brand-700";
  return (
    <div className="mt-4 grid grid-cols-2 gap-2">
      <button type="button" onClick={() => downloadIcs(info)} className={button}>
        📅 {t("cfx.addToCalendar")}
      </button>
      <a href={googleCalendarUrl(info)} target="_blank" rel="noopener noreferrer" className={button}>
        {t("q8b.googleCal")}
      </a>
    </div>
  );
}
