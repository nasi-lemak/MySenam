"use client";
import { LocationAttribution } from "@/components/LocationAttribution";

import { PLAYER_PAGE, PLAYER_RECORD, PLAYER_PANEL, PLAYER_CLICKABLE, playerChip } from "@/components/ui/player-surface";
import { PlayerHeading } from "@/components/ui/PlayerHeading";
import { readJson } from "@/lib/read-response";
import { activity, activityFilters, activityKeys, findActivities } from "@/lib/activity-registry";
import { FavouriteButton } from "@/components/home/FavouriteButton";
import { ActivityGlyph } from "@/components/Glyph";
import { ACTIVITY_CATEGORIES } from "@/lib/activity-catalogue";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatHour, todayISO, addDays } from "@/lib/time";
import { CLOSE_HOUR, MAX_ADVANCE_DAYS, MAX_VENUE_AHEAD_DAYS, OPEN_HOUR, Sport } from "@/lib/types";
import { usualMinutes } from "@/lib/booking-rules";
import { formatMinute } from "@/lib/interval";
import { lengthLabel } from "@/lib/length-label";
import type { SearchResult, SearchSort, WalkInResult } from "@/lib/store";
import { useT } from "@/components/Language";
import { translateError } from "@/lib/i18n";
import { sportLabel } from "@/lib/i18n";
import type { T } from "@/lib/i18n";
import { NearPicker, type NearChoice } from "@/components/NearPicker";
import { DAY_PARTS, dayPartOf, type DayPart } from "@/lib/day-parts";
import { Highlights } from "@/components/VenueFacilities";
import { chipPhrase, FILTER_ICONS, highlights, type AmenityFilter, type CourtFilter } from "@/lib/facilities";
import { photoAt, type Photo } from "@/lib/photos-shared";
import { lowestFree, slotPriceText } from "@/lib/activity-prices";
import { money, shortDate } from "@/lib/region";
import { NeedsLabel, TakingPicker, takingParam, useTaking, type Person } from "@/components/WhoTakesPart";
import { EmptyState } from "@/components/EmptyState";
import { DateStrip } from "@/components/DateStrip";
import { CreateGroupPlan } from "@/components/CreateGroupPlan";
import { ShareSearch } from "@/components/ShareSearch";
import { DURATIONS, MOST_PEOPLE, groupSearchPath, searchQuery, widerKm, type Way } from "./search-address";
import { sourceQuery } from "@/lib/booking-source";
import { DateWords } from "@/components/DateWords";
import "@/lib/phrases/venue";
import { PlayerJourneyLinks, useMarketplaceJourney } from "@/components/PlayerJourneyLinks";
import { SavedDiscovery } from "@/components/SavedDiscovery";
import { journeyHref } from "@/lib/player-journey";
import { recoveryChoices } from "@/lib/discovery-guidance";
import type { AlternativeSlot } from "@/lib/alternative-slots";
import { AlternativeCourtSlots } from "@/components/AlternativeCourtSlots";

// Every hour a booking could start at, across all venues. Each venue's own
// trading hours narrow this further when the search runs.
const chipClass = playerChip;

const HOURS = Array.from({ length: CLOSE_HOUR - OPEN_HOUR }, (_, i) => OPEN_HOUR + i);

function dateLabel(t: T, date: string): string {
  return shortDate(date, t.locale, true);
}

/** Where a search starts: from the address, so the home page can hand one over. */
export interface SearchStart {
  sport?: Sport;
  date?: string;
  fromHour?: number;
  toHour?: number;
  near?: NearChoice | null;
  /** How long, in minutes: one of the lengths offered. */
  minutes?: number;
  area?: string;
  /** Facility filters; any the activity has no use for are let go. */
  has?: string[];
  sort?: SearchSort;
  /** How many people, where the activity counts them. */
  people?: number;
  /** Walk in or book a time, where chosen. */
  way?: Way;
  /** Booking to host a game (`host=1`, from *Book a court to host* on /games): carried to the venue, whose confirmation leads on to hosting (B127). */
  host?: boolean;
  /**
   * The address carried a search with its activity (from Home, a shared search, Back or a refresh): the page opens on what
   * it found, the choices folded to one line with *Change* (B309), rather than the whole form above the results.
   */
  handed?: boolean;
}

/** The facilities anybody may ask for, whatever the activity; the court ones come from the activity. */
const AMENITY_CHIPS = ["showers", "parking", "surau", "transit", "equipment_rental"] as const satisfies readonly AmenityFilter[];
type SearchChip = CourtFilter | (typeof AMENITY_CHIPS)[number];
const isCourtChip = (f: SearchChip): f is CourtFilter => !(AMENITY_CHIPS as readonly string[]).includes(f);

/** The filters an activity can be searched with: its own court ones, and the amenities anybody may ask for. */
const chipsFor = (s: Sport): SearchChip[] => [...activityFilters(s), ...AMENITY_CHIPS];

