/**
 * One game summed up for somebody deciding whether to join (`/games?game=ID`, a link or a code; docs/features/matchmaking.md
 * #a-games-summary): the host's title for it, what is played, where, when it starts and ends, the host's first name, the
 * level and format, who can join, what to bring,
 * how many play and the places left, what each player pays the venue and how, how joining works, and what happens if
 * you leave, if it is called off or if it does not fill. Every line comes from the game's own fields and the rules
 * as they stand (lib/games.ts, lib/payments.ts); nothing about anybody's contact, and never the booking's code.
 *
 * No hooks, so a server page can draw it too; the page passes its own join control as `action`.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { ActivityGlyph } from "@/components/Glyph";
import type { OpenGame } from "@/lib/games";
import { sportLabel, type T } from "@/lib/i18n";
import { displayClockRange, shortDate } from "@/lib/region";
import { gamePlaces, PlacesLine } from "./GameCard";
import { GamePaymentTerms, paymentWindow } from "./GamePaymentTerms";
import "@/lib/phrases/games";

/** How joining this game works, as a phrase: straight in, the host decides, the waiting list, or full with none. */
export function joinRuleKey(g: Pick<OpenGame, "spots" | "joined" | "held" | "waiting" | "autoAccept" | "waitlist">) {
  if (gamePlaces(g).full) return g.waitlist ? ("games.sum.waitlist" as const) : ("games.sum.closed" as const);
  return g.autoAccept ? ("games.sum.auto" as const) : ("games.sum.ask" as const);
}

export function GameSummary({
  t,
  game: g,
  heading,
  action,
  venueHref,
}: {
  t: T;
  game: OpenGame;
  /** What brought the game here: shared with you, the game you opened. */
  heading: string;
  /** The page's join control. */
  action?: ReactNode;
  /** Where the venue's name leads. */
  venueHref?: string;
}) {
  const row = "grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-0.5 sm:grid-cols-[9rem_1fr]";
  const label = "text-slate-500";
  const who = g.who === "anyone" ? t("who.anyone") : t(`who.${g.who}`);
  return (
    <section className="rounded-xl border border-brand-300 bg-white p-4 shadow-sm" data-testid="shared-game" aria-labelledby={`game-summary-${g.id}`}>
      <h2 id={`game-summary-${g.id}`} className="text-sm font-semibold text-brand-900">
        {heading}
      </h2>
      {g.title && (
        <p className="mt-1 break-words text-lg font-bold text-slate-900" data-testid="game-summary-title">
          {g.title}
        </p>
      )}
      <p className={g.title ? "text-base font-semibold text-slate-800" : "mt-1 text-lg font-bold text-slate-900"}>
        <ActivityGlyph sport={g.sport} /> {sportLabel(t, g.sport)} · {g.venueName}
      </p>
      <dl className={`mt-2 text-sm ${row}`} data-testid="game-summary">
        <dt className={label}>{t("games.sum.when")}</dt>
        <dd>
          {shortDate(g.date, t.locale, true)}, {displayClockRange(g.startHour * 60, g.endHour * 60)}
        </dd>
        <dt className={label}>{t("games.sum.where")}</dt>
        <dd>
          {venueHref ? (
            <Link href={venueHref} className="underline">
              {g.venueName}
            </Link>
          ) : (
            g.venueName
          )}
          , {g.courtName} · {g.area}
          {g.distanceKm !== undefined && ` · ${t("near.away", { km: g.distanceKm })}`}
        </dd>
        <dt className={label}>{t("games.sum.host")}</dt>
        <dd>
          {g.hostName}
          {g.hostLevel && ` (${t(`games.level.${g.hostLevel}`)})`}
        </dd>
        <dt className={label}>{t("games.sum.level")}</dt>
        <dd>
          {g.level ? t(`games.level.${g.level}`) : t("games.allLevels")}
          {g.intensity !== "any" && ` · ${t(`games.intensity.${g.intensity}`)}`}
        </dd>
        {g.format && (
          <>
            <dt className={label}>{t("games.format")}</dt>
            <dd data-testid="game-summary-format">{t(`games.format.${g.format}`)}</dd>
          </>
        )}
        <dt className={label}>{t("games.sum.who")}</dt>
        <dd>
          {who}
          {g.adultsOnly && ` · ${t("games.sum.adults")}`}
        </dd>
        {(g.equipment ?? []).length > 0 && (
          <>
            <dt className={label}>{t("games.sum.kit")}</dt>
            <dd data-testid="game-summary-kit">{(g.equipment ?? []).map((k) => t(`games.kit.${k}`)).join(" · ")}</dd>
          </>
        )}
        <dt className={label}>{t("games.sum.players")}</dt>
        <dd>
          <PlacesLine t={t} g={g} />
        </dd>
        <dt className={label}>{t("games.sum.cost")}</dt>
        <dd data-testid="game-summary-cost">
          {g.share > 0 && g.courtPaid
            ? t("games.sum.courtPaid")
            : g.share > 0
              ? t(g.payOnline ? "games.sum.payOnline" : "games.sum.payVenue", { amount: g.share.toFixed(2), venue: g.venueName })
              : t("games.sum.payFree")}{" "}
          {t("games.sum.noHostMoney")}
        </dd>
      </dl>
      {g.note && (
        <p className="mt-2 text-sm text-slate-700">
          <span className="text-slate-500">{t("games.sum.note", { name: g.hostName })}:</span> “{g.note}”
        </p>
      )}
      <div className="mt-3"><GamePaymentTerms t={t} g={g} /></div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
        <p className="text-sm text-slate-700" data-testid="game-summary-join">
          {g.status === "open" ? t(paymentWindow(g) !== null && !gamePlaces(g).full ? (g.autoAccept ? "games.prejoin.auto" : "games.prejoin.ask") : joinRuleKey(g)) : g.status === "cancelled" ? t("games.cancelled") : t("games.closed")}
        </p>
        {g.status === "open" && action}
      </div>
      <details className="mt-2 text-sm" data-testid="game-summary-rules">
        <summary className="cursor-pointer font-medium text-brand-700">{t("games.sum.rules")}</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
          <li>{t("games.sum.leave")}</li>
          <li>{t("games.sum.calledOff")}</li>
          <li>{t("games.sum.notFull")}</li>
          {g.share > 0 && !g.courtPaid && <li>{t("games.sum.shareChange")}</li>}
        </ul>
      </details>
    </section>
  );
}
