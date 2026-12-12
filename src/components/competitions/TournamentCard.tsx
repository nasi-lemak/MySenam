import type { T } from "@/lib/i18n";
import { formatMinute } from "@/lib/interval";
import { tournamentStatus, venueToday } from "@/lib/competition-status";
import type { Tournament } from "@/lib/tournaments";
import { entryKindLabel, tournamentFormatLabel } from "./labels";
import { type CardHeading, CompetitionCardFrame, Fact, StatusBadge, agesText, dateRange, placeLine, statusDate } from "./shared";

/** What a tournament card reads: a `Tournament` from `publicTournaments` has it all. */
export type TournamentCardData = Pick<
  Tournament,
  | "id"
  | "name"
  | "sport"
  | "venueName"
  | "area"
  | "timeZone"
  | "format"
  | "teamSize"
  | "entryKind"
  | "category"
  | "level"
  | "entryFee"
  | "maxEntries"
  | "entered"
  | "waitlisted"
  | "startsOn"
  | "endsOn"
  | "startMin"
  | "endMin"
  | "entriesCloseOn"
  | "ageRange"
  | "membersOnly"
  | "status"
  | "rules"
>;

/**
 * A tournament on a list (brief §21, §26): the last day for entries first, then the days and hours, the format and who may
 * enter, the places and the fee. No count of nobody: before the first entry it says how many places there are. The fee is
 * the venue's (ADR 0006); an entry holds its place while the fee is owed.
 */
export function TournamentCard({ t, tournament: x, today: given, heading }: { t: T; heading?: CardHeading; tournament: TournamentCardData; today?: string }) {
  // The day at the venue, as entering counts it (B116); a test may give one.
  const today = given ?? venueToday(x);
  const status = tournamentStatus(x, today);
  const when = statusDate(t, status, today);
  const left = x.maxEntries - x.entered;
  const ages = agesText(t, x.ageRange);
  const taking = status.state === "open" || status.state === "closing_soon";
  return (
    <CompetitionCardFrame
      heading={heading}
      href={`/tournaments/${x.id}`}
      testId="tournament-card"
      sport={x.sport}
      name={x.name}
      badge={<StatusBadge t={t} kind="tournament" status={status} />}
      place={placeLine(x.venueName, x.area)}
      lead={
        <>
          {when && status.dateIs === "closes" && <p className={status.state === "closing_soon" ? "font-semibold text-warning" : "font-medium"}>{when}</p>}
          <p>
            {dateRange(t, x.startsOn, x.endsOn, today)} · {formatMinute(x.startMin, t.locale)}–{formatMinute(x.endMin, t.locale)}
          </p>
          {when && status.dateIs !== "closes" && <p className="text-slate-600">{when}</p>}
        </>
      }
      facts={
        <>
          {x.category !== "open" && <Fact strong>{t(`cat.${x.category}`)}</Fact>}
          <Fact>{entryKindLabel(t, x)}</Fact>
          <Fact>{tournamentFormatLabel(t, x)}</Fact>
          {x.level && <Fact>{t(`games.level.${x.level}`)}</Fact>}
          {ages && <Fact strong>{ages}</Fact>}
          {x.membersOnly && <Fact strong>{t("tour.membersOnly")}</Fact>}
        </>
      }
      foot={
        <>
          <span className="text-slate-700">
            {status.state === "waitlist"
              ? x.waitlisted > 0
                ? t("tour.waiting", { n: x.waitlisted })
                : null
              : taking
                ? x.entered === 0
                  ? t("cmp.places", { n: x.maxEntries })
                  : t.plural("cmp.placesLeft", Math.max(0, left))
                : null}
          </span>
          <span className="font-semibold text-brand-700">{x.entryFee > 0 ? t("tour.fee", { amount: x.entryFee }) : t("tour.free")}</span>
        </>
      }
    />
  );
}
