/**
 * The parts of the Play hub around its listings (docs/features/matchmaking.md#play-the-hub): the hero with *Find a game*
 * and *Host a game*, the choice of activity, *Your play* for somebody signed in, and the sporting community's
 * shortcuts. Server components: no hooks, nothing that changes after the page is drawn.
 */
import Link from "next/link";
import { ActivityGlyph, Glyph, GlyphTile } from "@/components/Glyph";
import type { Phrase, T } from "@/lib/i18n";
import type { PlayDashboard } from "@/lib/play-dashboard";
import { shortDate } from "@/lib/region";
import { addDays, formatHour } from "@/lib/time";
import { PLAY_MODES, playHref, type PlayMode } from "./play-hub";

/** Where hosting starts: the form on /games for somebody signed in, else signing in first and coming back to it. */
export function hostHref(signedIn: boolean): string {
  return signedIn ? "/games#open-game" : `/login?next=${encodeURIComponent("/games#open-game")}`;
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
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{t("play.hero.title")}</h1>
        <p className="mt-1 max-w-xl text-sm font-medium sm:text-base">{t("play.hero.body")}</p>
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

/**
 * *Your play*: what waits on a signed-in person, then what comes next (lib/play-dashboard.ts), what needs an answer
 * first. Shown only when there is something; never a count of nothing, never a whole account page.
 */
export function YourPlay({ t, dashboard, today }: { t: T; dashboard: PlayDashboard; today: string }) {
  if (dashboard.items.length === 0) return null;
  const shown = dashboard.items.slice(0, YOUR_PLAY_SHOWN);
  // The rest, and everything else of theirs, where it already lives: games on /games, matches on the account page.
  const places = [
    { href: "/games", label: t("play.yours.games") },
    { href: "/account", label: t("play.yours.matches") },
    { href: "/games/groups", label: t("play.yours.groups") },
    { href: "/teams", label: t("play.yours.teams") },
  ];
  return (
    <section aria-labelledby="your-play-title" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="your-play">
      <h2 id="your-play-title" className="text-lg font-bold">
        {t("play.yours.title")}
      </h2>
      <ul className="mt-1 divide-y divide-slate-100">
        {shown.map((item) => {
          const when = [item.date ? dayText(t, item.date, today) : null, item.startMin !== null ? formatHour(item.startMin / 60, t.locale) : null].filter(Boolean).join(", ");
          return (
            <li key={item.key}>
              <Link href={item.link} className="flex min-h-11 items-center gap-3 py-2 hover:text-brand-700">
                {item.sport && <ActivityGlyph sport={item.sport} size="1.25em" className="shrink-0" />}
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{t(item.label, item.vars)}</span>
                  {(when || item.forName) && (
                    <span className="block text-xs text-slate-600">
                      {[when, item.forName ? t("play.yours.for", { name: item.forName }) : null].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </span>
                {item.attention && <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent-fg">{t("play.yours.answer")}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
      <nav aria-label={t("play.yours.places")} className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-2 text-sm" data-testid="your-play-places">
        {dashboard.more || dashboard.items.length > shown.length ? <span className="text-slate-600">{t("play.yours.more")}</span> : null}
        {places.map((p) => (
          <Link key={p.href} href={p.href} className="inline-flex min-h-9 items-center font-semibold text-brand-700 hover:underline">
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
    { key: "opponent", glyph: "feature/team-leagues", title: t("opp.title"), body: t("play.community.opponent"), href: "#opponents", go: t("play.community.opponentGo") },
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
      <h2 id="play-community-title" className="text-xl font-bold">
        {t("play.community.title")}
      </h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <li key={c.key} className="flex gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm" data-testid={`community-${c.key}`}>
            <GlyphTile name={c.glyph} tone="team" size={40} className="shrink-0" />
            <div className="min-w-0">
              <h3 className="font-semibold">{c.title}</h3>
              <p className="mt-0.5 text-sm text-slate-600">{c.body}</p>
              <Link href={c.href} className="mt-1 inline-flex min-h-9 items-center text-sm font-semibold text-brand-700 hover:underline">
                {c.go} →
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
