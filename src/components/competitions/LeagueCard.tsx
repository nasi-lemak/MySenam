import type { T } from "@/lib/i18n";
import { leagueStatus, venueToday } from "@/lib/competition-status";
import type { League } from "@/lib/leagues";
import { type CardHeading, CompetitionCardFrame, Fact, StatusBadge, placeLine, statusDate } from "./shared";

/** What a box-league card reads: a `League` from `publicLeagues` has it all. */
export type LeagueCardData = Pick<
  League,
  "id" | "name" | "sport" | "venueName" | "area" | "timeZone" | "teamSize" | "who" | "level" | "boxSize" | "moves" | "seasonDays" | "fee" | "status" | "players" | "current"
>;

/** "4-week seasons", or in days where the season is not whole weeks. */
function seasonLength(t: T, days: number): string {
  return days % 7 === 0 ? t("cmp.leag.weeks", { n: days / 7 }) : t("cmp.leag.days", { n: days });
}

/**
 * A box league on a list (brief §23, §26): what a season asks of you (its length and how many matches: everybody else in your
 * box once), who it is for, the moves up and down, the season and the fee. A league takes players at any time and has no
 * limit: one joining while a season is played starts at the next, and the card says so. No count of nobody.
 */
export function LeagueCard({ t, league: x, today: given, heading }: { t: T; heading?: CardHeading; league: LeagueCardData; today?: string }) {
  const today = given ?? venueToday(x);
  const status = leagueStatus(x);
  const when = statusDate(t, status, today);
  return (
    <CompetitionCardFrame
      heading={heading}
      href={`/leagues/${x.id}`}
      testId="league-card"
      sport={x.sport}
      name={x.name}
      badge={<StatusBadge t={t} kind="league" status={status} />}
      place={placeLine(x.venueName, x.area)}
      lead={
        <>
          <p className="font-medium">
            {seasonLength(t, x.seasonDays)} · {t("cmp.leag.matches", { n: x.boxSize - 1 })}
          </p>
          {when && (
            <p className="text-slate-600">
              {x.current ? `${t("leag.season", { n: x.current.number })} · ` : ""}
              {when}
            </p>
          )}
          {status.state === "in_progress" && <p className="text-slate-600">{t("cmp.leag.joinNext")}</p>}
        </>
      }
      facts={
        <>
          {x.who !== "anyone" && <Fact strong>{t(`who.badge.${x.who}`)}</Fact>}
          <Fact>{x.teamSize === 2 ? t("tour.doubles") : t("tour.singles")}</Fact>
          <Fact>{t("leag.boxesOf", { n: x.boxSize })}</Fact>
          {x.level && <Fact>{t(`games.level.${x.level}`)}</Fact>}
          <Fact>{t("cmp.leag.moves", { n: x.moves })}</Fact>
        </>
      }
      foot={
        <>
          <span className="text-slate-700">{x.players > 0 ? t.plural("cmp.players", x.players) : null}</span>
          <span className="font-semibold text-brand-700">{x.fee > 0 ? t("leag.fee", { amount: x.fee }) : t("leag.free")}</span>
        </>
      }
    />
  );
}
