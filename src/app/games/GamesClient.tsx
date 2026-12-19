"use client";

import { readJson } from "@/lib/read-response";
import { announce } from "@/components/ui/Announcer";
import { ActivityGlyph } from "@/components/Glyph";
import { WHO, type Who } from "@/lib/who-shared";
import { accountDetour } from "@/lib/phone-detour";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { rankHostBookings } from "@/lib/host-bookings";
import { useT } from "@/components/Language";
import { NearPicker, type NearChoice } from "@/components/NearPicker";
import { sportLabel, translateError } from "@/lib/i18n";
import type { T } from "@/lib/i18n";
import { addDays, formatHour, slotStartsAt, todayISO } from "@/lib/time";
import { type Sport } from "@/lib/types";
import { useOfferedSports } from "@/components/OfferedSports";
import type { AgainSettings, GamePlayer, Level, OpenGame } from "@/lib/games";
import { GAME_TITLE_MAX, gameFormatsFor, gameKitFor, PAIR_HOLD_HOURS, playersWantedFor, type GameFormat, type GameKit } from "@/lib/game-details";
import type { MyMark } from "@/lib/no-show-marks";
import { momentText, shortDate } from "@/lib/region";
import type { Intensity } from "@/lib/player-profiles";
import { Suggested } from "./Suggested";
import { HostTools, linkMessage, SafetyButtons, ShareGame, TOLD } from "./HostTools";
import { HostMove, localTime, PlayerMove } from "./MoveGame";
import { MessagesLink } from "@/components/MessagesLink";
import { EmptyState } from "@/components/EmptyState";
import { DateStrip } from "@/components/DateStrip";
import { LevelHint } from "@/components/LevelHint";
import { levelHintPhrase } from "@/lib/level-hints";
import { AddExtras } from "@/components/AddExtras";
import { withSource } from "@/lib/booking-source";
import { GAME_ACTION_KEY, GameCard, gameAction, gamePlaces, levelGap } from "@/components/games/GameCard";
import { GameSummary } from "@/components/games/GameSummary";
import { GamePaymentTerms } from "@/components/games/GamePaymentTerms";
import { HostFinancialSummary } from "@/components/games/HostFinancialSummary";
import { InviteCodeEntry } from "@/components/games/InviteCodeEntry";
import { BookAgain } from "@/components/BookAgain";
import { CostExplained } from "@/components/games/CostExplained";
import { PaymentDeadline, pendingShareDeadline } from "@/components/games/PaymentDeadline";
import { gameFiltersSearch, moreFiltersOn, narrowed, narrowingParams, PLACES_STEPS, PRICE_STEPS, readGameFilters, rememberSport } from "@/components/games/game-filters";
import { PLAY_SPORT_ALL } from "@/lib/play-sport-cookie";
import { buttonClass, ButtonLink } from "@/components/ui/Button";
import { useAskText, useConfirm, type ConfirmOptions } from "@/components/ui/ConfirmDialog";
import "@/lib/phrases/games";
import { BACK_LINK } from "@/components/ui/player-surface";
import { WhatsAppShare } from "@/components/WhatsAppShare";

const LEVELS: Level[] = ["beginner", "intermediate", "advanced", "competitive"];
/** How near a weekly game's date is when its roll call goes (lib/roll-call.ts ROLL_CALL_DAYS). */
const ROLL_CALL_DAYS = 6;
const levelLabel = (t: T, level: Level) => t(`games.level.${level}`);

interface MyBooking {
  code: string;
  date: string;
  startHour: number;
  endHour: number;
  status: string;
  totalPrice: number;
  classId: number | null;
  courtName: string;
  venueName: string;
  /** The venue's time zone (from /api/my/bookings). */
  venueTimeZone?: string;
  sport: Sport;
  /** Set on a weekly booking (from /api/my/bookings). */
  seriesCode?: string | null;
  /** The most players a game on it can look for: ten, or more where the venue lets one booking take more; on a resource with places, those it holds beyond the booker's own. */
  mostSpots?: number;
  /** Paid in full already: a game on it takes no shares (B113). */
  paymentStatus?: string;
  venueId?: number;
}

/** A booking still to come that cannot take a game, and why (from /api/games/hostable). */
interface NotHostable {
  code: string;
  error: string;
  errorCode?: string;
}

/**
 * Open games: find players' courts with room, ask to join, pay a share; or
 * open one of your own bookings to others and decide who joins.
 *
 * `defaultSport`: where the list starts when the address names no sport, worked out on the server (page.tsx,
 * `playSportDefault`, decision D2) so the first view is already the right one; "" for all sports.
 */
