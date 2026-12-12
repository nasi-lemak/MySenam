import type { T } from "@/lib/i18n";
import { teamLeagueStatus, venueToday } from "@/lib/competition-status";
import type { TeamLeague } from "@/lib/team-leagues";
import { type CardHeading, CompetitionCardFrame, Fact, StatusBadge, agesText, dateRange, placeLine, statusDate } from "./shared";

/** What a team-league card reads: a `TeamLeague` from `publicTeamLeagues` has it all. */
export type TeamLeagueCardData = Pick<
  TeamLeague,
  | "id"
  | "name"
  | "sport"
  | "venueName"
  | "area"
  | "timeZone"
  | "legs"
  | "category"
  | "ageRange"
  | "membersOnly"
  | "level"
  | "startsOn"
  | "endsOn"
  | "maxTeams"
  | "teams"
  | "entriesCloseOn"
  | "rosterMin"
  | "rosterMax"
  | "status"
>;

/**
 * A league of teams on a list (brief §24, §26): the roster a captain needs, how the fixtures run (once or home and away), the
 * season, the last day for entries, who may play and the places left. A league of teams takes no fee, so the card names
 * none. No player is named and no count of nobody is shown.
 */
export function TeamLeagueCard({ t, league: x, today: given, heading }: { t: T; heading?: CardHeading; league: TeamLeagueCardData; today?: string }) {
  // The day at the venue, as entering counts it (B116); a test may give one.
  const today = given ?? venueToday(x);
  const status = teamLeagueStatus(x, today);
  const when = statusDate(t, status, today);
  const ages = agesText(t, x.ageRange);
  const taking = status.state === "open" || status.state === "closing_soon";
  return (
    <CompetitionCardFrame
      heading={heading}
      href={`/team-leagues/${x.id}`}
      testId="team-league-card"
      sport={x.sport}
      name={x.name}
      badge={<StatusBadge t={t} kind="team_league" status={status} />}
      place={placeLine(x.venueName, x.area)}
      lead={
        <>
          <p className="font-medium">
            {t("cmp.tml.roster", { min: x.rosterMin, max: x.rosterMax })} · {t(x.legs === 2 ? "tml.legs.2" : "tml.legs.1")}
          </p>
          {when && status.dateIs === "closes" && <p className={status.state === "closing_soon" ? "font-semibold text-warning" : ""}>{when}</p>}
          <p>{dateRange(t, x.startsOn, x.endsOn, today)}</p>
        </>
      }
      facts={
        <>
          {x.category !== "open" && <Fact strong>{t(`cat.${x.category}`)}</Fact>}
          {ages && <Fact strong>{ages}</Fact>}
          {x.membersOnly && <Fact strong>{t("tml.membersOnly")}</Fact>}
          {x.level && <Fact>{t(`games.level.${x.level}`)}</Fact>}
        </>
      }
      foot={
        <span className="text-slate-700">
          {x.teams === 0 ? t("cmp.tml.upTo", { n: x.maxTeams }) : taking ? t.plural("cmp.placesLeft", Math.max(0, x.maxTeams - x.teams)) : t("cmp.tml.entered", { n: x.teams, max: x.maxTeams })}
        </span>
      }
    />
  );
}
