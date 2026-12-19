/**
 * The parts of the Play hub around its listings (docs/features/matchmaking.md#play-the-hub): the hero with *Find a game*
 * and *Host a game*, the choice of activity, *Your play* for somebody signed in, and the sporting community's
 * shortcuts. Server components: no hooks, nothing that changes after the page is drawn.
 */
import { PLAYER_PAGE_TITLE, PLAYER_SECTION_TITLE, PLAYER_RECORD } from "@/components/ui/player-surface";
import Link from "next/link";
import { ActivityGlyph, Glyph, GlyphTile } from "@/components/Glyph";
import { sportLabel, type Phrase, type T } from "@/lib/i18n";
import { StatusPill } from "@/components/StatusPill";
import { formatMinute } from "@/lib/interval";
import type { CompetitionPlace, PlayDashboard, PlayItem } from "@/lib/play-dashboard";
import { shortDate } from "@/lib/region";
import { addDays } from "@/lib/time";
import { BookAgain } from "@/components/BookAgain";
import { PLAY_MODES, playHref, type PlayMode } from "./play-hub";

/** Where hosting starts: the focused form on /games/host for somebody signed in, else signing in first and coming back to it. */
export function hostHref(signedIn: boolean): string {
  return signedIn ? "/games/host" : `/login?next=${encodeURIComponent("/games/host")}`;
}

const button = (primary: boolean) =>
  `inline-flex min-h-11 items-center justify-center gap-1 rounded-xl px-4 text-sm font-semibold transition-colors motion-reduce:transition-none ${
    primary ? "bg-primary text-white hover:bg-primary-hover" : "border border-slate-300 bg-white text-slate-900 hover:border-brand-500"
  }`;

/**
 * A short welcome: nobody needs a group to play. Low on a phone, so the choice of activity and the first listings are
 * on the first screen.
 */
export function PlayHero({ t, signedIn, findHref }: { t: T; signedIn: boolean; findHref: string }) {
  return (
    <section className="flex items-center gap-4 rounded-2xl bg-field px-4 py-4 text-on-field sm:bg-court-lines sm:px-6 sm:py-6" data-testid="play-hero">
      <div className="min-w-0 flex-1">
        <h1 className={PLAYER_PAGE_TITLE}>{t(signedIn ? "journey.playTitle" : "play.hero.title")}</h1>
        <p className="mt-1 max-w-xl text-sm font-medium sm:text-base">{t(signedIn ? "journey.playBody" : "play.hero.body")}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href={findHref} className={button(true)}>
            {t("games.title")}
          </Link>
          <Link href={hostHref(signedIn)} className={button(false)}>
            <span aria-hidden="true">+</span> {t("games.host")}
          </Link>
        </div>
      </div>
      <div aria-hidden="true" className="hidden shrink-0 sm:block">
        <GlyphTile name="feature/games" tone="racket" size={72} className="shadow-sm" />
      </div>
    </section>
  );
}

const MODE: Record<PlayMode, { label: Phrase; glyph: string }> = {
  games: { label: "nav.games", glyph: "feature/games" },
  tournaments: { label: "nav.tournaments", glyph: "feature/tournaments" },
  leagues: { label: "nav.leagues", glyph: "feature/leagues" },
  ladders: { label: "cmp.nav.ladders", glyph: "feature/ladders" },
};

/**
 * The four activities as links (`?mode=`): two by two on a phone, in one row wider. The one shown is marked
 * `aria-current` and drawn raised, not by colour alone. A sport chosen in the address goes along; a default does not,
 * so each activity starts from its own default.
 */