export default function GamesClient({ defaultSport = "", hostOnly = false, manageOnly = false }: { defaultSport?: Sport | ""; hostOnly?: boolean; manageOnly?: boolean }) {
  const t = useT();
  const today = todayISO();
  const dates = Array.from({ length: 15 }, (_, i) => addDays(today, i));

  const [sport, setSport] = useState<Sport | "">(defaultSport);
  // All sports chosen by hand, which the address keeps as `?sport=all` so a reload or Back does not bring the default back.
  const [sportAll, setSportAll] = useState(false);
  const sports = useOfferedSports();
  const [date, setDate] = useState("");
  const [level, setLevel] = useState<Level | "">("");
  // On a phone, the level and who may join stay folded until asked for.
  const [moreOpen, setMoreOpen] = useState(false);
  const [who, setWho] = useState<Who>("anyone");
  const [near, setNear] = useState<NearChoice | null>(null);
  // Under More filters: one venue, the most joining may cost each player (0: free only), and the fewest places free.
  const [venue, setVenue] = useState<number | null>(null);
  const [price, setPrice] = useState<number | null>(null);
  const [places, setPlaces] = useState<number | null>(null);
  // The venues with games for the other choices, for the choice of venue (from /api/games).
  const [venues, setVenues] = useState<{ id: number; name: string; n: number }[]>([]);
  const [games, setGames] = useState<OpenGame[] | null>(null);
  // How many games each day has for the other choices (null: too many to count exactly).
  const [days, setDays] = useState<Record<string, number> | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [mine, setMine] = useState<{ hosting: OpenGame[]; playing: OpenGame[]; noShows: number; maxNoShows: number; marks: MyMark[] } | null>(null);
  const [levels, setLevels] = useState<Partial<Record<Sport, Level>>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  // A game shared with a link: /games?game=12&link=…, shown on top, private or not; a public one
  // by its number alone (/games?game=12), which is where signing in to join it comes back to.
  const [shared, setShared] = useState<{ game: OpenGame; link?: string } | null>(null);
  // A game named in the address that is one of this player's own (a roll call shared on WhatsApp): its card, picked out.
  const [focus, setFocus] = useState<number | null>(null);
  const [sharedQuery, setSharedQuery] = useState("");
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [joinedHref, setJoinedHref] = useState<string | null>(null);
  const discoveryRun = useRef(0);
  // A game asked to join from its summary here: its summary stays in view once it is one of this player's own (B292).
  const keepSummary = useRef<number | null>(null);
  // The game the focused management page last showed this player in, to say where they stand once it is gone (B292).
  const [lastFocused, setLastFocused] = useState<OpenGame | null>(null);
  // A game named in the address that this viewer cannot see: the address to come back to once signed in.
  const [sharedMissing, setSharedMissing] = useState<string | null>(null);
  // What came of the last thing done to one game, shown beside it: `at` names the place on the page.
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [series, setSeries] = useState<WeeklyGame[]>([]);
  // The host's weekly bookings not yet any weekly game's: what a weekly game can be carried on into.
  const [weeklyBookings, setWeeklyBookings] = useState<WeeklyBooking[]>([]);

  // The choices live in the address (`?sport=badminton&date=…&level=beginner&who=women&near=lat,lng&km=10&where=Bangsar`;
  // components/games/game-filters.ts), as the front page hands a search over (ADR 0096): read before the first load, and
  // again when Back or Forward goes to another, so a list can be shared and stepped through; the games already shown
  // stay until the new ones come, so nothing flickers.
  const [ready, setReady] = useState(false);
  const [hostMode, setHostMode] = useState(hostOnly);
  const [hostReady, setHostReady] = useState(false);
  const [hostLoadFailed, setHostLoadFailed] = useState(false);
  const [weeklyLoadFailed, setWeeklyLoadFailed] = useState(false);
  const [discoveryFailed, setDiscoveryFailed] = useState(false);
  const [hostNext, setHostNext] = useState("/games/host");
  const [createdHref, setCreatedHref] = useState<string | null>(null);
  const [created, setCreated] = useState<OpenGame | null>(null);
  const [manageNext, setManageNext] = useState("/games/mine");
  const [manageId, setManageId] = useState<number | null>(null);
  useEffect(() => {
    const fromUrl = () => {
      const q = new URLSearchParams(window.location.search);
      if (manageOnly) {
        const id = Number(q.get("game"));
        const valid = Number.isSafeInteger(id) && id > 0;
        setManageId(valid ? id : null);
        setManageNext(valid ? `/games/mine?game=${id}` : "/games/mine");
        return;
      }
      const sharedParams = new URLSearchParams();
      if (q.has("game")) sharedParams.set("game", q.get("game")!);
      if (q.has("link")) sharedParams.set("link", q.get("link")!);
      setSharedQuery(sharedParams.toString());
      const f = readGameFilters(q, 15);
      // Old booking, repeat and group-plan links still work, but open the focused host view.
      const hosting = hostOnly || window.location.hash === "#open-game" || q.has("booking") || q.has("again");
      setHostMode(hosting);
      if (hosting) {
        setHostNext(`/games/host${window.location.search}`);
        setSport(f.sport === PLAY_SPORT_ALL ? "" : (f.sport || defaultSport) as Sport | "");
        return;
      }
      const all = f.sport === PLAY_SPORT_ALL;
      if (all) f.sport = "";
      else if (!q.has("sport") && defaultSport) {
        // No sport in the address: the server's default (decision D2), written into the address in place, so the list
        // shown is the list shared and Back does not step through a second copy of this page.
        f.sport = defaultSport;
        window.history.replaceState(window.history.state, "", `${window.location.pathname}${gameFiltersSearch(f, q)}${window.location.hash}`);
      }
      setSport(f.sport as Sport | "");
      setSportAll(all);
      setDate(f.date);
      setLevel(f.level);
      setWho(f.who);
      setNear(f.near);
      setVenue(f.venue);
      setPrice(f.price);
      setPlaces(f.places);
      // A search shared with one of the narrower choices opens with them in view, so they can be seen and undone.
      if (f.venue !== null || f.price !== null || f.places !== null) setMoreOpen(true);
    };
    fromUrl();
    setReady(true);
    window.addEventListener("popstate", fromUrl);
    window.addEventListener("hashchange", fromUrl);
    return () => {
      window.removeEventListener("popstate", fromUrl);
      window.removeEventListener("hashchange", fromUrl);
    };
    // The default is the server's for this visit; it does not change while the page is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Each new choice made here is a new entry in the history; an address whose choices are only written differently
  // (read at the start, or come back to) is tidied in place.
  useEffect(() => {
    if (!ready || hostMode || manageOnly) return;
    const here = new URLSearchParams(window.location.search);
    const search = gameFiltersSearch({ sport: sport || (sportAll ? PLAY_SPORT_ALL : ""), date, level, who, near, venue, price, places }, here);
    if (search === window.location.search) return;
    const url = `${window.location.pathname}${search}`;
    if (gameFiltersSearch(readGameFilters(here, 15), here) === search) window.history.replaceState(window.history.state, "", url);
    else window.history.pushState(null, "", url);
  }, [ready, hostMode, manageOnly, sport, sportAll, date, level, who, near, venue, price, places]);

  /** A sport picked by hand: shown, and remembered for the default on Play and Games (decision D2). */
  function pickSport(s: Sport | "") {
    setSport(s);
    setSportAll(s === "");
    rememberSport(s);
  }

  const load = useCallback(async () => {
    if (!ready) return;
    const run = ++discoveryRun.current;
    if (hostMode || manageOnly) {
      // Task-specific screens do not need discovery, suggestions or player levels.
      setHostLoadFailed(false);
      setWeeklyLoadFailed(false);
      try {
        const res = await fetch("/api/my/games", { cache: "no-store" });
        if (run !== discoveryRun.current) return;
        if (res.status === 401) {
          setSignedIn(false);
          setMine(null);
          setSeries([]);
          setWeeklyBookings([]);
        } else if (res.ok) {
          const data = await readJson(res);
          if (!Array.isArray(data?.hosting) || !Array.isArray(data?.playing)) throw new Error("Invalid personal games");
          if (run !== discoveryRun.current) return;
          setMine(data);
          setSignedIn(true);
          setHostReady(true);
          if (manageOnly && manageId === null) {
            try {
              const weekly = await fetch("/api/games/series", { cache: "no-store" });
              if (!weekly.ok) throw new Error("Weekly games unavailable");
              const data = await readJson(weekly);
              if (run !== discoveryRun.current) return;
              setSeries(data.series ?? []);
              setWeeklyBookings(data.weeklyBookings ?? []);
            } catch {
              if (run !== discoveryRun.current) return;
              setSeries([]);
              setWeeklyBookings([]);
              setWeeklyLoadFailed(true);
            }
          }
        } else setHostLoadFailed(true);
      } catch {
        if (run === discoveryRun.current) setHostLoadFailed(true);
      } finally {
        if (run === discoveryRun.current) setHostReady(true);
      }
      return;
    }
    setDiscoveryFailed(false);
    try {
    const params = new URLSearchParams();
    if (sport) params.set("sport", sport);
    if (date) params.set("date", date);
    if (level) params.set("level", level);
    if (who !== "anyone") params.set("who", who);
    if (near) {
      params.set("near", `${near.lat.toFixed(5)},${near.lng.toFixed(5)}`);
      params.set("km", String(near.km));
    }
    narrowingParams({ venue, price, places }, params);
    const res = await fetch(`/api/games?${params}`, { cache: "no-store" });
    const data = await readJson(res);
    if (!res.ok || !Array.isArray(data?.games)) throw new Error("Discovery unavailable");
    if (run !== discoveryRun.current) return;
    setGames(data.games);
    setDays(data.days ?? null);
    setVenues(Array.isArray(data.venues) ? data.venues : []);
    setSignedIn(Boolean(data.signedIn));
    const q = new URLSearchParams(sharedQuery);
    const sharedId = Number(q.get("game"));
    const link = q.get("link") || undefined;
    const named = Number.isSafeInteger(sharedId) && sharedId > 0;
    let ownGames: OpenGame[] = [];
    let playingGames: OpenGame[] = [];
    if (data.signedIn) {
      // Discovery needs levels for joining advice, not the personal roster or weekly series.
      // Only an explicitly opened game needs the viewer's own card (roll call, invitation, payment, etc.).
      const [l, m] = await Promise.all([
        fetch("/api/my/levels", { cache: "no-store" }).catch(() => null),
        named ? fetch("/api/my/games", { cache: "no-store" }) : Promise.resolve(null),
      ]);
      if (run !== discoveryRun.current) return;
      if (l?.ok) {
        const data = await readJson(l).catch(() => null);
        if (run !== discoveryRun.current) return;
        if (data?.levels) setLevels(data.levels);
      }
      if (named && !m?.ok) throw new Error("Personal game unavailable");
      if (m?.ok) {
        const myGames = await readJson(m);
        if (run !== discoveryRun.current) return;
        setMine(myGames);
        playingGames = myGames.playing ?? [];
        ownGames = [...(myGames.hosting ?? []), ...playingGames];
      } else setMine(null);
    } else {
      setMine(null);
      setLevels({});
    }
    if (run !== discoveryRun.current) return;
    if (named && ownGames.some((g) => g.id === sharedId)) {
      // Opened as one of their own (a roll call posted, a reminder), their card answers; asked to join from its summary
      // here, the summary stays, without a second way in, above the card that now says where they stand.
      const asked = keepSummary.current === sharedId ? (playingGames.find((g) => g.id === sharedId) ?? null) : null;
      setShared(asked ? { game: asked, ...(link ? { link } : {}) } : null);
      setSharedMissing(null);
      setFocus(sharedId);
    } else if (named) {
      setFocus(null);
      const one = await fetch(`/api/games/${sharedId}${link ? `?link=${encodeURIComponent(link)}` : ""}`, { cache: "no-store" });
      if (!one.ok && ![401, 403, 404].includes(one.status)) throw new Error("Shared game unavailable");
      const game = one.ok ? (await readJson(one)).game : null;
      if (run !== discoveryRun.current) return;
      setShared(game ? { game, ...(link ? { link } : {}) } : null);
      setSharedMissing(game ? null : `${window.location.pathname}${window.location.search}`);
    } else {
      setFocus(null);
      setShared(null);
      setSharedMissing(null);
    }
    setRefreshKey((k) => k + 1);
    } catch {
      if (run !== discoveryRun.current) return;
      setShared(null);
      setSharedMissing(null);
      setFocus(null);
      setDiscoveryFailed(true);
    }
  }, [sport, date, level, who, near, venue, price, places, ready, hostMode, manageOnly, manageId, sharedQuery]);

  useEffect(() => {
    void load();
    // A counter, not a node: the cleanup marks this run stale so its answer, arriving late, is ignored.
    const runs = discoveryRun;
    return () => { runs.current++; };
  }, [load]);

  useEffect(() => {
    if (focus !== null) document.getElementById(`game-${focus}`)?.scrollIntoView?.({ block: "center" });
  }, [focus, mine]);

  // The game a player is shown in on its own management page, kept as it was last shown (B292).
  useEffect(() => {
    if (!manageOnly || manageId === null) return;
    const g = mine?.playing.find((x) => x.id === manageId);
    if (g) setLastFocused(g);
  }, [manageOnly, manageId, mine]);

  // What came of an action, shown at the top and said to a screen reader (docs/development/design-system.md#announcing).
  const tell = (text: string) => {
    setNotice(text);
    announce(text);
  };
  const fail = (text: string) => {
    setError(text);
    announce(text);
  };

  /**
   * Do something to a game; with `at`, what came of it is said beside that game rather than at the top. `done` may be
   * worded from the server's answer (how many invitations went, on opening a game organised again).
   */
  async function act(url: string, body: object, done?: Done, at?: string) {
    setError(null);
    setNotice(null);
    setOutcome(null);
    setJoinedHref(null);
    let reply: { res: Response; data: Awaited<ReturnType<typeof readJson>> };
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      reply = { res, data: await readJson(res) };
    } catch {
      if (at) return setOutcome({ at, error: t("err.SITE_BUSY") });
      return fail(t("err.SITE_BUSY"));
    }
    const { res, data } = reply;
    if (!res.ok && accountDetour(data)) return;
    if (!res.ok) {
      const said = translateError(t, data) || data.error;
      if (data.code === "GAME_JOIN_TERMS_CHANGED") await load();
      // Beside the game it is an alert of its own; at the top it is said as well as shown.
      if (at) return setOutcome({ at, error: said });
      return fail(said);
    }
    if (data.url) {
      window.location.href = data.url;
      return;
    }
    const said = typeof done === "function" ? done(data) : done;
    if (said && at) setOutcome({ at, notice: said });
    else if (said) tell(said);
    // With no words of its own, the change shows on the game: a screen reader hears that it worked.
    else announce(t("ann.done"));
    if (hostMode) {
      const id = Number(data.game?.id);
      setCreatedHref(Number.isSafeInteger(id) && id > 0 ? `/games/mine?game=${id}` : "/games/mine");
      // The game just opened (a weekly game's first date), to pass on from this screen (B289).
      const first = (data.game ?? (Array.isArray(data.series?.games) ? [...data.series.games].sort((a: OpenGame, b: OpenGame) => a.date.localeCompare(b.date) || a.startHour - b.startHour)[0] : null)) as OpenGame | null;
      setCreated(first && Number.isSafeInteger(Number(first.id)) && first.status === "open" ? first : null);
      return;
    }
    if (!manageOnly && at && /^(?:list|suggested|shared)-\d+$/.test(at) && "action" in body && (body.action === "join" || body.action === "joinWithFriend")) {
      const id = Number(at.split("-").at(-1));
      setJoinedHref(`/games/mine?game=${id}`);
      if (at.startsWith("shared-")) keepSummary.current = id;
    }
    await load();
  }

  // A join button at one place on the page, with what came of using it beside it.
  const join = (g: OpenGame, place: string, link?: string) => {
    const at = `${place}-${g.id}`;
    return (
      <JoinButton
        t={t}
        g={g}
        signedIn={signedIn}
        myLevel={levels[g.sport] ?? null}
        act={(url, body, done) => act(url, body, done, at)}
        link={link}
        termsInSummary={place === "shared"}
        outcome={outcome?.at === at ? outcome : null}
      />
    );
  };

  async function saveLevel(s: Sport, l: Level | null) {
    const res = await fetch("/api/my/levels", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sport: s, level: l }),
    });
    if (res.ok) {
      setLevels((await readJson(res)).levels);
      announce(t("games.levelSaved"));
    }
  }

  const chip = (on: boolean) =>
    `shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-sm font-medium transition ${
      on ? "bg-brand-600 text-white shadow" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-brand-400"
    }`;

  const hostHref = sport ? `/games/host?sport=${encodeURIComponent(sport)}` : sportAll ? "/games/host?sport=all" : "/games/host";
  const hostLink = signedIn ? hostHref : `/login?next=${encodeURIComponent(hostHref)}`;

  const weeklyManagement = (series.length > 0 && (
        <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm" data-testid="weekly-games">
          <h2 className="font-semibold">{t("games.weeklyTitle")}</h2>
          {series.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {s.title ?? s.games[0]?.venueName} ·{" "}
                {s.games.some((g) => g.status === "open" && g.date >= today)
                  ? t("games.datesLeft", { n: s.games.filter((g) => g.status === "open" && g.date >= today).length })
                  : t("games.carry.ranOut")}
              </span>
              <WeeklyGroup t={t} series={s} act={act} />
              <EndWeekly t={t} series={s} hosting={mine?.hosting ?? []} act={act} />
              <CarryOn t={t} series={s} bookings={weeklyBookings} act={act} />
            </div>
          ))}
        </section>
      ));
  if (manageOnly) {
    // Never use the public lookup or a share token to resolve a private management address.
    // A focused game must be present in the signed-in player's own server-authorised list.
    const selected = mine && manageId !== null ? {
      ...mine,
      hosting: mine.hosting.filter((g) => g.id === manageId),
      playing: mine.playing.filter((g) => g.id === manageId),
      noShows: 0,
      marks: [],
    } : mine;
    const hasGames = Boolean(selected && (selected.hosting.length || selected.playing.length));
    const hasMarks = Boolean(selected && ((selected.marks ?? []).length || selected.noShows));
    // A game the player plays in is theirs to answer, not to manage: headed by what it is (B292).
    const played = manageId !== null ? selected?.playing.find((g) => g.id === manageId) : undefined;
    const heading = manageId === null ? t("games.mineTitle") : played ? (played.title ?? t("games.playerHeading", { sport: sportLabel(t, played.sport), venue: played.venueName })) : selected?.hosting.length ? t("games.manageGame") : t("games.mineTitle");
    // Gone from their games since it was shown (they left, withdrew or said no): said so, with the way back in where its
    // last view says it is a public game still taking players. Nothing is looked up for it here.
    const gone = manageId !== null && !hasGames && lastFocused?.id === manageId ? lastFocused : null;
    const way = gone && gone.visibility === "public" && gone.status === "open" && slotStartsAt(gone.date, gone.startHour, gone.timeZone) > new Date() ? (gone.autoAccept ? "games.joinAgain" : "games.askAgain") : null;
    return (
      <div className="mx-auto max-w-3xl space-y-4" data-testid="my-games-page">
        <Link href={manageId === null ? "/games" : "/games/mine"} className={BACK_LINK}>
          ← {t(manageId === null ? "games.title" : "games.mineTitle")}
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">{heading}</h1>
          {signedIn && manageId === null && <ButtonLink href="/games/host" variant="primary" size="lg">{t("games.host")}</ButtonLink>}
        </div>
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
        {hostLoadFailed ? (
          <button type="button" className="text-brand-700 underline" onClick={() => void load()}>{t("error.retry")}</button>
        ) : !hostReady ? (
          <p role="status" className="text-sm text-slate-600">{t("classes.loading")}</p>
        ) : !signedIn ? (
          <ButtonLink href={`/login?next=${encodeURIComponent(manageNext)}`} variant="primary" size="lg">{t("auth.signIn")}</ButtonLink>
        ) : (
          <>
            {(hasGames || hasMarks) && selected && <MyGames t={t} mine={selected} act={act} refresh={load} focus={manageId} focusedManagement={manageId !== null} personalWorkspace say={(msg, err) => (err ? fail(err) : msg ? tell(msg) : setNotice(null))} />}
            {gone ? (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-sm" data-testid="my-games-left">
                <p>{t("games.notInIt")}</p>
                <div className="flex flex-wrap items-center gap-3">
                  {way && <ButtonLink href={`/games?game=${gone.id}`} variant="primary" size="lg" data-testid="ask-again">{t(way)}</ButtonLink>}
                  <Link href="/games/mine" className="text-brand-700 underline">{t("games.mineTitle")}</Link>
                </div>
              </div>
            ) : !hasGames && !hasMarks && !weeklyLoadFailed && (manageId !== null || series.length === 0) && (
              <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm" data-testid="my-games-empty">
                <p>{t(manageId === null ? "games.mineEmpty" : "games.mineMissing")}</p>
                <Link href={manageId === null ? "/games" : "/games/mine"} className="mt-2 inline-block text-brand-700 underline">{t(manageId === null ? "games.title" : "games.mineTitle")}</Link>
              </div>
            )}
            {manageId === null && weeklyLoadFailed && <div className="space-y-2 rounded-lg border border-line p-3 text-sm" data-testid="weekly-load-error"><p role="alert">{t("err.SITE_BUSY")}</p><button type="button" className="min-h-11 text-brand-700 underline" onClick={() => void load()}>{t("error.retry")}</button></div>}
            {manageId === null && weeklyManagement}
          </>
        )}
      </div>
    );
  }

  if (hostMode) {
    return (
      <div className="mx-auto max-w-2xl space-y-4" data-testid="host-game-page">
        <Link href="/games" className={BACK_LINK}>← {t("games.title")}</Link>
        <h1 className="text-2xl font-bold">{t("games.host")}</h1>
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
        {createdHref ? (
          <div className="space-y-3">
            {created && <ShareGame t={t} g={created} />}
            <div className="flex flex-wrap gap-3" data-testid="host-success-actions">
              <ButtonLink href={createdHref} variant={created ? "secondary" : "primary"} size="lg">{t("games.manageGame")}</ButtonLink>
              <ButtonLink href="/games/mine" variant="secondary" size="lg">{t("games.mineTitle")}</ButtonLink>
            </div>
          </div>
        ) : hostLoadFailed ? (
          <button type="button" className="text-brand-700 underline" onClick={() => void load()}>{t("error.retry")}</button>
        ) : !hostReady ? (
          <p role="status" className="text-sm text-slate-600">{t("classes.loading")}</p>
        ) : !signedIn ? (
          <ButtonLink href={`/login?next=${encodeURIComponent(hostNext)}`} variant="primary" size="lg">{t("games.hostSignIn")}</ButtonLink>
        ) : (
          <OpenOne key={hostNext} t={t} act={act} hosted={mine?.hosting.map((g) => g.bookingCode) ?? []} sport={sport} />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("games.title")}</h1>
        {/* A game named in the address, with all it takes to decide (components/games/GameSummary.tsx), first on the page,
            before finding or hosting games: a friend sent the link came for it, and signed out its *Sign in to join* is the
            way on (B294). Someone else's game, opened from a link to it: a booking at the venue from here came by a shared
            link (lib/booking-source.ts). */}
        {shared && (
          <div className="mt-3">
            <GameSummary
              t={t}
              game={shared.game}
              heading={shared.link ? t("games.shared") : t("cfx.gameOpened")}
              venueHref={withSource(`/venue/${shared.game.venueId}`, "shared")}
              action={focus === shared.game.id ? undefined : join(shared.game, "shared", shared.link)}
            />
          </div>
        )}
        {sharedMissing && (
          <section role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" data-testid="shared-missing">
            {signedIn ? (
              t("games.sharedMissing")
            ) : (
              <>
                {t("games.sharedSignIn")}{" "}
                <Link href={`/login?next=${encodeURIComponent(sharedMissing)}`} className="font-semibold underline">
                  {t("games.sharedSignInButton")}
                </Link>
              </>
            )}
          </section>
        )}
        <p className="mt-1 text-sm text-slate-600">{t("games.intro")}</p>
        <details className="mt-2 text-sm" data-testid="game-discovery-more">
          <summary className="w-fit cursor-pointer py-1 font-medium text-brand-700">{t("games.more")}</summary>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link href="/games/groups" className="whitespace-nowrap text-brand-700 underline">
            {t("groups.title")}
          </Link>
          <Link href="/teams" className="whitespace-nowrap text-brand-700 underline">
            {t("tm.ui.title")}
          </Link>
          {signedIn && (
            <Link href="/messages" className="whitespace-nowrap text-brand-700 underline">
              {t("pmsg.link")}
            </Link>
          )}
          {signedIn && (
            <Link href="/games/preferences" className="whitespace-nowrap text-brand-700 underline">
              {t("games.preferences")}
            </Link>
          )}
          </div>
        </details>
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-3">
          {/* Hosting has its own task-focused screen; sign-in returns there. */}
          {games !== null && (
            <Link
              href={hostLink}
              className="inline-flex min-h-10 pointer-coarse:min-h-11 items-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
              data-testid="host-game"
            >
              + {signedIn ? t("games.host") : t("games.hostSignIn")}
            </Link>
          )}
          {signedIn && <ButtonLink href="/games/mine" variant="secondary" size="lg" data-testid="my-games-link">{t("games.mineTitle")}</ButtonLink>}
          <InviteCodeEntry />
        </div>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>}

      {discoveryFailed && <div className="space-y-2 rounded-lg border border-line p-3 text-sm" data-testid="discovery-load-error"><p role="alert">{t("err.SITE_BUSY")}</p><button type="button" className="min-h-11 text-brand-700 underline" onClick={() => void load()}>{t("error.retry")}</button></div>}

      {signedIn && mine && focus !== null && (
        <MyGames t={t} mine={{ ...mine, hosting: mine.hosting.filter((g) => g.id === focus), playing: mine.playing.filter((g) => g.id === focus), noShows: 0, marks: [] }} act={act} refresh={load} focus={focus} say={(msg, err) => (err ? fail(err) : msg ? tell(msg) : setNotice(null))} />
      )}

      {joinedHref && <Link href={joinedHref} className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline" data-testid="joined-game-link">{t("games.mineTitle")} →</Link>}

      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap gap-2">
          <button onClick={() => pickSport("")} className={chip(sport === "")}>
            {t("games.allSports")}
          </button>
          {/* Every activity offered here: a game opens on any booking that is not a class place (lib/games.ts openGame). */}
          {sports.map((s) => (
            <button key={s} onClick={() => pickSport(s)} className={chip(sport === s)}>
              <ActivityGlyph sport={s} /> {sportLabel(t, s)}
            </button>
          ))}
        </div>
        <DateStrip dates={dates} value={date} onChange={setDate} label={t("quick.when")} anyLabel={t("games.anyDay")} counts={days} today={today} />
        <NearPicker value={near} onChange={setNear} />
        {/* On a phone the level and who may join fold away until asked for, as search's narrower filters do: the games come
            into view sooner. */}
        {/* The price, the places free and the venue fold away on every screen until asked for (docs/features/matchmaking.md#finding-open-games). */}
        <button
          type="button"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen(!moreOpen)}
          className="min-h-11 text-sm font-medium text-brand-700 underline sm:min-h-9 pointer-coarse:min-h-11"
        >
          {moreOpen
            ? t("search.fewerFilters")
            : moreFiltersOn({ level, who, venue, price, places }) > 0
              ? t("search.moreFiltersOn", { n: moreFiltersOn({ level, who, venue, price, places }) })
              : t("search.moreFilters")}
        </button>
        <div className={`${moreOpen ? "block" : "hidden sm:block"} space-y-3`}>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => setLevel("")} className={chip(level === "")}>
              {t("games.anyLevel")}
            </button>
            {LEVELS.map((l) => (
              <button key={l} onClick={() => setLevel(l)} className={chip(level === l)} title={t(levelHintPhrase(l, sport || null))}>
                {levelLabel(t, l)}
              </button>
            ))}
          </div>
          <LevelHint level={level} sport={sport} />
          <div className="flex flex-wrap items-center gap-2">
            {WHO.map((w) => (
              <button key={w} onClick={() => setWho(w)} className={chip(who === w)}>
                {w === "anyone" ? t("who.all") : t(`who.${w}`)}
              </button>
            ))}
          </div>
          {moreOpen && (
            <Narrower t={t} venues={venues} venue={venue} price={price} places={places} setVenue={setVenue} setPrice={setPrice} setPlaces={setPlaces} />
          )}
        </div>
        {signedIn && sport && moreOpen && (
          <label className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
            {t("games.yourLevel", { sport: sportLabel(t, sport).toLowerCase() })}
            <select
              value={levels[sport] ?? ""}
              onChange={(e) => void saveLevel(sport, (e.target.value || null) as Level | null)}
              className="rounded-md border border-slate-300 px-2 py-1"
            >
              <option value="">{t("games.notSet")}</option>
              {LEVELS.map((l) => (
                <option key={l} value={l} title={t(levelHintPhrase(l, sport))}>
                  {levelLabel(t, l)}
                </option>
              ))}
            </select>
          </label>
        )}
        {signedIn && sport && moreOpen && <LevelHint level={levels[sport]} sport={sport} />}
      </div>

      {signedIn && (
        <div className="space-y-2" data-testid="suggestions-disclosure">
          <button type="button" className="min-h-11 text-sm font-semibold text-brand-700 underline" aria-expanded={suggestionsOpen} onClick={() => setSuggestionsOpen((v) => !v)}>{t("match.title")}</button>
          {suggestionsOpen && <Suggested t={t} refreshKey={refreshKey} join={(g) => join(g, "suggested")} />}
        </div>
      )}

      {discoveryFailed || games === null ? null : games.length === 0 ? (
        // Nothing at all to join, or nothing for these choices: said differently, with a way on from each (brief §27).
        narrowed({ sport, date, level, who, near, venue, price, places }) ? (
          <EmptyState
            title={t("games.noneMatch")}
            glyph="feature/games"
            actions={[
              ...(date ? [{ label: t("games.anyDay"), onClick: () => setDate("") }] : []),
              ...(sport ? [{ label: t("games.allSports"), onClick: () => pickSport("") }] : []),
              ...(near ? [{ label: t("games.anywhere"), onClick: () => setNear(null) }] : []),
              ...(venue !== null ? [{ label: t("cmp.filter.anyVenue"), onClick: () => setVenue(null) }] : []),
              ...(price !== null ? [{ label: t("games.filter.anyPrice"), onClick: () => setPrice(null) }] : []),
              ...(places !== null ? [{ label: t("games.filter.anyPlaces"), onClick: () => setPlaces(null) }] : []),
              { label: signedIn ? t("games.host") : t("games.hostSignIn"), href: hostLink },
            ]}
          />
        ) : (
          <EmptyState
            title={t("games.none")}
            body={t("games.noneBody")}
            glyph="feature/games"
            actions={[
              { label: signedIn ? t("games.host") : t("games.hostSignIn"), href: hostLink },
              { label: t("acct.bookOne"), href: "/search" },
            ]}
          />
        )
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {games.map((g) => (
            <li key={g.id}>
              <GameCard
                t={t}
                game={g}
                full
                testId={`game-${g.id}`}
                venueHref={withSource(`/venue/${g.venueId}`, "marketplace")}
                action={join(g, "list")}
              />
            </li>
          ))}
        </ul>
      )}

    </div>
  );
}