export default function SearchClient({
  start = {},
  sports = activityKeys(),
  classes = [],
  signedOut = false,
}: {
  start?: SearchStart;
  /** The page knows nobody is signed in (no session cookie): nothing of an account is asked for. */
  signedOut?: boolean;
  /** The sports somebody here offers, so nobody searches for one nobody has. */
  sports?: Sport[];
  /** Activities offered only as classes: found on the Classes page, not here. */
  classes?: Sport[];
}) {
  const t = useT();
  const marketplaceJourney = useMarketplaceJourney();
  const today = todayISO();
  const dates = Array.from({ length: MAX_ADVANCE_DAYS + 1 }, (_, i) => addDays(today, i));

  // A sport asked for in the address stays on offer, to say honestly that nothing was found.
  const known = sports.length > 0 ? sports : activityKeys();
  const offered = start.sport && !known.includes(start.sport) ? [...known, start.sport] : known;
  // No activity is picked for anybody (decision D-2, as on the front page): the address's, a signed-in customer's usual
  // one (the page passes it as the start), or the only one there is; otherwise the search asks for one ("").
  const startSport: Sport = start.sport ?? (offered.length === 1 ? offered[0] : "");
  const [sport, setSportOnly] = useState<Sport>(startSport);
  // Two weeks as buttons; further, up to the furthest any venue takes bookings, by picking a day.
  const lastDay = addDays(today, MAX_VENUE_AHEAD_DAYS);
  const [date, setDate] = useState(start.date && start.date >= today && start.date <= lastDay ? start.date : today);
  const [fromHour, setFromHour] = useState(start.fromHour ?? OPEN_HOUR);
  const [toHour, setToHour] = useState(start.toHour ?? CLOSE_HOUR - 1);
  // How long, in minutes.
  const [duration, setDuration] = useState(start.minutes ?? (startSport ? usualMinutes(startSport) : 60));
  // A sport's usual game comes with it: padel's 90 minutes.
  const setSport = (s: Sport) => {
    setSportOnly(s);
    setDuration(usualMinutes(s));
    // Walking in or booking a time is chosen afresh for each activity.
    setWayChoice(null);
    // Floodlit means nothing in a pool: a filter the new activity has no use for goes.
    setHas((was) => was.filter((f) => !isCourtChip(f) || activityFilters(s).includes(f)));
  };
  // Morning, afternoon or evening is one tap; "Custom" opens the hour pickers.
  const [custom, setCustom] = useState(dayPartOf(fromHour, toHour) === null);
  const part = custom ? null : dayPartOf(fromHour, toHour);
  // On a phone the narrower filters fold away until asked for.
  const [moreOpen, setMoreOpen] = useState(false);
  // Arrived with a search: its choices said in one line, the results straight under it, until *Change* opens the form.
  const [folded, setFolded] = useState(Boolean(start.handed && startSport));
  const formRef = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState(start.area ?? "");
  const [near, setNear] = useState<NearChoice | null>(start.near ?? null);
  const [has, setHas] = useState<SearchChip[]>(() => (startSport ? chipsFor(startSport) : [...AMENITY_CHIPS]).filter((f) => start.has?.includes(f)));
  const [covers, setCovers] = useState<Record<string, Photo>>({});
  const [sortChoice, setSort] = useState<SearchSort>(start.sort ?? "soonest");
  // Nearest means nothing without somewhere to be near.
  const sort: SearchSort = sortChoice === "nearest" && !near ? "soonest" : sortChoice;
  const [areas, setAreas] = useState<string[]>([]);
  const [results, setResults] = useState<SearchResult[] | null>(null);
  // Where the activity lets people in with no set time that day, and whether one booking of it counts people (lib/store.ts `searchShape`).
  const [walkIns, setWalkIns] = useState<WalkInResult[]>([]);
  // A count in the address is taken as asked until the search says the activity counts nobody.
  const [counted, setCounted] = useState((start.people ?? 1) > 1);
  // How many people, asked only where the activity counts them.
  const [party, setParty] = useState(start.people ?? 1);
  // Walk in or book a time, where somewhere lets people walk in: chosen, or as the activity usually is (`entrySuited`).
  const [wayChoice, setWayChoice] = useState<Way | null>(start.way ?? null);
  // A whole marketplace is too many courts to search at once; the server says
  // so, and the page asks for an area instead of showing nothing.
  const [needsArea, setNeedsArea] = useState(false);
  // Why nothing was found, where the search can tell: nobody here has the activity at all, or none of it takes so many
  // people in one booking (the most one does).
  const [why, setWhy] = useState<{ cause: "noVenue" } | { cause: "party"; most: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(startSport));
  // The page this search was opened on: once somebody has gone Back or on, a search still answering writes nothing into
  // the address of the page they are on now (DSC-17).
  const opened = useRef<string | null>(null);
  useEffect(() => {
    opened.current = window.location.pathname;
  }, []);
  // Who is taking part, for an account signed in: this tab only (components/WhoTakesPart.tsx).
  const { chosen, setChosen, signedIn, people, read: takingRead } = useTaking({ signedOut });
  const taking = takingParam(chosen);
  // Who is taking part, where chosen, says how many; otherwise the count asked.
  const howMany = taking ? taking.split(",").length : counted ? party : 1;
  // Booking to host a game: kept in the address and carried to the venue's page (B127).
  const host = start.host === true;
  const way: Way = walkIns.length > 0 ? (wayChoice ?? (sport && activity(sport).entrySuited ? "walkIn" : "times")) : "times";

  const searchVersion = useRef(0);
  const searchParams = useCallback(() => {
    const params = new URLSearchParams({ sport, date, from: String(fromHour), to: String(toHour), minutes: String(duration) });
    if (near) { params.set("near", `${near.lat.toFixed(5)},${near.lng.toFixed(5)}`); params.set("km", String(near.km)); }
    else if (area) params.set("area", area);
    if (has.length > 0) params.set("has", has.join(","));
    if (sort !== "soonest") params.set("sort", sort);
    if (taking) params.set("taking", taking);
    if (howMany > 1) params.set("people", String(howMany));
    return params;
  }, [sport, date, fromHour, toHour, duration, area, near, has, sort, taking, howMany]);
  const search = useCallback(async () => {
    const version = ++searchVersion.current;
    setError(null);
    // Nothing to search until an activity is chosen.
    if (!sport) {
      setResults(null);
      setWalkIns([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const params = searchParams();
      const res = await fetch(`/api/search?${params}`, { cache: "no-store" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(translateError(t, data) || t("search.failed"));
      if (version !== searchVersion.current) return;
      setResults(data.results);
      setWalkIns(data.walkIns ?? []);
      setCounted(data.counted === true);
      setCovers(data.covers ?? {});
      setAreas(data.areas);
      setNeedsArea(Boolean(data.needsArea));
      setWhy(data.why === "noVenue" ? { cause: "noVenue" } : data.why === "party" && Number.isInteger(data.most) ? { cause: "party", most: data.most } : null);
    } catch (err) {
      if (version !== searchVersion.current) return;
      setError(err instanceof Error ? err.message : t("search.failed"));
      setResults(null);
      setWhy(null);
    } finally {
      if (version === searchVersion.current) setLoading(false);
    }
  }, [sport, searchParams, t]);

  // Once the tab's choice of who is taking part has been read (components/WhoTakesPart.tsx), so the first search is the right one.
  useEffect(() => {
    // Answers still on their way when this effect is left are ignored (the cleanup moves the version on).
    const versions = searchVersion;
    if (takingRead) search();
    return () => { versions.current++; };
  }, [search, takingRead]);

  // Every choice into the address as it is made, so Back from a venue, a
  // refresh or a link shared opens this same search (page.tsx reads it back).
  useEffect(() => {
    if (opened.current !== null && window.location.pathname !== opened.current) return;
    const query = searchQuery({ sport, date, fromHour, toHour, minutes: duration, area, near, has, sort, people: counted ? party : 1, way: wayChoice, host });
    try {
      if (window.location.search !== `?${query}`) window.history.replaceState(null, "", `${window.location.pathname}?${query}`);
    } catch {
      // An address that cannot be changed: the search works the same.
    }
  }, [sport, date, fromHour, toHour, duration, area, near, has, sort, counted, party, wayChoice, host]);

  const shareChoices = { sport, date, fromHour, toHour, minutes: duration, area, near, has, sort, people: counted ? party : 1, way: wayChoice };
  const publicSearchPath = groupSearchPath(shareChoices);

  // Ways on from an empty search, each one tap: the next day, the whole day, further out, or anywhere.
  const nextDay = addDays(date, 1);
  const wider = near ? widerKm(near.km) : null;
  const wholeDay = fromHour === DAY_PARTS.any[0] && toHour === DAY_PARTS.any[1];
  const recovery = recoveryChoices(why?.cause ?? null, Boolean(near || area));
  const emptyActions = [
    ...(recovery.time && nextDay <= lastDay ? [{ label: t("cfx.nextDay"), onClick: () => setDate(nextDay) }] : []),
    ...(!recovery.time || wholeDay
      ? []
      : [
          {
            label: t("quick.time.any"),
            onClick: () => {
              setCustom(false);
              setFromHour(DAY_PARTS.any[0]);
              setToHour(DAY_PARTS.any[1]);
            },
          },
        ]),
    ...(recovery.location && near && wider !== null ? [{ label: t("cfx.wider", { km: wider }), onClick: () => setNear({ ...near, km: wider }) }] : []),
    ...(recovery.location && !near && area ? [{ label: t("search.anywhere"), onClick: () => setArea("") }] : []),

    ...(!host && recovery.otherActivities ? [
      // The released link to the games list, plain (tests/components/customer-friction.test.tsx); the drafts carried the
      // search's sport, date and place into it.
      { label: t("games.title"), href: "/games" },
      ...(marketplaceJourney ? [{ label: t("home.mode.class"), href: journeyHref("/classes", { sport, date, near, area }) }] : []),
    ] : []),
  ];

  // The venue page says how far it is, from wherever the search was near.
  const nearQuery = near
    ? `&near=${near.lat.toFixed(5)},${near.lng.toFixed(5)}${near.where ? `&where=${encodeURIComponent(near.where)}` : ""}`
    : "";
  const bookHref = (r: SearchResult) => kindHref(r, r.court.id, r.court.heading ?? null);
  // To the venue's grid at that time, with the heading shown: one kind picked to book, or none to look at them all.
  const kindHref = (r: SearchResult, courtId: number | null, heading: string | null, onDate = date) =>
    `/venue/${r.venue.id}?date=${onDate}&sport=${r.court.sport}${courtId === null ? "" : `&court=${courtId}`}&start=${r.startMin}&minutes=${r.endMin - r.startMin}${
      heading ? `&heading=${encodeURIComponent(heading)}` : ""
    }${howMany > 1 ? `&places=${howMany}` : ""}${nearQuery}${host ? "&host=1" : ""}&${sourceQuery("marketplace")}`;

  const selectClass =
    "mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-500 focus:outline-none";

  // The search in one line, as it is folded: the activity, the day, the time, how long and where.
  const summary = [
    sport ? sportLabel(t, sport) : null,
    date === today ? t("search.today") : shortDate(date, t.locale, true),
    way === "walkIn" ? t("walkin.walkIn") : part ? t(`quick.time.${part}`) : `${formatHour(fromHour, t.locale)}–${formatHour(toHour, t.locale)}`,
    way === "walkIn" ? null : lengthLabel(t, duration),
    near ? t("near.within", { km: near.km, where: near.where ?? t("near.you") }) : area || null,
    has.length > 0 ? t("search.filtersOn", { n: has.length }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const unfold = () => {
    setFolded(false);
    // The form opens where the line was; the focus goes into it, so a keyboard or a screen reader is not left behind.
    window.setTimeout(() => formRef.current?.querySelector<HTMLElement>("input, button")?.focus(), 0);
  };

  return (
    <div className={PLAYER_PAGE}>
      <PlayerHeading title={t("search.title")} description={folded ? undefined : t("search.intro")} />

      {/* No activity yet: said first, before the form it asks about, so it is in view on a phone (B309). */}
      {!sport && (
        <p className={`${PLAYER_PANEL} p-4 text-center text-fg-muted`} data-testid="search-choose">
          {t("search.choose")}
        </p>
      )}

      {folded ? (
        <div className={`${PLAYER_RECORD} flex items-center justify-between gap-3`} data-testid="search-summary">
          <p className="min-w-0 text-sm font-medium text-fg">{summary}</p>
          <button type="button" aria-expanded={false} onClick={unfold} className="min-h-11 shrink-0 rounded-lg border border-brand-300 px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50">
            {t("search.change")}
          </button>
        </div>
      ) : (
      <div ref={formRef} className={`${PLAYER_RECORD} space-y-4`}>
        <ActivityChooser t={t} offered={offered} classes={classes} sport={sport} onPick={setSport} />

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
            <DateStrip dates={dates} value={date} onChange={setDate} label={t("quick.when")} today={today} />
          </div>
          <label className="flex shrink-0 items-center gap-1 text-sm text-slate-600">
            {t("search.laterDay")}
            <input
              type="date"
              min={today}
              max={lastDay}
              value={date}
              onChange={(e) => e.target.value && setDate(e.target.value)}
              className={`rounded-lg border px-2 py-1 text-sm ${dates.includes(date) ? "border-slate-200" : "border-brand-600 ring-1 ring-brand-600"}`}
            />
            <DateWords value={date} />
          </label>
        </div>

        {walkIns.length > 0 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("walkin.how")}>
            {(["walkIn", "times"] as const).map((w) => (
              <button key={w} type="button" aria-pressed={way === w} onClick={() => setWayChoice(w)} className={chipClass(way === w)}>
                {t(w === "walkIn" ? "walkin.walkIn" : "walkin.times")}
              </button>
            ))}
          </div>
        )}

        {way === "times" && (
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("quick.time")}>
          {(Object.keys(DAY_PARTS) as DayPart[]).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={part === k}
              onClick={() => {
                setCustom(false);
                setFromHour(DAY_PARTS[k][0]);
                setToHour(DAY_PARTS[k][1]);
              }}
              className={chipClass(part === k)}
            >
              {t(`quick.time.${k}`)}
            </button>
          ))}
          <button type="button" aria-pressed={custom} onClick={() => setCustom(true)} className={chipClass(custom)}>
            {t("search.customTime")}
          </button>
        </div>
        )}

        <div className="flex flex-wrap items-end gap-3">
          {way === "times" && custom && (
            <>
              <label className="flex flex-col text-xs font-medium text-slate-500">
                {t("search.from")}
                <select
                  value={fromHour}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setFromHour(v);
                    if (v > toHour) setToHour(v);
                  }}
                  className={selectClass}
                >
                  {HOURS.slice(0, -1).map((h) => (
                    <option key={h} value={h}>
                      {formatHour(h, t.locale)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col text-xs font-medium text-slate-500">
                {t("search.until")}
                <select value={toHour} onChange={(e) => setToHour(Number(e.target.value))} className={selectClass}>
                  {HOURS.filter((h) => h >= fromHour).map((h) => (
                    <option key={h} value={h}>
                      {formatHour(h, t.locale)}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          {way === "times" && (
          <label className="flex flex-col text-xs font-medium text-slate-500">
            {t("search.for")}
            <select
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
              className={selectClass}
            >
              {DURATIONS.map((d) => (
                <option key={d} value={d}>
                  {lengthLabel(t, d)}
                </option>
              ))}
            </select>
          </label>
          )}
          {/* How many, where one booking counts people; who is taking part, where chosen, says it instead. */}
          {way === "times" && counted && !taking && <PeopleStepper t={t} value={party} onChange={setParty} />}
          <label className={`${moreOpen ? "flex" : "hidden sm:flex"} flex-col text-xs font-medium text-slate-500`}>
            {t("search.area")}
            <select value={area} onChange={(e) => setArea(e.target.value)} className={selectClass} disabled={near !== null}>
              <option value="">{t("search.anywhere")}</option>
              {areas.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
        </div>
        <NearPicker value={near} onChange={setNear} />
        <button
          type="button"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen(!moreOpen)}
          className="text-sm font-medium text-brand-700 underline sm:hidden"
        >
          {moreOpen
            ? t("search.fewerFilters")
            : (area && !near ? 1 : 0) + has.length > 0
              ? t("search.moreFiltersOn", { n: (area && !near ? 1 : 0) + has.length })
              : t("search.moreFilters")}
        </button>
        <div
          className={`${moreOpen ? "flex" : "hidden sm:flex"} flex-wrap items-center gap-2 text-sm`}
          role="group"
          aria-label={t("fac.filterTitle")}
        >
          <span className="text-slate-500">{t("fac.filterTitle")}:</span>
          {[...(sport ? activityFilters(sport) : []), ...AMENITY_CHIPS].map((f) => {
            const on = has.includes(f);
            return (
              <button
                key={f}
                type="button"
                aria-pressed={on}
                onClick={() => setHas(on ? has.filter((x) => x !== f) : [...has, f])}
                className={`rounded-full border px-3 py-1 ${on ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-brand-500"}`}
              >
                {FILTER_ICONS[f]} {t(chipPhrase(f))}
              </button>
            );
          })}
        </div>
        {signedIn && <TakingPicker t={t} people={people} chosen={chosen} onChange={setChosen} />}
        {sport && (
          <div className="flex flex-wrap items-start gap-x-6">
            <ShareSearch t={t} path={publicSearchPath} />
            {way === "times" && <CreateGroupPlan t={t} choices={shareChoices} returnPath={publicSearchPath} />}
          </div>
        )}
      </div>
      )}

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void search()}
            disabled={loading}
            className="rounded-md border border-red-300 bg-white px-3 py-1 font-medium text-red-800 hover:border-red-500 disabled:opacity-50"
          >
            {t("cfx.tryAgain")}
          </button>
        </div>
      )}

      {!sport ? null : loading ? (
        <div className={`${PLAYER_PANEL} p-8 text-center text-fg-muted`}>
          {t("search.working")}
        </div>
      ) : error ? null : needsArea ? (
        <div className="rounded-xl border border-brand-200 bg-brand-50 p-6 text-center text-brand-800">
          {near ? t("near.tooMany") : t("search.needsArea")}
        </div>
      ) : way === "walkIn" ? (
        <WalkInList t={t} walkIns={walkIns} covers={covers} date={date} nearQuery={nearQuery} />
      ) : results && results.length > 0 ? (
        <div>
          <SortBar t={t} sort={sort} onSort={setSort} near={near !== null} />
          <VenueResults t={t} sport={sport} date={date} duration={duration} results={results} covers={covers} bookHref={bookHref} kindHref={kindHref} people={people} signedIn={signedIn} />
        </div>
      ) : (
        <EmptyState
          title={
            // The real cause first, where the search knows it (DSC-16): more people than one booking of it takes
            // anywhere here, or nobody here offering it at all; a different time would not help either.
            why?.cause === "party"
              ? t("search.tooMany", { sport: sportLabel(t, sport).toLowerCase(), n: howMany, most: why.most })
              : why?.cause === "noVenue"
                ? near
                  ? t("search.noVenueNear", { km: near.km, sport: sportLabel(t, sport).toLowerCase() })
                  : t("search.noVenue", { sport: sportLabel(t, sport).toLowerCase() })
                : near
                  ? t("near.none", { km: near.km })
                  : // Today over the whole day: nothing is left today, so a wider time is not the answer.
                    t(date === today && wholeDay ? "search.noneToday" : "search.none", { sport: sportLabel(t, sport).toLowerCase() })
          }
          sport={sport}
          body={why?.cause === "party" ? t("journey.adjustParty") : !host && marketplaceJourney && recovery.otherActivities ? t("journey.alternativeNote") : undefined}
          actions={emptyActions}
        />
      )}
      {marketplaceJourney && !host && sport && !loading && !error && !needsArea && way === "times" && wayChoice !== "walkIn" && results !== null && results.length === 0 && why === null && (
        <AlternativeCourtSlots
          key={searchParams().toString()}
          query={searchParams().toString()}
          people={people}
          href={(slot: AlternativeSlot) => kindHref(slot.result, slot.result.court.id, slot.result.court.heading ?? null, slot.window.date)}
        />
      )}
      {!host && <PlayerJourneyLinks page="search" choice={{ sport, date, near, area }} alreadyOffered={sport && !loading && !error && !needsArea && way === "times" && results?.length === 0 ? emptyActions.flatMap(a => "href" in a && typeof a.href === "string" ? [a.href] : []) : []} />}
      {!host && <SavedDiscovery choice={{ sport, area, near }} allowedSports={offered} onApply={(saved) => { if (sport !== saved.sport) setSport(saved.sport as Sport); setNear(null); setArea(saved.area); }} />}
    </div>
  );
}

/** How many people: one tap down or up, from 1 to as many as one booking names. */
function PeopleStepper({ t, value, onChange }: { t: T; value: number; onChange: (n: number) => void }) {
  const button = "flex h-9 pointer-coarse:min-h-11 pointer-coarse:min-w-11 w-9 items-center justify-center rounded-md border border-slate-300 bg-white text-lg font-semibold text-slate-700 hover:border-brand-500 disabled:opacity-40";
  return (
    <div className="flex flex-col text-xs font-medium text-slate-500" role="group" aria-label={t("walkin.people")}>
      {t("walkin.people")}
      <div className="mt-1 flex items-center gap-2">
        <button type="button" className={button} onClick={() => onChange(Math.max(1, value - 1))} disabled={value <= 1} aria-label={t("walkin.fewer")}>
          −
        </button>
        <span className="min-w-6 text-center text-sm font-semibold text-slate-900" aria-live="polite" data-testid="search-people">
          {value}
        </span>
        <button type="button" className={button} onClick={() => onChange(Math.min(MOST_PEOPLE, value + 1))} disabled={value >= MOST_PEOPLE} aria-label={t("walkin.more")}>
          +
        </button>
      </div>
    </div>
  );
}

/**
 * The places letting people in for the activity on the day, with no time to
 * choose (lib/store.ts `searchShape`): when, what a walk-in costs at the desk
 * or that only members and pass holders come in, how full it is now on the
 * day itself, and the way to the venue's own "come in" section. Where the
 * venue sells a day pass online, its name, price and how long it may be used
 * in, how it differs from a walk-in, and a link to buying it on the venue's
 * page (its *Passes*: the purchase there, none of its own here).
 */
function WalkInList({ t, walkIns, covers, date, nearQuery }: { t: T; walkIns: WalkInResult[]; covers: Record<string, Photo>; date: string; nearQuery: string }) {
  return (
    <div>
      <p className="mb-3 text-sm text-slate-600">{t("walkin.intro", { date: dateLabel(t, date) })}</p>
      <ul className="space-y-2" data-testid="walk-ins">
        {walkIns.map((w) => (
          <li key={w.venue.id} className={`${PLAYER_RECORD} ${PLAYER_CLICKABLE} flex flex-wrap items-center gap-3`}>
            {covers[w.venue.id] && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={photoAt(covers[w.venue.id], 400)}
                alt=""
                width={64}
                height={48}
                loading="lazy"
                decoding="async"
                className="h-12 w-16 shrink-0 rounded-md object-cover"
                style={{ backgroundColor: covers[w.venue.id].color }}
              />
            )}
            <div className="min-w-[12rem] flex-1">
              <div className="font-medium">
                {w.venue.name}
                {w.venue.access === "members" && (
                  <span className="ml-2 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-700">🎟️ {t("access.membersBadge")}</span>
                )}
              </div>
              <div className="text-sm text-slate-500">
                📍 {w.venue.area}
                {w.distanceKm !== undefined && ` · ${t("near.away", { km: w.distanceKm })}`} · <ActivityGlyph sport={w.sport} /> {w.names.join(", ")}
              </div>
              <LocationAttribution source={w.locationCredit} />
              <div className="text-sm text-slate-700">
                {t("walkin.open", { from: formatMinute(w.openMin, t.locale), to: formatMinute(w.closeMin, t.locale) })}
                {w.level && <span className="text-slate-600"> · {t("nbk.now", { level: t(`busy.${w.level}`) })}</span>}
              </div>
              {(Boolean(w.dayPasses?.length) || Boolean(w.dayPass)) && (
                <div className="mt-2" data-testid={`walk-in-day-pass-${w.venue.id}`}>
                  <ul className="space-y-2">
                    {(w.dayPasses?.length ? w.dayPasses : w.dayPass ? [w.dayPass] : []).map((p) => (
                      <li key={p.productId} className="text-sm">
                        <span className="font-medium text-fg">{t("nbk.dayPass", { name: p.name, price: money(p.price) })}</span>
                        <span className="block text-xs text-slate-600">
                          {p.validDays > 1 ? t("walkin.dayPassHow", { n: p.validDays }) : t("walkin.dayPassHowOne")}
                        </span>
                        <Link
                          href={`/venue/${w.venue.id}?pass=${p.productId}&${sourceQuery("marketplace")}#passes`}
                          aria-label={`${t("walkin.dayPassBuy")}: ${p.name}`}
                          className="inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-700 underline"
                        >
                          {t("walkin.dayPassBuy")}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {w.price !== null && <p className="text-xs text-slate-600">{t("walkin.vsWalkIn")}</p>}
                </div>
              )}
            </div>
            <div className="text-right text-sm">
              {w.price === null ? (
                <span className="text-slate-700">{t("nbk.membersOnly")}</span>
              ) : (
                <>
                  <div className="font-bold">{w.price === 0 ? t("walkin.free") : money(w.price)}</div>
                  {w.price > 0 && <div className="text-xs text-slate-500">{t("walkin.atDesk")}</div>}
                </>
              )}
            </div>
            <Link
              href={`/venue/${w.venue.id}?date=${date}&sport=${w.sport}${nearQuery}&${sourceQuery("marketplace")}#entry`}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
            >
              {t("walkin.howIn")}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Soonest, nearest or cheapest; nearest only once there is somewhere to be near. */
function SortBar({ t, sort, onSort, near }: { t: T; sort: SearchSort; onSort: (s: SearchSort) => void; near: boolean }) {
  const options: SearchSort[] = near ? ["soonest", "nearest", "cheapest"] : ["soonest", "cheapest"];
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 text-sm" role="group" aria-label={t("search.sort")}>
      <span className="text-slate-500">{t("search.sort")}:</span>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={sort === o}
          onClick={() => onSort(o)}
          className={`rounded-full border px-3 py-1 ${sort === o ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-brand-500"}`}
        >
          {t(`search.sort.${o}`)}
        </button>
      ))}
    </div>
  );
}

/** A link to the venue's grid at a result's time, with a heading shown: a kind picked (`courtId`), or none. */
type KindHref = (r: SearchResult, courtId: number | null, heading: string | null) => string;

/**
 * Kinds of kit under one heading at a result's venue and time: the heading,
 * then each kind as itself, with its own price and places left (never added
 * up) and what its rules ask for first; a free one goes straight to booking
 * it, and the heading to the venue's grid with all of them.
 */
function KindGroups({
  t,
  result,
  href,
  withTime = false,
  people = [],
}: {
  t: T;
  result: SearchResult;
  href: KindHref;
  withTime?: boolean;
  /** Who the account manages, to name each one's status. */
  people?: Person[];
}) {
  if (!result.groups || result.groups.length === 0) return null;
  return (
    <div className="mt-2 space-y-1.5">
      {result.groups.map((g) => (
        <div key={g.heading} className="text-sm" data-testid={`group-${g.heading}`}>
          <span className="font-medium text-slate-700">
            {t("grp.choose", { heading: g.heading })}
            {withTime && ` · ${formatMinute(result.startMin, t.locale)}`}
          </span>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {g.kinds.map((k) => {
              const words = (
                <>
                  {k.name} · {money(k.totalPrice)}
                  {k.capacity > 1 ? ` ${t("grp.each")}` : k.perPlayer ? ` ${t("search.perPlayer")}` : ""}
                  {k.free ? (k.placesLeft !== null ? ` · ${t.plural("grp.left", k.placesLeft)}` : "") : ` · ${t("grp.full")}`}
                </>
              );
              return (
                <li key={k.courtId} data-testid={`kind-${k.courtId}`}>
                  {k.free ? (
                    <Link
                      href={href(result, k.courtId, g.heading)}
                      className="inline-block rounded-lg border border-brand-200 bg-brand-50 px-2 py-0.5 text-brand-800 hover:border-brand-500"
                    >
                      {words}
                    </Link>
                  ) : (
                    <span className="inline-block rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-500">{words}</span>
                  )}
                  {k.needs && <NeedsLabel t={t} needs={k.needs} lines={k.eligibility} people={people} />}
                </li>
              );
            })}
          </ul>
          <Link href={href(result, null, g.heading)} className="text-xs font-medium text-brand-700 underline">
            {t("grp.seeAll", { heading: g.heading })}
          </Link>
        </div>
      ))}
    </div>
  );
}

/**
 * One card per venue (DSC-15), in the order the server sent them: by its soonest free time, or nearest or cheapest
 * first. Each says the venue, where it is and how far, the lowest price among its free times for what was asked, in the
 * activity's own unit and for the length asked (lib/activity-prices.ts `lowestFree`, B141), what its rules ask first, and
 * every free start for the length asked as a chip under it, each with its own price and straight to booking it on the
 * venue's grid; kinds of kit under a heading follow.
 */
function VenueResults({
  t,
  sport,
  date,
  duration,
  results,
  covers,
  bookHref,
  kindHref,
  people,
  signedIn = false,
}: {
  t: T;
  sport: Sport;
  date: string;
  duration: number;
  results: SearchResult[];
  covers: Record<string, Photo>;
  bookHref: (r: SearchResult) => string;
  kindHref: KindHref;
  people: Person[];
  signedIn?: boolean;
}) {
  const venues = new Map<number, SearchResult[]>();
  for (const r of results) venues.set(r.venue.id, [...(venues.get(r.venue.id) ?? []), r]);
  return (
    <>
      <p className="mb-3 text-sm text-slate-600" data-testid="search-count">
        {t.plural("search.venues", venues.size)}: <span className="font-medium">{sportLabel(t, sport).toLowerCase()}</span> {t("search.on")}{" "}
        <span className="font-medium">{dateLabel(t, date)}</span>
      </p>
      <ul className="space-y-3" data-testid="search-venues">
        {[...venues.values()].map((slots) => {
          const first = slots[0];
          // One chip a start: the server's first for a time is its cheapest free resource then.
          const times: SearchResult[] = [];
          for (const r of slots) if (!times.some((x) => x.startMin === r.startMin)) times.push(r);
          times.sort((a, b) => a.startMin - b.startMin);
          // The lowest price among the times free for what was asked, each the server's for that slot as the quote prices
          // it, in the activity's unit and for the length asked (B141): never the rate of a resource taken then.
          const lowest = lowestFree(slots);
          const cover = covers[first.venue.id];
          const listId = `times-${first.venue.id}`;
          return (
            <li key={first.venue.id} className={PLAYER_RECORD} data-testid={`search-venue-${first.venue.id}`}>
              <div className="flex flex-wrap items-start gap-3">
                {cover && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={photoAt(cover, 400)}
                    alt=""
                    width={64}
                    height={48}
                    loading="lazy"
                    decoding="async"
                    className="h-12 w-16 shrink-0 rounded-md object-cover"
                    style={{ backgroundColor: cover.color }}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold text-slate-900">
                    {first.venue.name}
                    {first.venue.access === "members" && (
                      <span className="ml-2 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-700">🎟️ {t("access.membersBadge")}</span>
                    )}
                  </h2>
                  <p className="text-sm text-slate-600">
                    📍 {first.venue.area}
                    {first.distanceKm !== undefined && ` · ${t("near.away", { km: first.distanceKm })}`}
                  </p>
                  <LocationAttribution source={first.locationCredit} />
                  {lowest && (
                    <p className="text-sm text-slate-700" data-testid="search-venue-price">
                      <ActivityGlyph sport={sport} /> {sportLabel(t, sport)} ·{" "}
                      <span className="font-semibold text-brand-700">{slotPriceText(t, lowest.slot, lowest.varies)}</span>
                    </p>
                  )}
                  {first.needs && (
                    <p className="text-sm text-slate-600">
                      <NeedsLabel t={t} needs={first.needs} lines={first.eligibility} people={people} />
                    </p>
                  )}
                  <Highlights t={t} items={highlights([first.court], first.venue.amenities ?? [])} />
                </div>
                {/* Save the venue as a favourite (components/home/FavouriteButton.tsx): signed in only. */}
                {signedIn && <FavouriteButton venueId={first.venue.id} venueName={first.venue.name} className="-mr-1 -mt-1 shrink-0" />}
              </div>
              <p id={listId} className="mt-3 text-xs font-medium text-slate-600">
                {t("search.freeFor", { length: lengthLabel(t, duration) })}
              </p>
              <ul className="mt-1 flex flex-wrap gap-2" aria-labelledby={listId}>
                {times.map((r) => (
                  <li key={r.startMin}>
                    <Link
                      href={bookHref(r)}
                      className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-brand-200 bg-brand-50 px-3 text-sm font-semibold text-brand-800 hover:border-brand-500"
                      data-testid="search-time"
                    >
                      <span className="sr-only">{t("search.book")}</span> {formatMinute(r.startMin, t.locale)}{" "}
                      <span className="font-normal text-brand-700">
                        · {money(r.totalPrice)}
                        {r.forPeople
                          ? ` ${t("walkin.forPeople", { n: r.forPeople })}`
                          : r.games
                            ? ` ${t(r.court.perPlayer ? "bowl.perPlayerGame" : "bowl.perGame")}`
                            : r.court.perPlayer
                              ? ` ${t("search.perPlayer")}`
                              : ""}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <KindGroups t={t} result={first} href={kindHref} withTime people={people} />
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** More activities than this, and the picker shows the chosen one's kind until all are asked for. */
const FOLD_ABOVE = 8;

/** The Classes page with an activity chosen (it reads `?sport=`). */
const classesHref = (k: Sport) => `/classes?sport=${encodeURIComponent(k)}`;

/**
 * What to search for: the activities somebody here offers, grouped by kind,
 * and a box that finds one by any of its names or the words people use for it
 * here ("takraw", "spin", "bulu tangkis").
 */
function ActivityChooser({
  t,
  offered,
  classes,
  sport,
  onPick,
}: {
  t: T;
  offered: Sport[];
  classes: Sport[];
  sport: Sport;
  onPick: (s: Sport) => void;
}) {
  const [query, setQuery] = useState("");
  const matches = query.trim() ? findActivities(query) : [];
  const found = matches.filter((k) => offered.includes(k));
  const asClasses = matches.filter((k) => classes.includes(k));
  const asClassesNow = query.trim() ? asClasses : classes;
  // Every activity offered, each in its kind and in the catalogue's order: a
  // rare one is as easy to find as a popular one.
  const groups = ACTIVITY_CATEGORIES.map((cat) => ({
    cat,
    keys: offered.filter((k) => activity(k).category === cat),
  })).filter((g) => g.keys.length > 0);
  // Many activities: the chosen one's kind only, until all are asked for (or a box search is typed).
  const [all, setAll] = useState(false);
  const folded = !all && offered.length > FOLD_ABOVE && groups.length > 1 && groups.some((g) => g.keys.includes(sport));
  const shownGroups = folded ? groups.filter((g) => g.keys.includes(sport)) : groups;
  const pick = (k: Sport) => {
    onPick(k);
    setQuery("");
  };
  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-slate-500">
        {t("search.find")}
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && found.length > 0) {
              e.preventDefault();
              pick(found[0]);
            }
          }}
          placeholder={t("search.findHint")}
          // Under its label at every width: beside it, the two ran into each other.
          className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm focus:border-brand-500 focus:outline-none sm:max-w-sm"
        />
      </label>
      {query.trim() !== "" &&
        (found.length > 0 ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("search.find")}>
            {found.slice(0, 6).map((k) => (
              <button key={k} type="button" onClick={() => pick(k)} className={chipClass(k === sport)}>
                <ActivityGlyph sport={k} /> {sportLabel(t, k)}
              </button>
            ))}
          </div>
        ) : asClasses.length === 0 ? (
          <p className="text-sm text-slate-500">{t("search.findNone")}</p>
        ) : null)}
      {asClassesNow.length > 0 && (
        <p className="text-sm text-slate-600">
          {t("search.asClasses", { what: asClassesNow.map((k) => sportLabel(t, k)).join(", ") })}{" "}
          {/* To the Classes page with the activity chosen: one link, or one for each when there are several. */}
          {asClassesNow.length === 1 ? (
            <Link href={classesHref(asClassesNow[0])} className="font-medium text-brand-700 underline">
              {t("search.seeClasses")}
            </Link>
          ) : (
            asClassesNow.map((k, i) => (
              <span key={k}>
                {i > 0 && " · "}
                <Link href={classesHref(k)} className="font-medium text-brand-700 underline">
                  {sportLabel(t, k)}
                </Link>
              </span>
            ))
          )}
        </p>
      )}
      {/* Each kind's label beside its activities, the kinds flowing on from each other: seven activities take two lines, not
          eleven. With many, only the chosen one's kind shows until *All activities* is asked for. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {shownGroups.map(({ cat, keys }) => (
          <div key={cat} className="flex flex-wrap items-center gap-2" role="group" aria-label={t(`activity.cat.${cat}`)}>
            {groups.length > 1 && <span className="text-xs font-medium uppercase tracking-wide text-slate-500">{t(`activity.cat.${cat}`)}</span>}
            {keys.map((k) => (
              <button key={k} type="button" aria-pressed={k === sport} onClick={() => pick(k)} className={chipClass(k === sport)}>
                <ActivityGlyph sport={k} /> {sportLabel(t, k)}
              </button>
            ))}
          </div>
        ))}
        {folded && (
          <button type="button" onClick={() => setAll(true)} aria-expanded={false} className="min-h-9 pointer-coarse:min-h-11 text-sm font-semibold text-brand-700 underline-offset-2 hover:underline">
            {t("search.allActivities", { n: offered.length })}
          </button>
        )}
      </div>
    </div>
  );
}