export function PlayModes({ t, current, sport }: { t: T; current: PlayMode; sport?: string | null }) {
  return (
    <nav aria-label={t("play.modes.label")} data-testid="play-modes">
      <ul className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:grid-cols-4">
        {PLAY_MODES.map((m) => {
          const on = m === current;
          return (
            <li key={m}>
              <Link
                href={playHref(m, sport)}
                scroll={false}
                aria-current={on ? "page" : undefined}
                className={`flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors motion-reduce:transition-none ${
                  on ? "bg-white text-brand-800 shadow-sm ring-1 ring-brand-200" : "text-slate-600 hover:bg-white/70 hover:text-slate-900"
                }`}
              >
                <Glyph name={MODE[m].glyph} size="1.25em" />
                {t(MODE[m].label)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** How many of *Your play*'s items the hub shows: the next few, the rest a link away. */
export const YOUR_PLAY_SHOWN = 4;

function dayText(t: T, date: string, today: string): string {
  if (date === today) return t("search.today");
  if (date === addDays(today, 1)) return t("quick.tomorrow");
  return shortDate(date, t.locale, true);
}

/** A day and, where known, its time, in words: "Sat, 12 Dec at 7:00 PM"; never an ISO date. */
export function whenWords(t: T, date: string, minute: number | null, today: string): string {
  const day = dayText(t, date, today);
  return minute === null ? day : t("play.yours.at", { day, time: formatMinute(minute, t.locale) });
}

/** What an item's second line says: when it is ("at" its start), and by when to answer ("by" its deadline); and whose. */
function itemLine(t: T, item: PlayItem, today: string): string {
  return [
    item.date ? whenWords(t, item.date, item.startMin, today) : null,
    item.dueDate ? t("play.yours.by", { when: whenWords(t, item.dueDate, item.dueMin, today) }) : null,
    item.forName ? t("play.yours.for", { name: item.forName }) : null,
    item.bothSides ? t("ym.bothSides") : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function ItemRow({ t, item, today }: { t: T; item: PlayItem; today: string }) {
  const vars = item.newTime ? { ...item.vars, when: whenWords(t, item.newTime.date, item.newTime.startMin, today) } : item.vars;
  const line = itemLine(t, item, today);
  return (
    <li>
      <Link href={item.link} className="flex min-h-11 items-center gap-3 py-2 hover:text-brand-700">
        {item.sport && <ActivityGlyph sport={item.sport} size="1.25em" className="shrink-0" />}
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{t(item.label, vars)}</span>
          {line && <span className="block text-sm text-fg-muted">{line}</span>}
        </span>
        {item.attention && (
          <span className="shrink-0">
            <StatusPill tone="warning">{t("play.yours.answer")}</StatusPill>
          </span>
        )}
      </Link>
    </li>
  );
}

/** Where a place in a competition stands, and what comes next, in words. */
export function placeWords(t: T, place: CompetitionPlace): string {
  const day = (d: string) => shortDate(d, t.locale, true);
  switch (place.kind) {
    case "entered":
      return t("pcomp.entered", { date: day(place.closes) });
    case "waitlisted":
      return place.closes ? t("pcomp.waitlistedCloses", { date: day(place.closes) }) : t("pcomp.waitlisted");
    case "starts":
      return t("pcomp.starts", { date: day(place.on) });
    case "playing":
      return t("pcomp.playing", { date: day(place.ends) });
    case "season_starts":
      return t("pcomp.seasonStarts", { n: place.season, date: day(place.on) });
    case "in_box":
      return place.box === null ? t("pcomp.nextBox", { date: day(place.ends) }) : t("pcomp.inBox", { box: place.box, date: day(place.ends) });
    case "signed_up":
      return t("pcomp.signedUp");
    case "ranked":
      return [
        t("pcomp.ranked", { rank: place.rank, of: place.of }),
        place.frozenUntil ? t("pcomp.frozen", { date: day(place.frozenUntil) }) : place.canChallenge > 0 ? t.plural("pcomp.canChallenge", place.canChallenge) : null,
      ]
        .filter(Boolean)
        .join(" · ");
    case "on_ladder":
      return t("pcomp.onLadder");
    case "team_entered":
      return t("pcomp.teamEntered", { team: place.team, date: day(place.starts) });
    case "team_playing":
      return t("pcomp.teamPlaying", { team: place.team, date: day(place.ends) });
  }
}

/** The short chip for the viewer's own place, on a competition's card. */
export function placeChip(t: T, place: CompetitionPlace): string {
  if (place.kind === "ranked") return t("pcomp.chip.ranked", { rank: place.rank });
  if (place.kind === "waitlisted") return t("pcomp.waitlisted");
  if (place.kind === "entered" || place.kind === "starts" || place.kind === "team_entered") return t("pcomp.chip.entered");
  return t("pcomp.chip.in");
}

/**
 * *Your play*: what waits on a signed-in person, then what comes next (lib/play-dashboard.ts), what needs an answer
 * first; their places in competitions, each with where it stands and what comes next; and, folded away, what they wait
 * on others for. Shown only when there is something; never a count of nothing, never a whole account page.
 */
export function YourPlay({ t, dashboard, today }: { t: T; dashboard: PlayDashboard; today: string }) {
  const { items, waiting, competitions } = dashboard;
  const hosted = dashboard.lastHosted ?? null;
  if (items.length === 0 && waiting.length === 0 && competitions.length === 0 && !hosted) return null;
  const shown = items.slice(0, YOUR_PLAY_SHOWN);
  // The rest, and everything else of theirs, where it already lives: games on /games/mine, matches on the account page (only
  // when it has some, as it shows nothing without), else their competitions here.
  const places = [
    { href: "/games/mine", label: t("play.yours.games") },
    dashboard.hasMatches
      ? { href: "/account#your-matches", label: t("play.yours.matches") }
      : competitions.length > 0
        ? { href: "#your-competitions", label: t("play.yours.competitions") }
        : null,
    { href: "/games/groups", label: t("play.yours.groups") },
    { href: "/teams", label: t("play.yours.teams") },
  ].filter((p): p is { href: string; label: string } => p !== null);
  return (
    <section aria-labelledby="your-play-title" className={PLAYER_RECORD} data-testid="your-play">
      <h2 id="your-play-title" className={PLAYER_SECTION_TITLE}>
        {t("play.yours.title")}
      </h2>
      {shown.length > 0 && (
        <ul className="mt-1 divide-y divide-slate-100">
          {shown.map((item) => (
            <ItemRow key={item.key} t={t} item={item} today={today} />
          ))}
        </ul>
      )}
      {competitions.length > 0 && (
        <div id="your-competitions" className="mt-3 scroll-mt-4" data-testid="your-competitions">
          <h3 className="text-sm font-semibold text-fg-muted">{t("pcomp.title")}</h3>
          <ul className="mt-1 divide-y divide-slate-100">
            {competitions.map((c) => (
              <li key={c.key} data-testid="your-competition">
                <Link href={c.link} className="flex min-h-11 items-center gap-3 py-2 hover:text-brand-700">
                  <ActivityGlyph sport={c.sport} size="1.25em" className="shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">
                      {c.name} · {c.venueName}
                    </span>
                    <span className="block text-sm text-fg-muted">
                      {[placeWords(t, c.place), c.forName ? t("play.yours.for", { name: c.forName }) : null, c.asPartner ? t("ym.asPartner") : null].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {/* The last game they hosted, once played: the same game again, its booking booked afresh and the form filled from it. */}
      {hosted && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-sm" data-testid="your-play-again">
          <span className="flex min-w-0 items-center gap-2">
            <ActivityGlyph sport={hosted.sport} size="1.25em" className="shrink-0" />
            <span>{t("play.yours.lastHosted", { sport: sportLabel(t, hosted.sport), venue: hosted.venueName, date: shortDate(hosted.date, t.locale, true) })}</span>
          </span>
          <BookAgain game={hosted.gameId} />
        </div>
      )}
      {waiting.length > 0 && (
        <details className="mt-3 border-t border-slate-100 pt-2" data-testid="your-play-waiting">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-fg">{t("play.yours.waiting", { n: waiting.length })}</summary>
          <ul className="divide-y divide-slate-100">
            {waiting.map((item) => (
              <ItemRow key={item.key} t={t} item={item} today={today} />
            ))}
          </ul>
        </details>
      )}
      <nav aria-label={t("play.yours.places")} className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-2 text-sm" data-testid="your-play-places">
        {dashboard.more || items.length > shown.length ? <span className="text-fg-muted">{t("play.yours.more")}</span> : null}
        {places.map((p) => (
          <Link key={p.href} href={p.href} className="inline-flex min-h-11 items-center font-semibold text-brand-700 hover:underline">
            {p.label}
          </Link>
        ))}
      </nav>
    </section>
  );
}

/**
 * *Your sporting community*: groups, teams, finding an opposing team and doubles partners, each said for what it is,
 * with the way in where it is. Signing in is asked for only where the page itself needs it (your teams).
 */
export function PlayCommunity({ t, signedIn, sport }: { t: T; signedIn: boolean; sport: string | null }) {
  const cards: { key: string; glyph: string; title: string; body: string; href: string; go: string }[] = [
    {
      key: "groups",
      glyph: "feature/groups",
      title: t("groups.title"),
      body: t("play.community.groups"),
      href: sport ? `/games/groups?sport=${encodeURIComponent(sport)}` : "/games/groups",
      go: t("play.community.groupsGo"),
    },
    {
      key: "teams",
      glyph: "feature/teams",
      title: t("play.community.teamsTitle"),
      body: t("play.community.teams"),
      href: signedIn ? "/teams" : `/login?next=${encodeURIComponent("/teams")}`,
      go: signedIn ? t("play.community.teamsGo") : t("play.community.teamsSignIn"),
    },
    {
      key: "partners",
      glyph: "feature/partners",
      title: t("play.community.partnersTitle"),
      body: t("play.community.partners"),
      href: "/tournaments?format=doubles",
      go: t("play.community.partnersGo"),
    },
  ];
  return (
    <section aria-labelledby="play-community-title" data-testid="play-community">
      <h2 id="play-community-title" className={PLAYER_SECTION_TITLE}>
        {t("play.community.title")}
      </h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <li key={c.key} className={`${PLAYER_RECORD} flex gap-3`} data-testid={`community-${c.key}`}>
            <GlyphTile name={c.glyph} tone="team" size={40} className="shrink-0" />
            <div className="min-w-0">
              <h3 className="font-semibold">{c.title}</h3>
              <p className="mt-0.5 text-sm text-slate-600">{c.body}</p>
              <Link href={c.href} className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline">
                {c.go} →
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