/** What came of an action on one game: a refusal, or what was done. */
type Outcome = { at: string; error?: string; notice?: string };

/** What to say once an action is done: words, or words made from the server's answer. */
type Done = string | ((answer: Record<string, unknown>) => string);

type JoinProps = {
  t: T;
  g: OpenGame;
  signedIn: boolean;
  act: (url: string, body: object, done?: string) => Promise<void>;
  link?: string;
  termsInSummary?: boolean;
  /** The level the viewer gave for the game's sport, for the word on a level far from the game's (never a block). */
  myLevel?: Level | null;
};

/**
 * Where the friend somebody asked to join with them stands (docs/features/matchmaking.md#joining-with-a-friend), never
 * who they are; while the invitation is out, it can be withdrawn, and the place kept for the friend is passed on.
 */
function FriendLine({ t, g, act, ask }: { t: T; g: OpenGame; act: JoinProps["act"]; ask: ReturnType<typeof useConfirm>[1] }) {
  const f = g.mine!.friend!;
  const begun = slotStartsAt(g.date, g.startHour, g.timeZone) <= new Date();
  const line =
    f.state === "kept"
      ? t("games.pair.kept", { time: localTime(f.expiresAt) })
      : f.state === "asked"
        ? t("games.pair.keptAsk")
        : f.state === "confirmed"
          ? t("games.pair.confirmed")
          : f.state === "in"
            ? t("games.pair.in")
            : t("games.pair.ended");
  return (
    <p className="flex basis-full flex-wrap items-center gap-2 text-slate-600" data-testid={`friend-${g.id}`}>
      <span>{line}</span>
      {(f.state === "kept" || f.state === "asked") && !begun && (
        <button
          onClick={async () => {
            if (await ask({ title: t("rv7.withdrawTitle"), body: t("games.pair.withdrawConfirm"), confirmLabel: t("rv7.withdraw"), cancelLabel: t("dlg.notNow"), tone: "danger" }))
              void act(`/api/games/${g.id}`, { action: "withdrawInvitation", invitationId: f.invitationId }, t("rv7.withdrawnOk"));
          }}
          className="min-h-11 text-xs font-medium text-brand-700 underline sm:min-h-9 pointer-coarse:min-h-11"
        >
          {t("games.pair.withdraw")}
        </button>
      )}
    </p>
  );
}

const NARROWER_FIELD =
  "mt-1 block min-h-11 rounded-md border border-slate-300 bg-white px-2 text-sm focus:border-brand-500 focus:outline-none sm:min-h-9 pointer-coarse:min-h-11";

/**
 * The narrower choices under More filters (components/games/game-filters.ts): the most joining may cost each player
 * (*Free* apart: a game free to join, or one whose court is paid and takes no shares), the fewest places free, and one
 * venue of those with games for the other choices. Each is in the address and the query, applied by the server.
 */
