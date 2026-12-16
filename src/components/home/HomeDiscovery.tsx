/**
 * The front page's discovery, below its search (ADR 0096): the sports to explore, and the games, classes and places
 * to drop in that are really there, each card with what matters for joining it. Server components: plain links,
 * no script. Nothing here is made up: a section with nothing in it is not drawn (the page leaves it out).
 */
import { LocationAttribution } from "@/components/LocationAttribution";
import { PLAYER_RECORD, PLAYER_CLICKABLE, PLAYER_PANEL } from "@/components/ui/player-surface";
import Link from "next/link";
import { ActivityGlyph, ActivityTile } from "@/components/Glyph";
import type { DropInOffer } from "@/lib/store";
import type { OpenGame } from "@/lib/games";
import type { ClassSession } from "@/lib/types";
import { sportLabel, type T } from "@/lib/i18n";
import { todayISO, addDays } from "@/lib/time";
import { formatMinute } from "@/lib/interval";
import { money, shortDate } from "@/lib/region";
import { sourceQuery } from "@/lib/booking-source";
import { GameCard } from "@/components/games/GameCard";
import { StatusPill, type StatusTone } from "@/components/StatusPill";
import { PlayerSectionHeading } from "@/components/ui/PlayerHeading";

/** "Today", "Tomorrow" or the day itself. */
export function dayWord(t: T, date: string): string {
  const today = todayISO();
  if (date === today) return t("search.today");
  if (date === addDays(today, 1)) return t("quick.tomorrow");
  return shortDate(date, t.locale, true);
}

/** A section's heading, with a way to all of its kind. */
export function SectionHead({ id, title, all }: { id: string; title: string; all?: { href: string; label: string } }) {
  return <PlayerSectionHeading id={id} title={title} all={all} />;
}

const card = `${PLAYER_RECORD} ${PLAYER_CLICKABLE} flex flex-col`;

/** The ways somebody can take part in one activity here, as links: no activity is assumed to mean a court. */
export interface SportWays {
  sport: string;
  courts: boolean;
  classes: boolean;
  games: boolean;
  dropIn: boolean;
}

