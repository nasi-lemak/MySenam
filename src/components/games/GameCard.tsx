/**
 * One open game as a card (docs/features/matchmaking.md#finding-open-games): what is played, when (start and end),
 * where (the venue, its area, how far when a place was chosen), the level, who may join, how many play and how many
 * places are left, the host's first name, the share each player pays the venue, and the way in, worded by what the
 * game really does: Join where the host lets everybody in, Ask to join where the host decides, Join the waiting list
 * where it is full. The host's title for it, where it has one, and its format (doubles, half court...) are on the card;
 * what to bring is on its summary. Only what the game holds is shown: no pictures of people, nothing made up.
 *
 * No hooks and no browser APIs, so a server page (the front page, /play) and the /games list draw the same card.
 * The whole card is one link (`href`, to the game's summary), or it carries the page's own action control (`action`).
 */
import { LocationAttribution } from "@/components/LocationAttribution";
import { PLAYER_RECORD, PLAYER_CLICKABLE } from "@/components/ui/player-surface";
import Link from "next/link";
import type { ReactNode } from "react";
import { ActivityGlyph } from "@/components/Glyph";
import { StatusPill, type StatusTone } from "@/components/StatusPill";
import type { OpenGame } from "@/lib/games";
import { sportLabel, type Phrase, type T } from "@/lib/i18n";
import { addDays, formatHour, todayISO } from "@/lib/time";
import { shortDate } from "@/lib/region";
import "@/lib/phrases/games";

/** How many play and how many places are left, counted as the game's own rows count them. */
export interface GamePlaces {
  /** Players in it, the host included: the host plays too, and `joined` counts those accepted besides them. */
  playing: number;
  /** Everybody the game is for: the places wanted plus the host. */
  of: number;
  /** Places nobody has or holds (a freed place held for somebody counts as taken). */
  left: number;
  /** In line for a place. */
  waiting: number;
  full: boolean;
}

export function gamePlaces(g: Pick<OpenGame, "spots" | "joined" | "held" | "waiting">): GamePlaces {
  const left = Math.max(0, g.spots - g.joined - g.held);
  return { playing: g.joined + 1, of: g.spots + 1, left, waiting: g.waiting, full: left === 0 };
}

/**
 * The word for the way into a game for somebody not yet in it, from how it takes players: `join` straight in, `ask`
 * the host decides, `waitlist` full with a waiting list, `view` nothing to join (yours, already in it or asked, or full
 * with no list).
 */
export type GameAction = "join" | "ask" | "waitlist" | "view";

export function gameAction(g: Pick<OpenGame, "spots" | "joined" | "held" | "waiting" | "autoAccept" | "waitlist" | "yours" | "mine">): GameAction {
  if (g.yours || g.mine) return "view";
  if (gamePlaces(g).full) return g.waitlist ? "waitlist" : "view";
  return g.autoAccept ? "join" : "ask";
}

const LEVEL_ORDER = ["beginner", "intermediate", "advanced", "competitive"] as const;

/**
 * A level two or more steps from the game's (Beginner for an Advanced game, or Competitive for a Beginner one): what
 * joining says first, as a word and never a block, since levels are what players say of themselves and only a host's
 * own rules decide who plays (ADR 0016, DSC-13). Null where either has no level, or they are a step or less apart.
 */
export function levelGap(mine: OpenGame["level"] | undefined, game: OpenGame["level"]): { mine: NonNullable<OpenGame["level"]>; game: NonNullable<OpenGame["level"]> } | null {
  if (!mine || !game) return null;
  return Math.abs(LEVEL_ORDER.indexOf(mine) - LEVEL_ORDER.indexOf(game)) >= 2 ? { mine, game } : null;
}

/** The phrase for each way in. */
export const GAME_ACTION_KEY: Record<GameAction, Phrase> = {
  join: "games.join",
  ask: "games.ask",
  waitlist: "games.joinWaitlist",
  view: "games.card.view",
};

/**
 * Where the viewer stands in a game, for a card that is a link (Play, the front page): their own game, in it, asked,
 * in line, invited or a place held; null where they have no place in it (the way in is said instead).
 */
export function viewerStatus(g: Pick<OpenGame, "yours" | "mine">): { label: Phrase; tone: StatusTone } | null {
  if (g.yours) return { label: "games.yours", tone: "info" };
  switch (g.mine?.status) {
    case "accepted":
      return { label: "games.in", tone: "success" };
    case "requested":
      return { label: "games.card.asked", tone: "warning" };
    case "waitlisted":
      return { label: "games.waitlisted", tone: "warning" };
    case "invited":
      return { label: "games.status.invited", tone: "info" };
    case "offered":
      return { label: "games.status.offered", tone: "info" };
    default:
      return null;
  }
}

/** "Today", "Tomorrow" or the date. */
function dayText(t: T, date: string): string {
  const today = todayISO();
  if (date === today) return t("search.today");
  if (date === addDays(today, 1)) return t("quick.tomorrow");
  return shortDate(date, t.locale, true);
}

const badge = "rounded-full px-2 py-0.5 text-xs font-medium";