function Narrower({
  t,
  venues,
  venue,
  price,
  places,
  setVenue,
  setPrice,
  setPlaces,
}: {
  t: T;
  venues: { id: number; name: string }[];
  venue: number | null;
  price: number | null;
  places: number | null;
  setVenue: (v: number | null) => void;
  setPrice: (v: number | null) => void;
  setPlaces: (v: number | null) => void;
}) {
  // A choice in the address that is not one of the steps (or a venue with nothing now) stays chosen, so it can be undone.
  const prices = price !== null && !PRICE_STEPS.includes(price) ? [...PRICE_STEPS, price].sort((a, b) => a - b) : PRICE_STEPS;
  const counts = places !== null && !PLACES_STEPS.includes(places) ? [...PLACES_STEPS, places].sort((a, b) => a - b) : PLACES_STEPS;
  const shown = venue !== null && !venues.some((v) => v.id === venue) ? [...venues, { id: venue, name: t("games.filter.thisVenue") }] : venues;
  const read = (v: string) => (v === "" ? null : Number(v));
  return (
    <div className="flex flex-wrap items-end gap-3" data-testid="games-narrower">
      <label className="text-sm font-medium text-slate-700">
        {t("games.filter.price")}
        <select value={price ?? ""} onChange={(e) => setPrice(read(e.target.value))} className={NARROWER_FIELD} name="price">
          <option value="">{t("games.filter.anyPrice")}</option>
          {prices.map((n) => (
            <option key={n} value={n}>
              {n === 0 ? t("games.filter.free") : t("cmp.filter.feeUpTo", { amount: n % 1 === 0 ? String(n) : n.toFixed(2) })}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm font-medium text-slate-700">
        {t("games.filter.places")}
        <select value={places ?? ""} onChange={(e) => setPlaces(read(e.target.value))} className={NARROWER_FIELD} name="places">
          <option value="">{t("games.filter.anyPlaces")}</option>
          {counts.map((n) => (
            <option key={n} value={n}>
              {t("games.filter.atLeast", { n })}
            </option>
          ))}
        </select>
      </label>
      {(shown.length > 0 || venue !== null) && (
        <label className="text-sm font-medium text-slate-700">
          {t("cmp.filter.venue")}
          <select value={venue ?? ""} onChange={(e) => setVenue(read(e.target.value))} className={`${NARROWER_FIELD} max-w-[16rem]`} name="venue">
            <option value="">{t("cmp.filter.anyVenue")}</option>
            {shown.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

/**
 * What is asked before giving up a place not yet taken, as the court's waiting list asks before its own (components/DeclineOffer.tsx,
 * components/MyWaitlist.tsx): letting an offered place go to the next person, leaving the waiting list, withdrawing a request
 * to the host. None is undone by asking again. An invitation's *No thanks* stays one tap: null.
 */
function giveUpQuestion(t: T, g: OpenGame): ConfirmOptions | null {
  const status = g.mine?.status;
  const asked = { cancelLabel: t("dlg.notNow"), tone: "danger" as const };
  if (status === "offered") return { ...asked, title: t("games.letGoTitle"), body: t("games.letGoBody"), confirmLabel: t("games.letGo") };
  if (status === "waitlisted") return { ...asked, title: t("games.leaveWaitTitle"), body: t("games.leaveWaitBody"), confirmLabel: t("games.withdraw") };
  if (status === "requested") return { ...asked, title: t("games.withdrawAskTitle"), body: t("games.withdrawAskBody", { name: g.hostName }), confirmLabel: t("games.withdraw") };
  return null;
}

/** The way to join a game, and what came of the last try, beside it. */
function JoinButton({ outcome, ...props }: JoinProps & { outcome: Outcome | null }) {
  return (
    <div>
      <JoinControls {...props} />
      {outcome?.error && (
        <p role="alert" className="mt-1 max-w-xs text-sm text-red-700" data-testid={`join-outcome-${props.g.id}`}>
          {outcome.error}
        </p>
      )}
      {outcome?.notice && (
        <p role="status" className="mt-1 max-w-xs text-sm text-emerald-700" data-testid={`join-outcome-${props.g.id}`}>
          {outcome.notice}
        </p>
      )}
    </div>
  );
}

function JoinControls({ t, g, signedIn, act, link, myLevel = null, termsInSummary = false }: JoinProps) {
  const button = buttonClass({ variant: "primary", size: "lg" });
  const quiet = buttonClass({ variant: "quiet", size: "lg" });
  // A level two or more steps from the game's: said once, before joining, and joining anyway is one tap (DSC-13).
  const [gapAsked, setGapAsked] = useState(false);
  // Joining with a friend: the short form open, and the friend's address typed.
  const [pairOpen, setPairOpen] = useState(false);
  const [friend, setFriend] = useState("");
  const [confirmDialog, ask] = useConfirm();
  // Giving up a place offered, a place in the queue or a request: asked first (`giveUpQuestion`); No thanks to an invitation is not.
  const giveUp = async () => {
    const question = giveUpQuestion(t, g);
    if (question && !(await ask(question))) return;
    await act(`/api/games/${g.id}`, { action: "leave" });
  };
  if (!signedIn)
    return (
      // Back to this game once signed in: by its link where it came with one, else by its number (a public game opens by it).
      <Link href={`/login?next=${encodeURIComponent(link ? `/games?game=${g.id}&link=${encodeURIComponent(link)}` : `/games?game=${g.id}`)}`} className={button}>
        {t("games.signInToJoin")}
      </Link>
    );
  if (g.yours) return <Link href={`/games/mine?game=${g.id}`} className={quiet}>{t("games.yours")} · {t("games.manageGame")}</Link>;
  if (g.mine?.status === "requested")
    return (
      <span className="text-sm text-slate-600">
        {t("games.asked", { name: g.hostName })}{" "}
        <button onClick={() => void giveUp()} className={quiet}>
          {t("games.withdraw")}
        </button>
        {confirmDialog}
      </span>
    );
  if (g.mine?.status === "accepted") return <Link href={`/games/mine?game=${g.id}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald-700 underline">{t(pendingShareDeadline(g, g.mine) ? "games.paymentDeadline.pending" : "games.in")} · {t("games.mineTitle")}</Link>;
  if (g.mine?.status === "waitlisted")
    return (
      <span className="text-sm text-slate-600">
        {t("games.waitlisted")}{" "}
        <button onClick={() => void giveUp()} className={quiet}>
          {t("games.withdraw")}
        </button>
        {confirmDialog}
      </span>
    );
  if (g.mine?.status === "offered" || g.mine?.status === "invited")
    return (
      <span className="flex flex-wrap items-center justify-end gap-2 text-sm">
        <GamePaymentTerms t={t} g={g} showPrice />
        <button onClick={() => void act(`/api/games/${g.id}`, { action: "join", termsVersion: g.joinTermsVersion })} className={button}>
          {g.mine.status === "offered" ? t("games.takePlace") : t("games.acceptInvite")}
        </button>
        <button onClick={() => void giveUp()} className={quiet}>
          {g.mine.status === "offered" ? t("games.letGo") : t("games.declineInvite")}
        </button>
        {confirmDialog}
      </span>
    );
  // Worded as the card words it (components/games/GameCard.tsx): somebody who left or was turned down may ask again.
  const way = gameAction({ ...g, yours: false, mine: null });
  if (way === "view") return <span className="text-sm text-slate-500">{t("games.card.full")}</span>;
  const joinIt = () => void act(`/api/games/${g.id}`, { action: "join", link, termsVersion: g.joinTermsVersion });
  const gap = levelGap(myLevel, g.level);
  // Joining with one friend (docs/features/matchmaking.md#joining-with-a-friend): a public game with two places free.
  const pairable = (way === "join" || way === "ask") && g.visibility === "public" && gamePlaces(g).left >= 2;
  if (pairOpen)
    return (
      <form
        className="max-w-xs space-y-2 rounded-lg bg-brand-50 p-3 text-sm text-fg"
        aria-label={t(way === "ask" ? "games.pair.openAsk" : "games.pair.open")}
        data-testid={`pair-${g.id}`}
        onSubmit={(e) => {
          e.preventDefault();
          void act(`/api/games/${g.id}`, { action: "joinWithFriend", email: friend, termsVersion: g.joinTermsVersion }, t(way === "ask" ? "games.pair.sentAsk" : "games.pair.sent"));
        }}
      >
        <p className="font-semibold">
          {t("games.pair.what", {
            price: g.share > 0 && !g.courtPaid ? t("games.pair.each", { amount: g.share.toFixed(2) }) : t("games.free"),
          })}
        </p>
        <p className="text-fg-muted">{t(way === "ask" ? "games.pair.howAsk" : "games.pair.how", { hours: PAIR_HOLD_HOURS })}</p>
        <GamePaymentTerms t={t} g={g} showPrice />
        <label className="block font-medium">
          {t("games.pair.email")}
          <input
            type="email"
            required
            value={friend}
            onChange={(e) => setFriend(e.target.value)}
            name="friendEmail"
            autoComplete="off"
            className="mt-1 block min-h-11 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button className={button}>{t(way === "ask" ? "games.pair.sendAsk" : "games.pair.send")}</button>
          <button type="button" onClick={() => setPairOpen(false)} className={quiet}>
            {t("dlg.notNow")}
          </button>
        </div>
      </form>
    );
  if (gap && gapAsked)
    return (
      <div className="max-w-xs space-y-2 rounded-lg bg-warning-soft p-3 text-sm text-fg" role="group" aria-label={t("games.gap.label")} data-testid={`level-gap-${g.id}`}>
        <p>{t("games.gap.notice", { game: levelLabel(t, gap.game), mine: levelLabel(t, gap.mine) })}</p>
        <GamePaymentTerms t={t} g={g} showPrice />
        <div className="flex flex-wrap gap-2">
          <button onClick={joinIt} className={button}>
            {t("games.gap.anyway")}
          </button>
          <button onClick={() => setGapAsked(false)} className={quiet}>
            {t("games.gap.notNow")}
          </button>
        </div>
      </div>
    );
  return (
    <span className="flex flex-wrap items-center justify-end gap-2">
      {!termsInSummary && <GamePaymentTerms t={t} g={g} />}
      <button onClick={() => (gap ? setGapAsked(true) : joinIt())} className={button}>
        {t(GAME_ACTION_KEY[way])}
      </button>
      {pairable && (
        <button onClick={() => setPairOpen(true)} className={quiet} data-testid={`pair-open-${g.id}`}>
          {t(way === "ask" ? "games.pair.openAsk" : "games.pair.open")}
        </button>
      )}
    </span>
  );
}

/**
 * "Host a game" with no booking a game can be opened on (PLY-03): why each booking still to come cannot take one, in
 * the words opening one would refuse it with, and *Book a court to host*. It leads to the venue they last booked for
 * the sport (else to the search for it, which carries it on to the venue chosen, B127) with `?host=1`, which the
 * booking's confirmation reads (components/BookingBoard.tsx) to lead straight back here with that booking chosen.
 */
function NoBookingToHost({ t, sport, bookings, refused }: { t: T; sport: Sport | ""; bookings: MyBooking[]; refused: NotHostable[] }) {
  const byCode = new Map(bookings.map((b) => [b.code, b]));
  const lines = refused.filter((r) => byCode.has(r.code));
  // The venue last booked for this sport (or any; the list is newest first), where they book: else the search for the sport.
  const last = bookings.find((b) => b.venueId !== undefined && (!sport || b.sport === sport));
  const want = sport || last?.sport || "";
  const href = last?.venueId
    ? `/venue/${last.venueId}?${new URLSearchParams({ ...(want ? { sport: want } : {}), host: "1" })}`
    : `/search?${new URLSearchParams({ ...(want ? { sport: want } : {}), host: "1" })}`;
  return (
    <div className="mt-2 space-y-3 text-sm" data-testid="no-booking-to-host">
      <p className="text-fg-muted">{lines.length > 0 ? t("games.host.noneUsable") : t("games.noBookings")}</p>
      {lines.length > 0 && (
        <ul className="space-y-1" data-testid="not-hostable">
          {lines.map((r) => {
            const b = byCode.get(r.code)!;
            return (
              <li key={r.code}>
                <span className="font-medium">
                  {b.venueName}, {b.courtName}, {shortDate(b.date, t.locale, true)} {formatHour(b.startHour, t.locale)}
                </span>
                : {translateError(t, { error: r.error, code: r.errorCode })}
              </li>
            );
          })}
        </ul>
      )}
      <ButtonLink href={href} variant="primary" size="lg" data-testid="book-to-host">
        {want ? t("games.host.bookSport", { sport: sportLabel(t, want) }) : t("games.host.book")}
      </ButtonLink>
    </div>
  );
}

/**
 * Ending a weekly game calls off every game still to come and tells everybody
 * in them, so it asks first, in the page, saying how many of each; Cancel
 * leaves everything as it was. The count of players is of people, once each,
 * from the host's own view of the games where the page has it.
 */
function EndWeekly({
  t,
  series,
  hosting,
  act,
}: {
  t: T;
  series: { id: number; games: OpenGame[] };
  hosting: OpenGame[];
  act: (url: string, body: object, done?: string) => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const now = new Date();
  // What the server calls off: every game of the series not called off already and not yet started (lib/game-series.ts).
  const upcoming = series.games.filter((g) => g.status !== "cancelled" && slotStartsAt(g.date, g.startHour, g.timeZone) > now);
  const told = new Set<string>();
  for (const g of upcoming) {
    const players = hosting.find((h) => h.id === g.id)?.players ?? g.players;
    // Everybody in the game or waiting for it hears; an invitation not yet answered is only withdrawn (lib/games.ts cancelGame).
    if (players) {
      for (const p of players) if (TOLD.includes(p.status)) told.add(`user-${p.userId}`);
    } else {
      // Without the list, the counts the game carries: in it, holding a place, or waiting.
      for (let i = 0; i < g.joined + g.held + g.waiting; i++) told.add(`game-${g.id}-${i}`);
    }
  }
  if (!asking)
    return (
      <button
        onClick={() => setAsking(true)}
        className="rounded-md border border-slate-300 px-2 py-0.5 text-xs font-medium text-red-700 hover:border-red-400"
      >
        {t("games.endWeekly")}
      </button>
    );
  return (
    <div role="group" aria-labelledby={`end-weekly-${series.id}`} className="w-full rounded-lg border border-red-200 bg-red-50 p-3" data-testid={`end-weekly-${series.id}`}>
      <p id={`end-weekly-${series.id}`} className="font-semibold text-red-900">
        {t("cfx.endTitle")}
      </p>
      <p className="mt-1 text-red-900">
        {t.plural("cfx.endGames", upcoming.length)} {t.plural("cfx.endPlayers", told.size)} {t("cfx.endCourts")}
      </p>
      <div className="mt-2 flex gap-2">
        <button
          onClick={() => {
            setAsking(false);
            void act(`/api/games/series/${series.id}`, { action: "end", callOffUpcoming: true }, t("games.cancelledGame"));
          }}
          className="rounded-md bg-red-700 px-3 py-1 text-xs font-semibold text-white hover:bg-red-800"
        >
          {t("cfx.endYes")}
        </button>
        <button onClick={() => setAsking(false)} className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium hover:border-slate-400">
          {t("queue.cancel")}
        </button>
      </div>
    </div>
  );
}

/** The player's own games: requests to answer, and shares to pay. */
function MyGames({
  t,
  mine,
  act,
  refresh,
  say,
  focus = null,
  focusedManagement = false,
  personalWorkspace = false,
}: {
  t: T;
  mine: { hosting: OpenGame[]; playing: OpenGame[]; noShows: number; maxNoShows: number; marks: MyMark[] };
  act: (url: string, body: object, done?: string) => Promise<void>;
  refresh: () => Promise<void>;
  say: (msg: string | null, error?: string) => void;
  focus?: number | null;
  focusedManagement?: boolean;
  personalWorkspace?: boolean;
}) {
  const when = (g: OpenGame) => `${shortDate(g.date, t.locale, true)} ${formatHour(g.startHour, t.locale)}–${formatHour(g.endHour, t.locale)}`;
  // Local time, whatever the phone's own clock is set to.
  const started = (g: OpenGame) => slotStartsAt(g.date, g.startHour, g.timeZone) <= new Date();
  const small = "rounded-md border border-slate-300 px-2 py-0.5 text-xs font-medium hover:border-brand-500";
  // An answer to somebody (accept, decline, take a place): 44 px on a phone, as every customer's tap; denser wider.
  const answer = (variant: "primary" | "secondary") => `${buttonClass({ variant, size: "lg" })} sm:min-h-9 sm:px-3 sm:text-sm`;
  // The week at a glance: games still to come, the next date of each weekly game in full and its later dates one line
  // each, opened on a tap; games that have started out of the way, shown on asking (a no-show is marked there).
  const upcoming = mine.hosting.filter((g) => !started(g));
  const past = mine.hosting.filter(started);
  // The games they play in the same way: one that has started is no longer waiting for anybody, so it is folded with the past.
  const playingNow = mine.playing.filter((g) => !started(g));
  const playedPast = mine.playing.filter(started);
  const nextOfSeries = new Map<number, number>();
  for (const g of upcoming) if (g.seriesId !== null && g.status !== "cancelled" && !nextOfSeries.has(g.seriesId)) nextOfSeries.set(g.seriesId, g.id);
  const [opened, setOpened] = useState<Set<number>>(() => new Set(focus !== null ? [focus] : []));
  const [showPast, setShowPast] = useState(() => focus !== null && [...past, ...playedPast].some((g) => g.id === focus));
  const [confirmDialog, ask] = useConfirm();
  const [askDialog, askText] = useAskText();
  const [leaving, setLeaving] = useState<number | null>(null);
  async function reviewLeave(g: OpenGame) {
    if (g.mine?.status !== "accepted") {
      // A place offered, the queue or a request: asked first, as on the list (`giveUpQuestion`); an invitation's No thanks is not.
      const question = giveUpQuestion(t, g);
      if (question && !(await ask(question))) return;
      await act(`/api/games/${g.id}`, { action: "leave" });
      return;
    }
    if (leaving !== null) return;
    setLeaving(g.id);
    try {
      const res = await fetch(`/api/games/${g.id}`, {
        method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "leavePreview" }),
      });
      const data = await readJson(res);
      const q = data.quote as { refundAmount?: number; pendingPayment?: boolean; version?: string } | undefined;
      if (!res.ok || !q || typeof q.refundAmount !== "number" || !Number.isFinite(q.refundAmount) || q.refundAmount < 0 || typeof q.pendingPayment !== "boolean" || typeof q.version !== "string")
        throw new Error(translateError(t, data) || t("games.leaveReview.failed"));
      const yes = await ask({
        title: t("games.leaveReview.title"),
        body: <div className="space-y-2">
          <p>{q.refundAmount > 0 ? t("games.leaveReview.refund", { amount: q.refundAmount.toFixed(2) }) : t("games.leaveReview.none")}</p>
          {q.pendingPayment && <p>{t("games.leaveReview.pending")}</p>}
          <p>{t("games.leaveReview.scope")}</p>
        </div>,
        confirmLabel: t("games.leaveReview.confirm"), cancelLabel: t("dlg.notNow"), tone: "danger",
      });
      if (yes) await act(`/api/games/${g.id}`, { action: "leave", leaveVersion: q.version });
    } catch (err) {
      say(null, err instanceof Error ? err.message : t("games.leaveReview.failed"));
    } finally {
      setLeaving(null);
    }
  }
  const [reviewingShare, setReviewingShare] = useState<number | null>(null);
  async function reviewShare(g: OpenGame) {
    if (reviewingShare !== null) return;
    setReviewingShare(g.id);
    try {
      const res = await fetch(`/api/games/${g.id}`, {
        method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "shareTerms" }),
      });
      const data = await readJson(res);
      const q = data.terms as import("@/lib/game-share-cancellation-consent").GameShareTerms | undefined;
      if (!res.ok || !q || q.policy !== "full-refund-before-start-v1" ||
          typeof q.version !== "string" || !Number.isFinite(q.share) || q.share <= 0)
        throw new Error(translateError(t, data) || t("games.shareReview.failed"));
      const yes = await ask({
        title: t("games.shareReview.title"),
        body: <div className="space-y-2">
          <p className="font-semibold">{t("games.shareReview.amount", { amount: q.share.toFixed(2), venue: q.venueName })}</p>
          <p>{q.courtName} · {shortDate(q.date, t.locale, true)} {formatHour(q.startHour, t.locale)}–{formatHour(q.endHour, t.locale)}</p>
          <p>{t("games.shareReview.refund")}</p>
          <p>{t("games.shareReview.scope")}</p>
        </div>,
        confirmLabel: t("games.shareReview.confirm"), cancelLabel: t("dlg.notNow"),
      });
      if (yes) await act(`/api/games/${g.id}`, { action: "pay", termsVersion: q.version, confirmed: true });
    } catch (err) {
      say(null, err instanceof Error ? err.message : t("games.shareReview.failed"));
    } finally {
      setReviewingShare(null);
    }
  }
  // A game picked out in the address (a roll call shared, a reminder's link) is opened wherever it is.
  useEffect(() => {
    if (focus === null) return;
    setOpened((o) => (o.has(focus) ? o : new Set(o).add(focus)));
    if ([...mine.hosting, ...mine.playing].some((g) => g.id === focus && started(g))) setShowPast(true);
  }, [focus, mine.hosting, mine.playing]);
  const folded = (g: OpenGame) => g.seriesId !== null && nextOfSeries.get(g.seriesId) !== g.id && g.id !== focus;
  const hostedCard = (g: OpenGame) => (
        <div
          key={g.id}
          id={`game-${g.id}`}
          className={`rounded-lg bg-white p-3 text-sm shadow-sm ${focus === g.id ? "ring-2 ring-brand-500" : ""}`}
          data-testid={`hosted-${g.id}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">
              {g.title && <span className="block font-semibold text-slate-900">{g.title}</span>}
              {t("games.hosting")}: {g.venueName}, {when(g)} · {t("games.card.players", { in: gamePlaces(g).playing, of: gamePlaces(g).of })}
              {g.waiting > 0 && ` · ${t("games.waitingCount", { n: g.waiting })}`}
              {g.visibility === "private" && ` · ${t("games.private")}`}
            </span>
            {/* A game that has started takes no answers, so nothing is offered that the server would refuse. */}
            {started(g) && g.status !== "cancelled" ? (
              <span className="text-xs text-slate-500" data-testid={`started-${g.id}`}>
                {t("games.glance.started")}
              </span>
            ) : g.status === "open" ? (
              // Stopping takes every way in away at once, so it asks first; it can be undone until the start (B286).
              <button
                onClick={async () => {
                  if (await ask({ title: t("games.closeAsk.title"), body: t("games.closeAsk.body"), confirmLabel: t("games.close"), cancelLabel: t("dlg.notNow") }))
                    void act(`/api/games/${g.id}`, { action: "close" }, t("games.closedDone"));
                }}
                className={small}
              >
                {t("games.close")}
              </button>
            ) : g.status === "closed" ? (
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-500">{t("games.closed")}</span>
                <button onClick={() => void act(`/api/games/${g.id}`, { action: "reopen" }, t("games.reopened"))} className={small} data-testid={`reopen-${g.id}`}>
                  {t("games.reopen")}
                </button>
              </span>
            ) : (
              <span className="text-xs text-slate-500">{t("games.cancelled")}</span>
            )}
          </div>
          {personalWorkspace && !focusedManagement && <Link href={`/games/mine?game=${g.id}`} className="mt-2 inline-block font-medium text-brand-700 underline" data-testid={`manage-game-${g.id}`}>{t("games.manageGame")}</Link>}
          {focusedManagement && g.status === "open" && !started(g) && <RecruitmentSummary t={t} g={g} act={act} />}
          {g.status !== "cancelled" && <Glance t={t} g={g} />}
          {g.overCap && g.status !== "cancelled" && !started(g) && <OverCap t={t} g={g} act={act} />}
          {g.rollCall && <RollCallSummary t={t} g={g} canShare={g.status === "open" && !started(g)} act={act} />}
          {(g.players ?? []).length === 0 && (g.emailInvites ?? []).length === 0 ? (
            <p className="mt-1 text-slate-500">{g.rollCall && !g.rollCall.sentAt ? null : t("games.nobodyYet")}</p>
          ) : (
            <ul className="mt-2 space-y-1">
              {(g.players ?? [])
                .filter((p: GamePlayer) => ["requested", "accepted", "invited", "waitlisted", "offered"].includes(p.status))
                .sort((a, b) => focusedManagement ? Number(b.status === "requested") - Number(a.status === "requested") : 0)
                .map((p: GamePlayer) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-2">
                    <span>
                      {p.name}
                      {p.level && ` (${t(`games.level.${p.level}`)})`}
                      {/* Two asking together are one request: accepting or declining either answers both. */}
                      {p.pairOf != null && ` · ${t("games.pair.with", { name: (g.players ?? []).find((q) => q.id === p.pairOf)?.name ?? "" })}`}
                      {p.pairOf == null &&
                        p.status === "requested" &&
                        ((g.players ?? []).some((q) => q.pairOf === p.id) || (g.emailInvites ?? []).some((x) => x.pairOf === p.id && !x.withdrawn)) &&
                        ` · ${t("games.pair.plusFriend")}`}{" "}
                      ·{" "}
                      {(p.status === "requested" || p.status === "waitlisted" || p.status === "invited" || p.status === "offered") && started(g)
                        ? t("games.glance.startedUnanswered")
                        : p.status === "requested"
                        ? t("games.wantsToJoin")
                        : p.status === "invited" || p.status === "waitlisted" || p.status === "offered"
                          ? t(`games.status.${p.status}`)
                          : p.paid
                            ? `${t("games.joined")}, ${t("games.paid").toLowerCase()}`
                            : pendingShareDeadline(g, p) ? t("games.paymentDeadline.pending") : t("games.joined")}
                      {pendingShareDeadline(g, p) && <PaymentDeadline t={t} deadline={pendingShareDeadline(g, p)!} zone={g.timeZone} />}
                      {p.noShow && ` · ${t("games.noShow")}`}
                      {p.noShowStatus === "disputed" && ` · ${t("ppl.host.answered")}`}
                      {p.noShowStatus === "upheld" && ` · ${t("ppl.host.kept")}`}
                      {(p.noShowStatus === "reversed" || p.noShowStatus === "withdrawn") && ` · ${t("ppl.host.off")}`}
                      {p.toConfirm && ` · ${t("move.toConfirm")}`}
                    </span>
                    {!started(g) && (p.status === "requested" || (p.status === "waitlisted" && g.joined + g.held < g.spots)) && (
                      <>
                        <button onClick={() => void act(`/api/games/${g.id}/players/${p.id}`, { action: "accept" })} className={answer("primary")}>
                          {t("games.accept")}
                        </button>
                        <button onClick={() => void act(`/api/games/${g.id}/players/${p.id}`, { action: "decline" })} className={answer("secondary")}>
                          {t("games.decline")}
                        </button>
                      </>
                    )}
                    {(p.status === "accepted" || p.status === "invited" || p.status === "offered" || p.status === "waitlisted") && !started(g) && (
                      <button onClick={() => void act(`/api/games/${g.id}/players/${p.id}`, { action: "remove" })} className={small}>
                        {t("games.remove")}
                      </button>
                    )}
                    <SafetyButtons t={t} userId={p.userId} gameId={g.id} done={say} />
                    {p.status === "accepted" && started(g) && !p.noShow && !p.noShowStatus && (
                      <button
                        onClick={async () => {
                          // The player is shown the reason, and can answer it (lib/no-show-marks.ts); one is needed, asked in the page's own dialog.
                          const reason = await askText({
                            title: t("ppl.host.noShowTitle", { name: p.name }),
                            label: t("ppl.host.reasonPrompt"),
                            required: true,
                            confirmLabel: t("games.noShow"),
                            cancelLabel: t("dlg.notNow"),
                          });
                          if (reason !== null) void act(`/api/games/${g.id}/players/${p.id}`, { action: "no_show", reason });
                        }}
                        className={small}
                      >
                        {t("games.noShow")}
                      </button>
                    )}
                    {(p.noShowStatus === "in_force" || p.noShowStatus === "disputed") && (
                      <button onClick={() => void act(`/api/games/${g.id}/players/${p.id}`, { action: "take_back_no_show" })} className={small}>
                        {t("ppl.host.takeBack")}
                      </button>
                    )}
                  </li>
                ))}
              {/* A roll call's answers: those who said they are out, shown as an answer, with nothing to do. */}
              {g.rollCall &&
                (g.players ?? [])
                  .filter((p: GamePlayer) => p.status === "left" && p.invited)
                  .map((p: GamePlayer) => (
                    <li key={`out-${p.id}`} className="text-slate-500" data-testid="roll-call-out">
                      {p.name} · {t("games.rollCall.out")}
                    </li>
                  ))}
              {/* Invited by email: nothing about who until they accept; withdrawn on a confirm, until then. */}
              {(g.emailInvites ?? []).map((x) => (
                <li key={`email-${x.id}`} className="flex flex-wrap items-center gap-2 text-slate-500" data-testid="email-invite">
                  <span>
                    {x.withdrawn
                      ? t("rv7.withdrawnEmail")
                      : x.pairOf !== undefined
                        ? t("games.pair.hostInvite", { name: (g.players ?? []).find((p) => p.id === x.pairOf)?.name ?? "" })
                        : t("gi7.invitedEmail")}
                  </span>
                  {!x.withdrawn && (
                    <button
                      onClick={async () => {
                        if (await ask({ title: t("rv7.withdrawTitle"), body: t("rv7.withdrawConfirm"), confirmLabel: t("rv7.withdraw"), cancelLabel: t("dlg.notNow"), tone: "danger" }))
                          void act(`/api/games/${g.id}`, { action: "withdrawInvitation", invitationId: x.id }, t("rv7.withdrawnOk"));
                      }}
                      className={small}
                    >
                      {t("rv7.withdraw")}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {/* The money, folded, under the people to answer (B290). */}
          {g.status !== "cancelled" && g.financialExposure && <HostFinancialSummary t={t} exposure={g.financialExposure} />}
          {!started(g) && g.status !== "cancelled" && (
            <HostMove
              t={t}
              g={g}
              act={act}
              done={(message) => {
                say(message);
                void refresh();
              }}
            />
          )}
          {!started(g) && <HostTools t={t} g={g} act={act} refresh={refresh} focused={focusedManagement} />}
          {/* Once it has been played: the same game again, its booking booked afresh and the form filled from it. */}
          {started(g) && g.status !== "cancelled" && (
            <div className="mt-2">
              <BookAgain game={g.id} />
            </div>
          )}
          {g.status !== "cancelled" && <MessagesLink kind="game" id={g.id} what="game" />}
        </div>
  );
  const playingCard = (g: OpenGame) => (
        <div
          key={g.id}
          id={`game-${g.id}`}
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-3 text-sm shadow-sm ${focus === g.id ? "ring-2 ring-brand-500" : ""}`}
          data-testid={`playing-${g.id}`}
        >
          <span>
            {t("games.playing")}: {g.venueName}, {g.courtName}, {when(g)} · {t("games.hostedBy", { name: g.hostName })} ·{" "}
            {/* Started: no longer waiting for an answer, whatever it was asked. */}
            {g.mine?.status !== "accepted" && started(g)
              ? t("games.glance.started")
              : g.mine?.status === "requested"
              ? t("games.asked", { name: g.hostName })
              : g.mine?.status === "waitlisted"
                ? t("games.waitlisted")
                : g.mine?.status === "invited"
                  ? g.rollCall
                    ? t("games.rollCall.asks", { group: g.rollCall.groupName })
                    : t("games.invitedYou", { name: g.hostName })
                  : g.mine?.status === "left"
                    ? t("games.rollCall.youSaidOut")
                    : g.mine?.status === "offered"
                      ? t("games.offered", { time: localTime(g.mine.expiresAt) })
                      : t(pendingShareDeadline(g, g.mine) ? "games.paymentDeadline.pending" : "games.in")}
          </span>
          <span className="flex flex-wrap items-center gap-2">
            {g.mine?.status === "accepted" && <MessagesLink kind="game" id={g.id} what="game" />}
            {/* In and still to come: its calendar entry and the way there, as a group plan's booked session has (B300). */}
            {g.mine?.status === "accepted" && g.status !== "cancelled" && !started(g) && (
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid={`game-calendar-${g.id}`}>
                <a href={`/api/games/${g.id}/calendar?format=ics`} className="text-xs font-medium text-brand-700 underline">{t("games.calendar")}</a>
                <a href={`/api/games/${g.id}/calendar?format=google`} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-brand-700 underline">
                  {t("games.calendarGoogle")}
                </a>
                <a href={`/venue/${g.venueId}#getting-here`} className="text-xs font-medium text-brand-700 underline">{t("arrival.title")}</a>
              </span>
            )}
            {g.mine?.status === "accepted" && g.visibility === "public" && g.status === "open" && !started(g) && (
              // A listed game opens by its number for anybody, so a player may pass it on; a private one only its host can.
              <WhatsAppShare
                text={linkMessage(t, g, { url: `${window.location.origin}/games?game=${g.id}` })}
                label={t("games.linkShare")}
                className="text-xs font-medium text-brand-700 underline"
                testId={`game-share-${g.id}`}
              />
            )}
            {g.mine?.status === "accepted" && g.share > 0 &&
              (g.mine.paid ? (
                <span className="text-xs font-semibold text-emerald-700">{t("games.paid")}</span>
              ) : g.courtPaid ? (
                // The court is paid in full: no share is taken, and nobody is told to pay the host (B113).
                <span className="text-xs text-slate-600" data-testid={`court-paid-${g.id}`}>
                  {t("games.courtPaid")}
                </span>
              ) : g.payOnline ? (
                pendingShareDeadline(g, g.mine) ? (
                  <PaymentDeadline t={t} deadline={pendingShareDeadline(g, g.mine)!} zone={g.timeZone}
                    onPay={() => void reviewShare(g)} payLabel={t("games.pay", { amount: g.share.toFixed(2) })} buttonClassName={answer("primary")} />
                ) : (
                  <button onClick={() => void reviewShare(g)} disabled={reviewingShare !== null} className={answer("primary")}>
                    {t("games.pay", { amount: g.share.toFixed(2) })}
                  </button>
                )
              ) : (
                <span className="text-xs text-slate-600">{t("games.payAtVenue", { amount: g.share.toFixed(2) })}</span>
              ))}
            {!started(g) && (g.mine?.status === "invited" || g.mine?.status === "offered") && (
              <>
                <GamePaymentTerms t={t} g={g} showPrice />
                <button onClick={() => void act(`/api/games/${g.id}`, { action: "join", termsVersion: g.joinTermsVersion })} className={answer("primary")}>
                  {g.mine.status === "offered" ? t("games.takePlace") : g.rollCall ? t("games.rollCall.imIn") : t("games.acceptInvite")}
                </button>
              </>
            )}
            {!started(g) && g.mine?.status === "left" && g.rollCall && (
              <>
                <GamePaymentTerms t={t} g={g} showPrice />
                <button onClick={() => void act(`/api/games/${g.id}`, { action: "backIn", termsVersion: g.joinTermsVersion })} className={answer("primary")}>
                  {t("games.rollCall.backIn")}
                </button>
              </>
            )}
            {!started(g) && !g.mine?.toConfirm && g.mine?.status !== "left" && (
              <button onClick={() => void reviewLeave(g)} disabled={leaving !== null} className={answer("secondary")}>
                {g.mine?.status === "invited"
                  ? g.rollCall
                    ? t("games.rollCall.imOut")
                    : t("games.declineInvite")
                  : g.mine?.status === "offered"
                    ? t("games.letGo")
                    : g.mine?.status === "requested" || g.mine?.status === "waitlisted"
                      ? t("games.withdraw")
                      : t("games.leave")}
              </button>
            )}
          </span>
          {!started(g) && <PlayerMove t={t} g={g} act={act} leave={(x) => void reviewLeave(x)} />}
          {g.mine?.friend && <FriendLine t={t} g={g} act={act} ask={ask} />}
          {/* Block and report: apart from the answers, under More. */}
          <div className="basis-full">
            <SafetyButtons t={t} userId={g.hostId} gameId={g.id} done={say} />
          </div>
          {/* Extras for themselves, paid by them on their own receipt; the host's booking is not changed (components/AddExtras.tsx). */}
          {!started(g) && g.mine?.status === "accepted" && (
            <div className="basis-full">
              <AddExtras source={{ gameId: g.id }} player />
            </div>
          )}
        </div>
  );
  return (
    <section className="space-y-3 rounded-xl border border-brand-200 bg-brand-50/50 p-4">
      <h2 className="font-semibold text-brand-900">{t("games.mineTitle")}</h2>
      {mine.noShows > 0 && (
        <p className="text-sm text-amber-800">{t("games.noShowWarning", { n: mine.noShows, max: mine.maxNoShows })}</p>
      )}
      {(mine.marks ?? []).length > 0 && <MyMarks t={t} marks={mine.marks} act={act} max={mine.maxNoShows} />}
      {upcoming.filter((g) => !folded(g)).map(hostedCard)}
      {upcoming.some(folded) && (
        <div className="space-y-1" data-testid="later-dates">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t("games.glance.later")}</h3>
          {upcoming.filter(folded).map((g) =>
            opened.has(g.id) ? (
              hostedCard(g)
            ) : (
              <button
                key={g.id}
                onClick={() => setOpened((o) => new Set(o).add(g.id))}
                aria-expanded={false}
                className="flex w-full items-center justify-between rounded-lg bg-white px-3 py-2 text-left text-sm shadow-sm hover:ring-1 hover:ring-brand-300"
                data-testid={`hosted-line-${g.id}`}
              >
                <span>
                  {t("games.glance.line", { when: `${shortDate(g.date, t.locale, true)} ${formatHour(g.startHour, t.locale)}`, in: gamePlaces(g).playing, spots: gamePlaces(g).of })}
                  {g.status === "cancelled" && ` · ${t("games.cancelled")}`}
                </span>
                <span aria-hidden="true" className="text-slate-500">›</span>
              </button>
            )
          )}
        </div>
      )}
      {playingNow.map(playingCard)}
      {past.length + playedPast.length > 0 && (
        <div className="space-y-2">
          <button onClick={() => setShowPast((on) => !on)} aria-expanded={showPast} className="text-xs font-medium text-brand-700 underline" data-testid="past-games">
            {showPast ? t("games.glance.hidePast") : t.plural("games.glance.showPast", past.length + playedPast.length)}
          </button>
          {showPast && past.map(hostedCard)}
          {showPast && playedPast.map(playingCard)}
        </div>
      )}
      {confirmDialog}
      {askDialog}
    </section>
  );
}

/**
 * The no-show marks a host made against this player that count, or wait for a review (lib/no-show-marks.ts, ADR 0072): where each counts,
 * the reason the host gave, and a way to say it is wrong. An answered mark does not count until a manager has looked at it.
 */
function MyMarks({ t, marks, act, max }: { t: T; marks: MyMark[]; act: (url: string, body: object, done?: string) => Promise<void>; max: number }) {
  const [answering, setAnswering] = useState<number | null>(null);
  const [text, setText] = useState("");
  return (
    <div className="space-y-2 rounded-lg bg-white p-3 text-sm shadow-sm" data-testid="my-marks">
      <h3 className="font-semibold text-amber-900">{t("ppl.marks.title")}</h3>
      <p className="text-xs text-slate-600">{t("ppl.marks.intro", { days: 90, max })}</p>
      <ul className="space-y-2">
        {marks.map((m) => (
          <li key={m.playerId} className="rounded-md border border-slate-200 px-2 py-1.5" data-testid={`my-mark-${m.playerId}`}>
            <div className="font-medium">
              {t("ppl.marks.line", { venue: m.venueName, when: `${m.date} ${formatHour(m.startHour, t.locale)}`, host: m.hostName })}
            </div>
            <div>{m.reason ? t("ppl.marks.reason", { reason: m.reason }) : t("ppl.marks.noReason")}</div>
            <div className="text-xs text-slate-600">
              {t(`ppl.marks.scope.${m.scope}`, { venue: m.venueName })} · {t(`ppl.marks.state.${m.status === "disputed" || m.status === "upheld" ? m.status : "in_force"}`)}
            </div>
            {m.answer && <div className="text-xs">{t("ppl.marks.yourAnswer", { answer: m.answer })}</div>}
            {m.canAnswer &&
              (answering === m.playerId ? (
                <div className="mt-1 space-y-1">
                  <label className="block text-xs text-slate-600">
                    {t("ppl.marks.answerLabel")}
                    <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={500} rows={2} className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1 text-sm" />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      void act("/api/my/no-show-marks", { playerId: m.playerId, answer: text }, t("ppl.marks.sent"));
                      setAnswering(null);
                      setText("");
                    }}
                    className={`${buttonClass({ variant: "primary", size: "lg" })} sm:min-h-9 sm:px-3 sm:text-sm`}
                  >
                    {t("ppl.marks.send")}
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => setAnswering(m.playerId)} className="mt-1 rounded-md border border-slate-300 px-2 py-0.5 text-xs font-medium hover:border-brand-500">
                  {t("ppl.marks.answer")}
                </button>
              ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The community groups the signed-in player is in: those a roll call can go to (lib/roll-call.ts). */
function useMyGroups(): { id: number; name: string }[] {
  const [groups, setGroups] = useState<{ id: number; name: string }[]>([]);
  useEffect(() => {
    // Read by the person's own membership, never sifted from the first page of every public group (B119).
    fetch("/api/groups?mine=1", { cache: "no-store" })
      .then((r) => (r.ok ? readJson(r) : { groups: [] }))
      .then((d) =>
        setGroups(
          ((d.groups ?? []) as { id: number; name: string; status: string; mine?: { status: string } | null }[])
            .filter((x) => x.status === "active" && x.mine?.status === "member")
            .map((x) => ({ id: x.id, name: x.name }))
        )
      )
      .catch(() => {});
  }, []);
  return groups;
}

/**
 * A hosted game at a glance, from its players' own rows: how many are in (the host included, as the card's line says),
 * and where the game has a share, how many of the others have paid it and what is still to pay (those in less those
 * paid, times the share). Paid to the venue, towards the booking: the host is not collecting it.
 */
function Glance({ t, g }: { t: T; g: OpenGame }) {
  const players = g.players ?? [];
  const inGame = players.filter((p: GamePlayer) => p.status === "accepted");
  const count = players.length > 0 ? inGame.length : g.joined;
  const paid = inGame.filter((p: GamePlayer) => p.paid).length;
  const owed = Math.max(count - paid, 0) * g.share;
  // Counted as the card's other line counts them, the host included, so the two never read as two numbers (B290);
  // only the others pay a share, so only theirs are counted as paid.
  const all = { in: count + 1 };
  return (
    <p className="mt-1 text-xs font-medium text-slate-700" data-testid={`glance-${g.id}`}>
      {g.share <= 0
        ? t("games.glance.in", all)
        : g.courtPaid
          ? t("games.glance.courtPaid", all)
        : owed > 0
          ? t("games.glance.inPaidOwed", { ...all, paid, owed: owed.toFixed(2) })
          : t("games.glance.inPaid", { ...all, paid })}
    </p>
  );
}

/** Live counts from the existing game, not from invitations or pending requests. */
function RecruitmentSummary({ t, g, act }: { t: T; g: OpenGame; act: (url: string, body: object, done?: string) => Promise<void> }) {
  const [checking, setChecking] = useState(false);
  const confirmed = (g.players ?? []).filter(p => p.status === "accepted" && !p.toConfirm);
  const paid = confirmed.filter(p => p.paid).length;
  const places = gamePlaces(g);
  const requested = (g.players ?? []).filter((p) => p.status === "requested").length;
  return (
    <div className="mt-3 space-y-2 rounded-lg border border-brand-200 bg-brand-50 p-3" data-testid="recruitment-summary">
      <p className="font-semibold">{places.full ? t("games.noOpenPlaces") : t.plural("games.spotsLeft", places.left)}</p>
      <p className="text-sm">{t("games.card.players", { in: places.playing, of: places.of })}</p>
      <div role="meter" aria-label={t("games.recruitment")} aria-valuemin={0} aria-valuemax={places.of} aria-valuenow={Math.min(places.of, places.playing)} className="h-2 overflow-hidden rounded-full bg-white">
        <div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.min(100, places.playing / places.of * 100)}%` }} />
      </div>
      {g.held > 0 && <p className="text-xs">{t("games.heldCount", { n: g.held })}</p>}
      {requested > 0 && <p className="font-medium text-sm">{t("games.pendingCount", { n: requested })}</p>}
      {g.waiting > 0 && <p className="text-xs">{t("games.waitingCount", { n: g.waiting })}</p>}
      {g.spots > 0 && !g.overCap && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">{t("games.checkMinimum")}</summary>
          {g.recruitmentTargets && <p className="mt-2 text-xs font-medium">{t("games.savedMinimums", { players: g.recruitmentTargets.minimumPlayers, paid: g.recruitmentTargets.minimumPaid })}</p>}
          <form key={`${g.id}:${g.recruitmentTargets?.minimumPlayers ?? "none"}:${g.recruitmentTargets?.minimumPaid ?? "none"}`} className="mt-2 space-y-2" onSubmit={async event => {
            event.preventDefault();
            if (checking) return;
            const fields = new FormData(event.currentTarget);
            const submitter = (event.nativeEvent as SubmitEvent).submitter;
            const saveOnly = !(submitter instanceof HTMLButtonElement && submitter.value === "close");
            setChecking(true);
            try {
              await act(`/api/games/${g.id}`, {
                action: saveOnly ? "saveRecruitmentTargets" : "closeIfReady",
                minimumPlayers: Number(fields.get("players")),
                minimumPaid: Number(fields.get("paid") ?? 0),
              }, t(saveOnly ? "games.minimumsSaved" : "games.closed"));
            } finally {
              setChecking(false);
            }
          }}>
            <p>{t("games.readyCount", { n: 1 + confirmed.length, paid })}</p>
            <p className="text-xs">{t("games.minimumHelp")}</p>
            <label className="flex flex-wrap items-center justify-between gap-2">
              {t("games.minimumPlayers")}
              <input required type="number" name="players" min={2} max={places.of} defaultValue={g.recruitmentTargets?.minimumPlayers ?? places.of} className="w-20 rounded border p-2" />
            </label>
            {(g.share > 0 || (g.recruitmentTargets?.minimumPaid ?? 0) > 0) && (
              <label className="flex flex-wrap items-center justify-between gap-2">
                {t("games.minimumPaid")}
                <input required type="number" name="paid" min={0} max={g.spots} defaultValue={g.recruitmentTargets?.minimumPaid ?? 0} className="w-20 rounded border p-2" />
              </label>
            )}
            <p className="text-xs">{t("games.minimumsAdvisory")}</p>
            <div className="flex flex-wrap gap-2">
              <button type="submit" value="save" disabled={checking} className="rounded border border-brand-500 bg-white px-3 py-2 font-medium">{t("games.saveMinimums")}</button>
              <button type="submit" value="close" disabled={checking} className="rounded border border-brand-500 bg-white px-3 py-2 font-medium">{t("games.checkAndClose")}</button>
              {g.recruitmentTargets && <button type="button" disabled={checking} className="rounded border border-slate-300 bg-white px-3 py-2" onClick={async () => {
                if (checking) return;
                setChecking(true);
                try {
                  await act(`/api/games/${g.id}`, { action: "saveRecruitmentTargets", minimumPlayers: null, minimumPaid: null }, t("games.minimumsCleared"));
                } finally { setChecking(false); }
              }}>{t("games.clearMinimums")}</button>}
            </div>
          </form>
        </details>
      )}
    </div>
  );
}

/**
 * A roll call, for its host: who said they are in, who said out, who has not answered and who waits; or, for a weekly
 * game's date still to come, when it goes. Counts people once each, from the players' own rows. Once it has gone, the
 * host can post it to the group's WhatsApp: the game's own address, which opens it only for those it invited (a
 * member's card, to answer from), plus where to ask to join a public group.
 */
function RollCallSummary({ t, g, canShare, act }: { t: T; g: OpenGame; canShare: boolean; act: (url: string, body: object, done?: string) => Promise<void> }) {
  const rc = g.rollCall!;
  if (!rc.sentAt) return <p className="mt-1 text-slate-600" data-testid="roll-call">{t("games.rollCall.notYet", { group: rc.groupName, days: ROLL_CALL_DAYS })}</p>;
  const players = g.players ?? [];
  const count = (s: string) => players.filter((p: GamePlayer) => p.status === s && (s !== "left" || p.invited)).length;
  return (
    <>
      <p className="mt-1 text-slate-700" data-testid="roll-call">
        {t("games.rollCall.summary", { group: rc.groupName, in: count("accepted"), out: count("left"), none: count("invited") })}
        {count("waitlisted") > 0 && ` · ${t("games.waitingCount", { n: count("waitlisted") })}`}
      </p>
      {/* Once a game, those who have not answered are reminded by email (lib/roll-call.ts nudgeRollCall). */}
      {rc.nudgedAt ? (
        <p className="mt-1 text-xs text-slate-600" data-testid="roll-call-nudged">
          {t("games.nudge.at", { time: momentText(rc.nudgedAt, g.timeZone, t.locale) })}
        </p>
      ) : (
        canShare &&
        count("invited") > 0 && (
          <button
            onClick={() => void act(`/api/games/${g.id}`, { action: "nudge" }, t.plural("games.nudge.done", count("invited")))}
            className="mt-1 rounded-md border border-slate-300 px-2 py-0.5 text-xs font-medium hover:border-brand-500"
            data-testid="roll-call-nudge"
          >
            {t.plural("games.nudge.button", count("invited"))}
          </button>
        )
      )}
      {canShare && (
        <p className="mt-1 text-xs text-slate-600">
          <WhatsAppShare
            text={rollCallMessage(t, g)}
            label={t("games.rollCall.share")}
            className="font-medium text-brand-700 underline"
            testId="roll-call-share"
          />{" "}
          · {t("games.rollCall.shareNote")}
        </p>
      )}
    </>
  );
}

/**
 * What a roll call says on WhatsApp, in the host's language: the game, how many are in and how many places are left (a
 * count, never a name: a group can hold minors), and where to answer (and to join a public group).
 */
function rollCallMessage(t: T, g: OpenGame): string {
  const rc = g.rollCall!;
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const when = `${shortDate(g.date, t.locale, true)}, ${formatHour(g.startHour, t.locale)}–${formatHour(g.endHour, t.locale)}`;
  const lines = [
    t("games.rollCall.shareText", { group: rc.groupName, when, venue: `${g.venueName} (${g.courtName})`, link: `${origin}/games?game=${g.id}` }),
    t.plural("games.rollCall.tally", Math.max(g.spots - g.joined - g.held, 0), { in: g.joined }),
  ];
  if (rc.groupPublic) lines.push(t("games.rollCall.shareJoin", { link: `${origin}/games/groups/${rc.groupId}` }));
  return lines.join("\n\n");
}

/** A weekly game as its host's page has it (lib/game-series.ts Series). */
type WeeklyGame = {
  id: number;
  title: string | null;
  group: { id: number; name: string } | null;
  games: OpenGame[];
  next?: { date: string; weeks: number; link: string | null; from: string | null } | null;
  carryOn?: string | null;
};
type WeeklyBooking = { code: string; seriesCode: string; date: string; dates: number; venueName: string; courtName: string; startHour: number };

/**
 * Keeping a weekly game going past its weekly booking (lib/game-series.ts carryOn): *Book the next N weeks* opens the
 * venue page with the same court and time chosen, from the week after its last date, for as many weeks as the venue
 * lets one booking run (or says when that can be booked); a weekly booking of the host's not yet any weekly game's is
 * then carried on into it, the one at the same court and time chosen first, its settings and group kept.
 */
function CarryOn({ t, series, bookings, act }: { t: T; series: WeeklyGame; bookings: WeeklyBooking[]; act: (url: string, body: object, done?: string) => Promise<void> }) {
  const [code, setCode] = useState(series.carryOn ?? "");
  const chosen = bookings.some((b) => b.code === code) ? code : (series.carryOn ?? bookings[0]?.code ?? "");
  const next = series.next;
  return (
    <div className="flex w-full flex-wrap items-center gap-2 text-xs" data-testid={`carry-on-${series.id}`}>
      {next && !series.carryOn && (
        next.link ? (
          <Link href={next.link} className="rounded-md border border-brand-300 px-2 py-0.5 font-semibold text-brand-700 hover:bg-brand-50" data-testid={`book-next-${series.id}`}>
            {t("games.carry.next", { weeks: next.weeks })}
          </Link>
        ) : (
          next.from && <span className="text-slate-600">{t("games.carry.from", { date: shortDate(next.date, t.locale, true), from: shortDate(next.from, t.locale, true) })}</span>
        )
      )}
      {bookings.length > 0 && (
        <>
          <label className="flex items-center gap-1 text-slate-600">
            {t("games.carry.label")}
            <select value={chosen} onChange={(e) => setCode(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-xs" data-testid={`carry-on-booking-${series.id}`}>
              {bookings.map((b) => (
                <option key={b.code} value={b.code}>
                  {t("games.carry.option", { venue: b.venueName, court: b.courtName, date: shortDate(b.date, t.locale, true), time: formatHour(b.startHour, t.locale), n: b.dates })}
                </option>
              ))}
            </select>
          </label>
          <button
            onClick={() => void act(`/api/games/series/${series.id}`, { action: "carryOn", bookingCode: chosen }, t("games.carry.done"))}
            className="rounded-md bg-brand-600 px-2 py-1 font-semibold text-white hover:bg-brand-700"
          >
            {t("games.carry.button")}
          </button>
        </>
      )}
    </div>
  );
}

/** For a weekly game's host: the group each week's roll call goes to, or none. */
function WeeklyGroup({
  t,
  series,
  act,
}: {
  t: T;
  series: { id: number; group: { id: number; name: string } | null };
  act: (url: string, body: object, done?: string) => Promise<void>;
}) {
  const groups = useMyGroups();
  if (groups.length === 0 && !series.group) return null;
  return (
    <label className="flex items-center gap-2 text-xs text-slate-600">
      {t("games.rollCall.groupWeekly")}
      <select
        value={series.group?.id ?? ""}
        onChange={(e) =>
          void act(`/api/games/series/${series.id}`, { action: "group", groupId: e.target.value ? Number(e.target.value) : null }, t("games.rollCall.groupSaved"))
        }
        className="rounded-md border border-slate-300 px-2 py-1 text-xs"
        data-testid={`weekly-group-${series.id}`}
      >
        <option value="">{t("games.rollCall.noGroup")}</option>
        {series.group && !groups.some((x) => x.id === series.group!.id) && <option value={series.group.id}>{series.group.name}</option>}
        {groups.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Open one of your own upcoming bookings to other players. */
function OpenOne({
  t,
  act,
  hosted,
  sport = "",
}: {
  t: T;
  act: (url: string, body: object, done?: Done) => Promise<void>;
  hosted: string[];
  /** The sport the list shows, for "Book a court to host". */
  sport?: Sport | "";
}) {
  const [bookings, setBookings] = useState<MyBooking[]>([]);
  const [bookingLoading, setBookingLoading] = useState(true);
  const [bookingFailed, setBookingFailed] = useState(false);
  const [bookingRetry, setBookingRetry] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const [planBooking, setPlanBooking] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [spots, setSpots] = useState(1);
  const [level, setLevel] = useState<Level | "">("");
  const [share, setShare] = useState("");
  const [autoAccept, setAutoAccept] = useState(false);
  const [note, setNote] = useState("");
  const [whoCan, setWhoCan] = useState<Who>("anyone");
  const [visibility, setVisibility] = useState<"public" | "private">("public");
  const [waitlist, setWaitlist] = useState(true);
  const [intensity, setIntensity] = useState<Intensity>("any");
  const [adultsOnly, setAdultsOnly] = useState(false);
  // Every week or this date only; null until chosen, when a weekly booking starts on every week (B288).
  const [weeklyChoice, setWeekly] = useState<boolean | null>(null);
  // Its title, format and what to bring (lib/game-details.ts): each optional, the choices the booking's activity offers.
  const [title, setTitle] = useState("");
  const [format, setFormat] = useState<GameFormat | "">("");
  const [kit, setKit] = useState<GameKit[]>([]);
  // Organised again from an old game (`?again=ID`, carried from *Organise again* through the booking): its settings, filled
  // in once, and whether to invite its players again, which stays off until the host ticks it.
  const [again, setAgain] = useState<AgainSettings | null>(null);
  const [inviteAgain, setInviteAgain] = useState(false);
  // The group whose members are each invited and answer in or out (lib/roll-call.ts); "" none.
  const [groupId, setGroupId] = useState("");
  const groups = useMyGroups();
  // Come from a group's *Organise a group game* (`?group=ID`, B298): chosen once the player's own groups say it is theirs.
  const wantedGroup = useRef<string | null>(null);
  useEffect(() => {
    const wanted = wantedGroup.current;
    if (wanted && groups.some((x) => String(x.id) === wanted)) {
      setGroupId(wanted);
      wantedGroup.current = null;
    }
  }, [groups]);
  // The codes of the bookings a game can be opened on now, by the server's own rules (lib/games.ts hostableBookings):
  // a booking split with friends, held until paid or looking for an opponent is not offered. Null until known.
  const [hostable, setHostable] = useState<string[] | null>(null);
  const [refused, setRefused] = useState<NotHostable[]>([]);

  useEffect(() => {
    let active = true;
    setBookingLoading(true);
    setBookingFailed(false);
    setHostable(null);
    void Promise.all([
      fetch("/api/my/bookings", { cache: "no-store" }),
      fetch("/api/games/hostable", { cache: "no-store" }),
    ]).then(async ([booked, eligible]) => {
      if (!booked.ok || !eligible.ok) throw new Error("Booking availability unavailable");
      const [b, e] = await Promise.all([readJson(booked), readJson(eligible)]);
      if (!Array.isArray(b?.bookings) || !Array.isArray(e?.codes)) throw new Error("Invalid booking availability");
      if (!active) return;
      setBookings(b.bookings);
      setHostable(e.codes);
      setRefused(Array.isArray(e.notHostable) ? e.notHostable : []);
    }).catch(() => {
      if (active) setBookingFailed(true);
    }).finally(() => {
      if (active) setBookingLoading(false);
    });
    return () => { active = false; };
  }, [bookingRetry]);

  useEffect(() => {
    // Come from a booking ("find players or invite your group"), or from "Host a game": that booking chosen, and the form in view.
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const named = params.get("booking");
    if (named) setCode(named.toUpperCase());
    const group = params.get("group");
    if (group && /^[1-9][0-9]{0,9}$/.test(group)) wantedGroup.current = group;
    if (named && params.get("groupPlan") === "1") {
      setPlanBooking(named.toUpperCase());
      setVisibility("private");
      setShare("0");
    }
    // Organising an old game again: its settings, never its share, players, invitations or results (lib/games.ts againSettings).
    const againId = Number(new URLSearchParams(window.location.search).get("again"));
    if (Number.isInteger(againId) && againId > 0)
      fetch(`/api/games/${againId}/again?prefill=1`, { cache: "no-store" })
        .then((r) => (r.ok ? readJson(r) : null))
        .then((d) => {
          const was = d?.settings as AgainSettings | undefined;
          if (!active || !was) return;
          setAgain(was);
          setSpots(was.spots);
          setLevel(was.level ?? "");
          setIntensity(was.intensity);
          setAutoAccept(was.autoAccept);
          setWaitlist(was.waitlist);
          setVisibility(was.visibility);
          setWhoCan(was.who);
          setAdultsOnly(was.adultsOnly);
          setNote(was.note ?? "");
          setTitle(was.title ?? "");
          setFormat(was.format ?? "");
          setKit(was.equipment);
        })
        .catch(() => {});
    return () => { active = false; };
  }, []);

  const upcoming = rankHostBookings(bookings, hostable ?? [], hosted, sport, new Date())
    .filter((b) => planBooking === null || b.code.toUpperCase() === planBooking);
  const recommended = upcoming.find((b) => !sport || b.sport === sport);
  // An explicit booking wins over a sport preference, but never falls back.
  // A different sport is an alternative, not an implicit substitute.
  const chosen = code ? upcoming.find((b) => b.code.toUpperCase() === code.toUpperCase()) : planBooking === null ? recommended : undefined;
  const recommendation = !code && chosen !== undefined;
  const weekly = weeklyChoice ?? Boolean(chosen?.seriesCode);
  const otherSportOnly = !code && !chosen && upcoming.length > 0 && Boolean(sport);
  const bookingLabel = (b: MyBooking) => `${sportLabel(t, b.sport)} · ${b.venueName}, ${b.courtName} · ${shortDate(b.date, t.locale, true)} ${formatHour(b.startHour, t.locale)}–${formatHour(b.endHour, t.locale)}`;
  function pickBooking(next: string) {
    if (next === chosen?.code) return;
    setCode(next);
    // Never silently carry a custom charge or weekly scope to a different booking.
    setShare(planBooking !== null ? "0" : "");
    setWeekly(null);
    setInviteAgain(false);
    setGroupId("");
  }
  // A booking already paid in full takes no shares (B113): the game is free to join, and the form says so.
  const courtPaid = chosen?.paymentStatus === "paid";
  // Never more places than this booking takes (B114, B151), whatever the old game had.
  const spotsSent = chosen?.mostSpots ? Math.min(spots, chosen.mostSpots) : spots;
  // Explain and send the same share, using the actual capped number of players.
  const suggested = chosen && !courtPaid ? Math.ceil((chosen.totalPrice / (spotsSent + 1)) * 2) / 2 : 0;
  // The formats and kit the booking's activity offers; one chosen for another activity is not sent.
  const formats = chosen ? gameFormatsFor(chosen.sport) : [];
  const kits = chosen ? gameKitFor(chosen.sport) : [];
  const formatSent = format && formats.includes(format) ? format : null;
  /** A format chosen sets *Players wanted* from how many play it (lib/game-details.ts FORMAT_PLAYERS; B288); the host may change it after. */
  function pickFormat(next: GameFormat | "") {
    setFormat(next);
    const wanted = playersWantedFor(next, chosen?.mostSpots);
    if (wanted !== null) setSpots(wanted);
  }
  const kitSent = kit.filter((k) => kits.includes(k));
  const weeklyGame = Boolean(weekly && chosen?.seriesCode);
  const invitingAgain = again !== null && again.players > 0 && inviteAgain;
  /**
   * What opening says, as it will happen (B291): a weekly game's group is invited to each date ROLL_CALL_DAYS before
   * it (lib/roll-call.ts), the first at once only where it is that near; a one-off game's group is invited now.
   */
  const openedText = (answer: Record<string, unknown>) => {
    if (weeklyGame && groupId) {
      const games = (answer.series as { games?: { date: string }[] } | undefined)?.games ?? [];
      const first = games.map((x) => x.date).sort()[0] ?? chosen?.date ?? "";
      const now = first !== "" && first <= addDays(todayISO(), ROLL_CALL_DAYS);
      return `${t("games.weeklyStarted")} ${t(now ? "games.rollCall.weeklyOpenedNow" : "games.rollCall.weeklyOpened", { days: ROLL_CALL_DAYS })}`;
    }
    if (weeklyGame) return t("games.weeklyStarted");
    if (groupId) return t("games.rollCall.opened");
    return t(visibility === "private" ? "games.openedPrivate" : "games.opened");
  };
  const input = "rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-500 focus:outline-none";

  return (
    <section id="open-game" className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5" data-testid="open-game">
      <h2 className="font-semibold">{t("games.openTitle")}</h2>
      {bookingLoading ? (
        <p role="status" className="mt-2 text-sm text-slate-600">{t("classes.loading")}</p>
      ) : bookingFailed ? (
        <div className="mt-2 space-y-2" data-testid="host-bookings-error">
          <p role="alert" className="text-sm text-slate-600">{t("err.SITE_BUSY")}</p>
          <button type="button" onClick={() => setBookingRetry((n) => n + 1)} className="text-brand-700 underline">{t("error.retry")}</button>
        </div>
      ) : code && !chosen ? (
        <div className="mt-2 space-y-2" data-testid="named-booking-unavailable">
          <p role="status" className="text-sm text-slate-600">{t("poll.hostUnavailable")}</p>
          <Link href="/my-booking" className="block text-sm text-brand-700 underline">{t("nav.myBooking")}</Link>
          {planBooking === null && <Link href="/games/host" className="block text-sm text-brand-700 underline">{t("games.host")}</Link>}
        </div>
      ) : otherSportOnly ? (
        <div className="mt-3 space-y-3 text-sm" data-testid="host-other-sports">
          <p>{t("games.host.noMatchingSport", { sport: sportLabel(t, sport) })}</p>
          <Link href={`/search?${new URLSearchParams({ sport, host: "1" })}`} className={buttonClass({ variant: "primary", size: "lg" })}>{t("games.host.bookSport", { sport: sportLabel(t, sport) })}</Link>
          <label className="flex flex-col gap-1">
            {t("games.host.otherBooking")}
            <select value="" onChange={(e) => pickBooking(e.target.value)} className={input}>
              <option value="" disabled>{t("games.host.chooseBooking")}</option>
              {upcoming.map((b) => <option key={b.code} value={b.code}>{bookingLabel(b)}</option>)}
            </select>
          </label>
        </div>
      ) : !chosen ? (
        <NoBookingToHost t={t} sport={sport} bookings={bookings} refused={refused} />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!chosen || submitLock.current) return;
            submitLock.current = true;
            setSubmitting(true);
            void act(
              weekly && chosen?.seriesCode ? "/api/games/series" : "/api/games",
              {
                bookingCode: chosen.code,
                spots: spotsSent,
                level: level || null,
                share: courtPaid ? 0 : share === "" ? suggested : Number(share),
                autoAccept,
                note,
                who: whoCan,
                visibility,
                waitlist,
                intensity,
                adultsOnly,
                // Each only where said, so a game that says none of them is sent as before.
                ...(title.trim() ? { title: title.trim() } : {}),
                ...(formatSent ? { format: formatSent } : {}),
                ...(kitSent.length > 0 ? { equipment: kitSent } : {}),
                ...(groupId ? { groupId: Number(groupId) } : {}),
                ...(invitingAgain ? { inviteFrom: again!.gameId } : {}),
              },
              (answer) => {
                const opened = openedText(answer);
                return invitingAgain && typeof answer.invited === "number" ? `${opened} ${t.plural("games.again.invited", answer.invited)}` : opened;
              }
            ).finally(() => { submitLock.current = false; setSubmitting(false); });
          }}
          className="mt-3 flex flex-wrap items-end gap-3 text-sm"
        >
          {planBooking !== null && <p role="status" className="basis-full text-sm text-slate-600">{t("poll.hostDefaults")}</p>}
          {again && (
            <p role="status" className="basis-full rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-900" data-testid="organise-again-filled">
              {t("games.again.filled", { date: shortDate(again.date, t.locale, true), venue: again.venueName })}
            </p>
          )}
          <div className="basis-full min-w-0 space-y-2 rounded-lg border border-line bg-canvas p-3" data-testid="host-selected-booking">
            <p className="text-xs font-medium text-fg-muted">{t(recommendation ? "games.host.recommendedBooking" : "games.host.selectedBooking")}</p>
            <p className="font-semibold text-fg">{sportLabel(t, chosen.sport)} · {chosen.venueName}</p>
            <p className="text-sm text-fg-muted">{chosen.courtName} · {shortDate(chosen.date, t.locale, true)} · {formatHour(chosen.startHour, t.locale)}–{formatHour(chosen.endHour, t.locale)}</p>
            {recommendation && <p className="text-xs text-fg-muted">{sport ? t("games.host.matchingSoonest", { sport: sportLabel(t, sport) }) : t("games.host.soonest")}</p>}
          </div>
          {/* Keep a native, accessible selector, but don't make a single choice look editable. */}
          <label className={`flex basis-full min-w-0 max-w-full flex-col text-xs text-slate-500 ${upcoming.length === 1 ? "sr-only" : ""}`}>
            {t("games.booking")}
            <select value={chosen.code} onChange={(e) => pickBooking(e.target.value)} disabled={submitting || upcoming.length === 1} className={`max-w-full ${input}`}>
              {upcoming.map((b) => (
                <option key={b.code} value={b.code}>{bookingLabel(b)}</option>
              ))}
            </select>
          </label>
          <label className="flex basis-full flex-col text-xs text-slate-500 sm:basis-auto">
            {t("games.titleField")}
            <input
              value={title}
              maxLength={GAME_TITLE_MAX}
              placeholder={t("games.titlePlaceholder")}
              onChange={(e) => setTitle(e.target.value)}
              className={`sm:w-72 ${input}`}
              name="title"
            />
          </label>
          {/* A weekly booking: every week, or this date only, in view since it is ticked for the host (B288). */}
          {chosen?.seriesCode && (
            <fieldset className="flex basis-full flex-wrap gap-x-4 gap-y-1 text-slate-700" data-testid="host-weekly">
              <legend className="sr-only">{t("games.weeklyChoice")}</legend>
              <label className="flex min-h-9 pointer-coarse:min-h-11 items-center gap-1.5">
                <input type="radio" checked={weekly} onChange={() => setWeekly(true)} name="weekly" />
                {t("games.weekly")}
              </label>
              <label className="flex min-h-9 pointer-coarse:min-h-11 items-center gap-1.5">
                <input type="radio" checked={!weekly} onChange={() => setWeekly(false)} name="weekly" value="once" />
                {t("games.weeklyOnce")}
              </label>
            </fieldset>
          )}
          {/* The format and the level in view, beside the places: the format sets how many are wanted (B288). */}
          {formats.length > 0 && (
            <label className="flex flex-col text-xs text-slate-500">
              {t("games.format")}
              <select value={formatSent ?? ""} onChange={(e) => pickFormat(e.target.value as GameFormat | "")} className={input} name="format">
                <option value="">{t("games.format.none")}</option>
                {formats.map((f) => (
                  <option key={f} value={f}>
                    {t(`games.format.${f}`)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col text-xs text-slate-500">
            {t("games.spots")}
            <input type="number" min={1} max={chosen?.mostSpots ?? 10} value={spotsSent} onChange={(e) => setSpots(Number(e.target.value))} className={`w-20 ${input}`} />
          </label>
          <div className="flex max-w-xs flex-col gap-1">
            <label className="flex flex-col text-xs text-slate-500">
              {t("games.levelWanted")}
              <select value={level} onChange={(e) => setLevel(e.target.value as Level | "")} className={input}>
                <option value="">{t("games.allLevels")}</option>
                {LEVELS.map((l) => (
                  <option key={l} value={l} title={t(levelHintPhrase(l, chosen?.sport))}>
                    {levelLabel(t, l)}
                  </option>
                ))}
              </select>
            </label>
            <LevelHint level={level} sport={chosen?.sport} />
          </div>
          <label className="flex flex-col text-xs text-slate-500">
            {t("games.shareEach")}
            <input
              type="number"
              min={0}
              step={0.5}
              placeholder={String(suggested)}
              value={courtPaid ? "0" : share}
              disabled={courtPaid}
              onChange={(e) => setShare(e.target.value)}
              className={`w-24 ${input}`}
            />
          </label>
          <label className="flex flex-col text-xs text-slate-500">
            {t("games.visibility")}
            <select value={visibility} onChange={(e) => setVisibility(e.target.value as "public" | "private")} className={input} name="visibility">
              <option value="public">{t("games.visibility.public")}</option>
              <option value="private">{t("games.visibility.private")}</option>
            </select>
          </label>
          <details className="basis-full rounded-lg border border-slate-200 p-3" data-testid="host-more-options" open={again ? true : undefined}>
            <summary className="cursor-pointer font-medium text-brand-700">{t("games.more")}</summary>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <label className="flex flex-col text-xs text-slate-500">
                {t("games.whoCanJoin")}
                <select value={whoCan} onChange={(e) => setWhoCan(e.target.value as Who)} className={input}>
                  {WHO.map((w) => (
                    <option key={w} value={w}>
                      {t(`who.${w}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col text-xs text-slate-500">
                {t("games.intensity")}
                <select value={intensity} onChange={(e) => setIntensity(e.target.value as Intensity)} className={input} name="intensity">
                  {(["any", "casual", "competitive"] as const).map((i) => (
                    <option key={i} value={i}>
                      {t(`games.intensity.${i}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-1.5 pb-2 text-slate-600">
                <input type="checkbox" checked={autoAccept} onChange={(e) => setAutoAccept(e.target.checked)} />
                {t("games.autoAccept")}
              </label>
              <label className="flex items-center gap-1.5 pb-2 text-slate-600">
                <input type="checkbox" checked={waitlist} onChange={(e) => setWaitlist(e.target.checked)} name="waitlist" />
                {t("games.keepWaitlist")}
              </label>
              <label className="flex items-center gap-1.5 pb-2 text-slate-600">
                <input type="checkbox" checked={adultsOnly} onChange={(e) => setAdultsOnly(e.target.checked)} name="adultsOnly" />
                {t("games.adultsOnlyOption")}
              </label>
              {groups.length > 0 && (
                <label className="flex flex-col text-xs text-slate-500">
                  {weekly && chosen?.seriesCode ? t("games.rollCall.groupWeekly") : t("games.rollCall.group")}
                  <select value={groupId} onChange={(e) => setGroupId(e.target.value)} className={input} name="groupId">
                    <option value="">{t("games.rollCall.noGroup")}</option>
                    {groups.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                  {groupId && (
                    <span className="mt-1 max-w-xs text-slate-600">
                      {weekly && chosen?.seriesCode ? t("games.rollCall.hintWeekly", { days: ROLL_CALL_DAYS }) : t("games.rollCall.hint")}
                    </span>
                  )}
                </label>
              )}
              <label className="flex min-w-0 flex-1 flex-col text-xs text-fg-muted">
                {t("games.note")}
                <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} className={`min-w-0 ${input}`} />
              </label>
              {kits.length > 0 && <KitChoice t={t} kits={kits} chosen={kitSent} onChange={setKit} open={kitSent.length > 0} />}
            </div>
          </details>
          {again && again.players > 0 && (
            <label className="flex basis-full items-start gap-1.5 text-slate-700" data-testid="organise-again-invite">
              <input type="checkbox" checked={inviteAgain} onChange={(e) => setInviteAgain(e.target.checked)} name="inviteAgain" className="mt-1" />
              <span>
                {t.plural("games.again.invite", again.players)}
                <span className="block text-xs text-slate-500">{t(weeklyGame ? "games.again.weeklyInviteHint" : "games.again.inviteHint")}</span>
              </span>
            </label>
          )}
          {chosen && <CostExplained t={t} total={chosen.totalPrice} spots={spotsSent} share={share === "" ? suggested : Number(share)} courtPaid={courtPaid} />}
          <button disabled={submitting} aria-busy={submitting} className="rounded-lg bg-brand-600 px-4 py-2 font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
            {invitingAgain ? t(weeklyGame ? "games.again.openWeeklyAndInvite" : "games.again.openAndInvite") : t("games.openIt")}
          </button>
        </form>
      )}
      {!bookingLoading && !bookingFailed && chosen && planBooking === null && (
        <Link className="mt-4 inline-block text-sm text-brand-700 underline" href={`/search?${new URLSearchParams({ ...(sport ? { sport } : {}), host: "1" })}`}>
          {t("games.host.book")}
        </Link>
      )}
    </section>
  );
}

/**
 * A game opened before B151 with more places than its booking's players (lib/games.ts `overCapOf`): said to its host, with
 * what it means (it takes nobody beyond the booking's players; nobody in it is taken out, nothing more is charged) and,
 * where nobody beyond them is in it, its places set to the booking's in one tap. The booking itself is never changed.
 */
function OverCap({ t, g, act }: { t: T; g: OpenGame; act: (url: string, body: object, done?: string) => Promise<void> }) {
  const over = g.overCap!;
  const most = Math.max(over.booked - 1, 0);
  return (
    <div role="note" className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid={`over-cap-${g.id}`}>
      <p>{t("games.overCap.line", { places: over.places, booked: over.booked })}</p>
      <p className="mt-1 text-xs">{t("games.overCap.more")}</p>
      {most >= 1 && over.inGame - 1 <= most && (
        <button
          onClick={() => void act(`/api/games/${g.id}`, { action: "fitToBooking" }, t("games.overCap.fitted"))}
          className="mt-2 inline-flex min-h-11 items-center rounded-md border border-amber-300 bg-white px-3 text-sm font-medium hover:border-amber-500 sm:min-h-8"
        >
          {t("games.overCap.fit", { most })}
        </button>
      )}
    </div>
  );
}

/**
 * What to bring, or what is there, for a game (lib/game-details.ts): the choices the activity offers, each a tick, folded
 * away until asked for (or already chosen), so a host who says nothing about kit sees one line.
 */
export function KitChoice({
  t,
  kits,
  chosen,
  onChange,
  open = false,
}: {
  t: T;
  kits: GameKit[];
  chosen: GameKit[];
  onChange: (next: GameKit[]) => void;
  /** Shown open: something is already chosen (filled in from an old game, or the game's own). */
  open?: boolean;
}) {
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (open) setShown(true);
  }, [open]);
  return (
    <details className="basis-full text-sm" open={shown} onToggle={(e) => setShown(e.currentTarget.open)} data-testid="game-kit">
      <summary className="inline-flex min-h-9 pointer-coarse:min-h-11 cursor-pointer items-center font-medium text-brand-700">
        {chosen.length > 0 ? t("games.kitChosen", { n: chosen.length }) : t("games.kit")}
      </summary>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {kits.map((k) => (
          <label key={k} className="flex min-h-9 pointer-coarse:min-h-11 items-center gap-1.5 text-slate-700">
            <input
              type="checkbox"
              checked={chosen.includes(k)}
              onChange={(e) => onChange(e.target.checked ? [...chosen, k] : chosen.filter((x) => x !== k))}
              name={`kit-${k}`}
            />
            {t(`games.kit.${k}`)}
          </label>
        ))}
      </div>
    </details>
  );
}
