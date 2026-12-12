import type { T } from "@/lib/i18n";
import { ladderStatus, venueToday } from "@/lib/competition-status";
import type { Ladder } from "@/lib/ladders";
import { type CardHeading, CompetitionCardFrame, Fact, StatusBadge, placeLine, statusDate } from "./shared";

/** What a ladder card reads: a `Ladder` from `publicLadders` has it all. */
export type LadderCardData = Pick<Ladder, "id" | "name" | "sport" | "venueName" | "area" | "timeZone" | "kind" | "teamSize" | "audience" | "who" | "level" | "players" | "settings" | "season" | "status">;

/**
 * A club ladder on a list (brief §25, §26): how challenges work (how far up, how long to answer and to play, how soon the same
 * two meet again), who it is for and the season. Who a person may challenge is theirs alone, on the ladder's page once they
 * are on it; a card shows no challenge and no rank. A ladder takes no fee, so the card names none.
 */
export function LadderCard({ t, ladder: x, today: given, heading }: { t: T; heading?: CardHeading; ladder: LadderCardData; today?: string }) {
  const today = given ?? venueToday(x);
  const status = ladderStatus(x);
  const when = statusDate(t, status, today);
  return (
    <CompetitionCardFrame
      heading={heading}
      href={`/ladders/${x.id}`}
      testId="ladder-card"
      sport={x.sport}
      name={x.name}
      badge={<StatusBadge t={t} kind="ladder" status={status} />}
      place={placeLine(x.venueName, x.area)}
      lead={
        <>
          <p className="font-medium">{t("ldp.cardRule", { reach: x.settings.reach })}</p>
          <p>{t("cmp.ld.window", { respond: x.settings.respondDays, play: x.settings.playDays })}</p>
          {when && (
            <p className="text-slate-600">
              {x.season ? `${t("ldp.season", { n: x.season.number })} · ` : ""}
              {when}
            </p>
          )}
        </>
      }
      facts={
        <>
          {x.kind === "teams" ? (
            <Fact>{t("lad2.ui.audienceTeams")}</Fact>
          ) : (
            <>
              <Fact>{x.teamSize === 2 ? t("tour.doubles") : t("tour.singles")}</Fact>
              <Fact strong={x.audience === "juniors"}>{t(`ldp.audience.${x.audience}`)}</Fact>
            </>
          )}
          {x.who !== "anyone" && <Fact strong>{t(`who.badge.${x.who}`)}</Fact>}
          {x.level && <Fact>{t(`games.level.${x.level}`)}</Fact>}
          {x.settings.cooldownDays > 0 && <Fact>{t("cmp.ld.cooldown", { n: x.settings.cooldownDays })}</Fact>}
        </>
      }
      foot={x.players > 0 ? <span className="text-slate-700">{t.plural("cmp.players", x.players)}</span> : undefined}
    />
  );
}