/** How many play, places left or the waiting list, as one line. */
export function PlacesLine({ t, g }: { t: T; g: OpenGame }) {
  const p = gamePlaces(g);
  return (
    <span data-testid={`game-places-${g.id}`}>
      {t("games.card.players", { in: p.playing, of: p.of })} ·{" "}
      <span className="font-semibold">
        {!p.full ? t.plural("games.spotsLeft", p.left) : p.waiting > 0 ? `${t("games.card.full")}, ${t("games.waitingCount", { n: p.waiting })}` : t("games.card.full")}
      </span>
    </span>
  );
}

/** The share each player pays, said as paid to the venue; that the court is paid and shares are closed (B113); or that joining is free. */
export function ShareLine({ t, g }: { t: T; g: OpenGame }) {
  if (g.share > 0 && g.courtPaid) return <span className="font-bold text-slate-900">{t("games.card.courtPaid")}</span>;
  return g.share > 0 ? (
    <span>
      <span className="font-bold text-slate-900">{t("games.share", { amount: g.share.toFixed(2) })}</span>{" "}
      <span className="text-xs text-slate-600">{t("games.card.toVenue")}</span>
    </span>
  ) : (
    <span className="font-bold text-slate-900">{t("games.free")}</span>
  );
}

export function GameCard({
  t,
  game: g,
  href,
  action,
  venueHref,
  full = false,
  testId,
}: {
  t: T;
  game: OpenGame;
  /** The whole card one link, to the game's summary (the front page, /play): its action is then a word, not a button. */
  href?: string;
  /** The page's own control for joining (the /games list), in place of the link's word. */
  action?: ReactNode;
  /** Where the venue's name leads, on a card that is not itself a link. */
  venueHref?: string;
  /** The court, the kind of game and the host's note too (the /games list); the compact card leaves them out. */
  full?: boolean;
  testId?: string;
}) {
  const body = (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <ActivityGlyph sport={g.sport} /> {sportLabel(t, g.sport)}
          </div>
          {g.title && (
            <div className="mt-0.5 line-clamp-2 break-words font-semibold text-slate-900" data-testid={`game-title-${g.id}`}>
              {g.title}
            </div>
          )}
          <div className="mt-1 font-semibold text-slate-900">
            {dayText(t, g.date)} · {formatHour(g.startHour, t.locale)}–{formatHour(g.endHour, t.locale)}
          </div>
        </div>
        <span className={`${badge} max-w-full bg-primary-soft text-primary`}>{g.level ? t(`games.level.${g.level}`) : t("games.allLevels")}</span>
      </div>
      <div className="mt-0.5 text-sm text-slate-600">
        {venueHref && !href ? (
          <Link href={venueHref} className="underline">
            {g.venueName}
          </Link>
        ) : (
          g.venueName
        )}
        {full && ` · ${g.courtName}`} · {g.area}
        {g.distanceKm !== undefined && ` · ${t("near.away", { km: g.distanceKm })}`}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {g.format && <span className={`${badge} bg-brand-50 text-brand-800`} data-testid={`game-format-${g.id}`}>{t(`games.format.${g.format}`)}</span>}
        {g.who !== "anyone" && <span className={`${badge} bg-slate-100 text-slate-800`}>{t(`who.badge.${g.who}`)}</span>}
        {g.adultsOnly && <span className={`${badge} bg-slate-100 text-slate-700`}>{t("games.adultsOnly")}</span>}
        {full && g.intensity !== "any" && <span className={`${badge} bg-slate-100 text-slate-700`}>{t(`games.intensity.${g.intensity}`)}</span>}
      </div>
      <div className="mt-1 text-sm text-slate-700">
        <PlacesLine t={t} g={g} />
      </div>
      <div className="text-xs text-slate-600">
        {t("games.hostedBy", { name: g.hostName })}
        {g.hostLevel && ` (${t(`games.level.${g.hostLevel}`)})`}
      </div>
      {full && g.note && <p className="mt-2 text-sm text-slate-700">“{g.note}”</p>}
      {/* On a phone the share and the way in share one row at the card's foot, the way in at the right. */}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3 text-sm">
        <ShareLine t={t} g={g} />
        {action !== undefined ? (
          <div data-testid={`game-action-${g.id}`}>{action}</div>
        ) : viewerStatus(g) ? (
          <span data-testid={`game-action-${g.id}`}>
            <StatusPill tone={viewerStatus(g)!.tone}>{t(viewerStatus(g)!.label)}</StatusPill>
          </span>
        ) : (
          <span className="font-semibold text-brand-700" data-testid={`game-action-${g.id}`}>
            {t(GAME_ACTION_KEY[gameAction(g)])} →
          </span>
        )}
      </div>
    </>
  );
  const box = `${PLAYER_RECORD} flex flex-col ${g.locationCredit ? "flex-1" : "h-full"}`;
  const card = href ? (
    <Link href={href} className={`${box} ${PLAYER_CLICKABLE}`} data-testid={testId}>
      {body}
    </Link>
  ) : (
    <div className={box} data-testid={testId}>
      {body}
    </div>
  );
  return g.locationCredit ? <div className="flex h-full flex-col gap-1">{card}<div className="px-2"><LocationAttribution source={g.locationCredit} /></div></div> : card;
}