export function SportExplorer({ t, sports, source }: { t: T; sports: SportWays[]; source: string }) {
  return (
    <ul className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4" data-testid="home-sports">
      {sports.map((s) => {
        const ways = [
          s.courts && { href: `/search?sport=${s.sport}${source}`, label: t("home.sports.courts") },
          s.classes && { href: `/classes?sport=${s.sport}`, label: t("home.sports.classes") },
          s.games && { href: `/games?sport=${s.sport}`, label: t("home.sports.games") },
          s.dropIn && { href: `/search?sport=${s.sport}&way=walkIn${source}`, label: t("home.sports.dropIn") },
        ].filter((w): w is { href: string; label: string } => Boolean(w));
        return (
          <li key={s.sport} className={`${PLAYER_PANEL} flex items-center gap-3 p-3`}>
            <ActivityTile sport={s.sport} size={40} />
            <div className="min-w-0">
              <div className="text-sm font-bold">{sportLabel(t, s.sport)}</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {ways.map((w) => (
                  <Link
                    key={w.href}
                    href={w.href}
                    className="inline-flex min-h-11 items-center rounded-full bg-primary-soft px-3 text-sm font-semibold text-primary hover:underline"
                  >
                    {w.label}
                  </Link>
                ))}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Where the viewer stands in a game, where the page asked (`findGames` with `forUser`): their own game, in it, asked
 * and waiting for the host, invited, holding a freed place or on the waiting list. Null for a game they are not in,
 * which keeps the card's own way in (*Join*, *Ask to join*).
 */
export function viewerStatus(t: T, g: Pick<OpenGame, "yours" | "mine" | "hostName">): { tone: StatusTone; text: string } | null {
  if (g.yours) return { tone: "info", text: t("games.yours") };
  switch (g.mine?.status) {
    case "accepted":
      return { tone: "success", text: t("games.in") };
    case "requested":
      return { tone: "warning", text: t("games.asked", { name: g.hostName }) };
    case "invited":
      return { tone: "info", text: t("games.status.invited") };
    case "offered":
      return { tone: "info", text: t("games.status.offered") };
    case "waitlisted":
      return { tone: "warning", text: t("games.status.waitlisted") };
    default:
      return null;
  }
}

/**
 * Open games with room, each the shared game card (components/games/GameCard.tsx), leading to the game's summary. For
 * somebody signed in, a game they host, are in or asked to join says so in place of *Join* or *Ask to join*.
 */
export function GameCards({ t, games }: { t: T; games: OpenGame[] }) {
  return (
    <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="home-games">
      {games.map((g) => {
        const status = viewerStatus(t, g);
        return (
          <li key={g.id}>
            <GameCard t={t} game={g} href={`/games?game=${g.id}`} action={status ? <StatusPill tone={status.tone}>{status.text}</StatusPill> : undefined} />
          </li>
        );
      })}
    </ul>
  );
}

/** Classes coming up: what, with whom, when, the level, places left and the price. */
export function ClassCards({ t, classes }: { t: T; classes: ClassSession[] }) {
  return (
    <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="home-classes">
      {classes.map((c) => {
        const left = Math.max(0, c.capacity - c.enrolled);
        return (
          <li key={c.id} className="flex min-w-0 flex-col">
            <Link href={`/classes?class=${c.id}`} className={`${card} flex-1`}>
              <div className="flex items-center gap-2 text-sm font-bold">
                <ActivityGlyph sport={c.sport} /> <span className="min-w-0 break-words">{c.name}</span>
              </div>
              <div className="mt-2 text-sm font-semibold text-slate-900">
                {dayWord(t, c.date)} · {formatMinute(c.startMin, t.locale)}–{formatMinute(c.endMin, t.locale)}
              </div>
              <div className="mt-0.5 text-sm text-slate-600">
                {t("classes.with", { instructor: c.instructor, venue: c.venueName, area: c.venueArea })}
                {c.distanceKm !== undefined && ` · ${t("near.away", { km: c.distanceKm })}`}
              </div>
              {c.level && <div className="mt-1 text-xs font-semibold text-tile-studio-ink">{c.level === "all" ? t("cdt.level.all") : t(`games.level.${c.level}`)}</div>}
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3 text-sm">
                <span className="font-medium text-slate-700">{left > 0 ? t.plural("home.left", left) : t("home.classes.full")}</span>
                {/* The class's own fee, a place for one person at one session: never a court's rate (B141). */}
                <span className="font-bold text-brand-700" data-testid="class-price">
                  {c.price === 0 ? t("price.free") : t("classes.perPerson", { price: money(c.price) })}
                </span>
              </div>
            </Link>
            {c.locationCredit && <div className="px-2 pt-1"><LocationAttribution source={c.locationCredit} /></div>}
          </li>
        );
      })}
    </ul>
  );
}

/** Places that let people walk in: the day, its hours, and what it costs at the desk (or that only members come in). Never how full: that is now's, on the venue's page. */
export function DropInCards({ t, places, marketplace }: { t: T; places: DropInOffer["places"]; marketplace: boolean }) {
  return (
    <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="home-dropins">
      {places.map((w) => (
        <li key={w.venue.id} className={`${card} h-full`}>
          <Link href={`/venue/${w.venue.id}?date=${w.date}&sport=${w.sport}${marketplace ? `&${sourceQuery("marketplace")}` : ""}#entry`} className="flex flex-1 flex-col rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-700">
            <div className="flex items-center gap-2 text-sm font-bold">
              <ActivityGlyph sport={w.sport} /> {w.venue.name}
            </div>
            <div className="mt-0.5 text-sm text-slate-600">
              {w.venue.area}
              {w.distanceKm !== undefined && ` · ${t("near.away", { km: w.distanceKm })}`} · {w.names.join(", ")}
            </div>
            <div className="mt-2 text-sm text-slate-900">
              {dayWord(t, w.date)} · {t("walkin.open", { from: formatMinute(w.openMin, t.locale), to: formatMinute(w.closeMin, t.locale) })}
            </div>
            <div className="mt-auto pt-3 text-sm">
              {w.price === null ? (
                <span className="font-medium text-slate-700">{t("nbk.membersOnly")}</span>
              ) : (
                <span className="font-bold text-brand-700">
                  {w.price === 0 ? t("walkin.free") : money(w.price)} <span className="text-xs font-medium text-slate-600">{t("walkin.atDesk")}</span>
                </span>
              )}
            </div>
          </Link>
          {(w.dayPasses?.length ?? 0) > 1 ? (
            // Several day passes (B171): the cheapest is not necessarily the one for this person (a child's, a weekend's), so
            // none is chosen for them here; the venue's page lists them all.
            <div className="mt-3 border-t border-slate-200 pt-3 text-sm" data-testid={`home-day-pass-${w.venue.id}`}>
              <div className="font-semibold">{t("walkin.dayPassesFrom", { n: w.dayPasses!.length, price: money(w.dayPasses![0].price) })}</div>
              {w.price !== null && <p className="mt-1 text-xs text-slate-600">{t("walkin.vsWalkIn")}</p>}
              <Link
                href={`/venue/${w.venue.id}${marketplace ? `?${sourceQuery("marketplace")}` : ""}#passes`}
                className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline"
              >
                {t("walkin.dayPassesCompare")}
              </Link>
            </div>
          ) : (
            w.dayPass && (
              <div className="mt-3 border-t border-slate-200 pt-3 text-sm" data-testid={`home-day-pass-${w.venue.id}`}>
                <div className="font-semibold">{t("nbk.dayPass", { name: w.dayPass.name, price: money(w.dayPass.price) })}</div>
                <p className="mt-1 text-xs text-slate-600">
                  {w.dayPass.validDays > 1 ? t("walkin.dayPassHow", { n: w.dayPass.validDays }) : t("walkin.dayPassHowOne")}
                  {w.price !== null && ` ${t("walkin.vsWalkIn")}`}
                </p>
                <Link
                  href={`/venue/${w.venue.id}?pass=${w.dayPass.productId}${marketplace ? `&${sourceQuery("marketplace")}` : ""}#passes`}
                  aria-label={`${t("walkin.dayPassBuy")}: ${w.dayPass.name}`}
                  className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline"
                >
                  {t("walkin.dayPassBuy")}
                </Link>
              </div>
            )
          )}
          {w.locationCredit && <div className="pt-2"><LocationAttribution source={w.locationCredit} /></div>}
        </li>
      ))}
    </ul>
  );
}
