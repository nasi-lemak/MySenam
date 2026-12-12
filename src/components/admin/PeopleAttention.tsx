"use client";

import type { PeopleAttention as PeopleData } from "@/lib/people-attention";
import { money } from "@/lib/region";
import { formatHour } from "@/lib/time";
import { useStaffT } from "./StaffLanguage";

/** How many lines the people block has, so the needs-attention panel knows whether it has anything to show. */
export function peopleLineCount(d: PeopleData | null | undefined): number {
  if (!d) return 0;
  const n = d.noShow;
  return (
    (n ? (n.answersWaiting > 0 ? 1 : 0) + (n.legacyPlatform > 0 ? 1 : 0) + n.hosts.length : 0) +
    (d.expiring.length > 0 ? 1 : 0) +
    (d.low.length > 0 ? 1 : 0) +
    (d.strikes.length > 0 ? 1 : 0) +
    (d.coaches.length > 0 ? 1 : 0) +
    ((d.noGuardian?.length ?? 0) > 0 ? 1 : 0) +
    ((d.overCap?.length ?? 0) > 0 ? 1 : 0)
  );
}

const EXPIRY_DAYS = 14;

/**
 * What staff should look at about people (lib/people-attention.ts, ADR 0072): players' answers to hosts' no-show marks waiting for a
 * decision (decided in the No-show marks panel, `NoShowMarksPanel`), passes, memberships and vouchers about to end, passes nearly used,
 * strikes and numbers at the limit, coaches who cannot be told of their lessons, (managers and the owner) children on teams whom
 * nobody acts for now, by team and since when, nothing of the child (ADR 0102), and open games with more places than their
 * booking's players (B151), by the booking's code.
 */
export function PeopleAttention({ data }: { data: PeopleData }) {
  const t = useStaffT();
  const n = data.noShow;
  return (
    <div className="mb-3 space-y-2 rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm text-amber-900" data-testid="people-attention">
      <strong>{t("ppls.title")}</strong>
      {n && n.answersWaiting > 0 && <p>{t.plural("ppls.ns.answers", n.answersWaiting, { days: n.oldestWaitingDays })}</p>}
      {n && n.legacyPlatform > 0 && <p>{t.plural("ppls.ns.legacy", n.legacyPlatform)}</p>}
      {n?.hosts.map((h) => (
        <p key={h.hostId}>{t("ppls.ns.host", { name: h.name, marked: h.marked, reversed: h.reversed })}</p>
      ))}
      {n && (n.answersWaiting > 0 || n.legacyPlatform > 0 || n.hosts.length > 0) && <p className="text-xs">{t("ppls.ns.where")}</p>}
      {data.expiring.length > 0 && (
        <div data-testid="people-expiring">
          <p className="font-semibold">{t.plural("ppls.exp.title", data.expiring.length, { days: EXPIRY_DAYS })}</p>
          <ul className="mt-0.5 space-y-0.5 text-xs">
            {data.expiring.slice(0, 15).map((x) => (
              <li key={`${x.kind}${x.id}`}>
                {x.kind === "pass"
                  ? t("ppls.exp.pass", { code: x.code, what: x.what, holder: x.holder ?? "", left: x.left ?? 0, date: x.expiresOn, venue: x.venueName })
                  : x.kind === "membership"
                    ? t("ppls.exp.membership", { code: x.code, holder: x.holder ?? "", date: x.expiresOn, venue: x.venueName })
                    : t("ppls.exp.voucher", { code: x.code, amount: money(x.left ?? 0), date: x.expiresOn, venue: x.venueName })}{" "}
                {x.kind !== "voucher" && (x.told ? t("ppls.exp.told") : t("ppls.exp.notTold"))}
              </li>
            ))}
          </ul>
          <p className="mt-0.5 text-xs">{t("ppls.exp.help")}</p>
        </div>
      )}
      {data.low.length > 0 && (
        <div data-testid="people-low">
          <p className="font-semibold">{t.plural("ppls.low.title", data.low.length)}</p>
          <ul className="mt-0.5 space-y-0.5 text-xs">
            {data.low.slice(0, 15).map((x) => (
              <li key={x.id}>{t("ppls.low.line", { code: x.code, what: x.what, holder: x.holder ?? "", left: x.left, date: x.expiresOn, venue: x.venueName })}</li>
            ))}
          </ul>
        </div>
      )}
      {data.strikes.length > 0 && (
        <div data-testid="people-strikes">
          <p className="font-semibold">{t("ppls.str.title")}</p>
          <ul className="mt-0.5 space-y-0.5 text-xs">
            {data.strikes.slice(0, 20).map((x) => (
              <li key={`${x.venueId}-${x.phone}`}>
                {t("ppls.str.line", { name: x.name, phone: x.phone, strikes: x.strikes, limit: x.limit, venue: x.venueName, date: x.lastOn })}{" "}
                {x.out && <span className="font-semibold text-red-700">{t("ppls.str.out")}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {data.coaches.length > 0 && (
        <div data-testid="people-coaches">
          <p className="font-semibold">{t.plural("ppls.coach.title", data.coaches.length)}</p>
          <ul className="mt-0.5 space-y-0.5 text-xs">
            {data.coaches.map((c) => (
              <li key={c.coachId}>
                {t("ppls.coach.line", { coach: c.coach, venue: c.venueName, lessons: c.lessons, date: c.firstDate })} {c.hasLink && t("ppls.coach.link")}
              </li>
            ))}
          </ul>
          <p className="mt-0.5 text-xs">{t("ppls.coach.help")}</p>
        </div>
      )}
      {data.noGuardian && data.noGuardian.length > 0 && (
        <div data-testid="people-no-guardian">
          <p className="font-semibold">{t.plural("ppls.ng.title", data.noGuardian.length)}</p>
          <ul className="mt-0.5 space-y-0.5 text-xs">
            {data.noGuardian.slice(0, 20).map((x, i) => (
              <li key={`${x.teamId}-${i}`}>
                {x.venueName ? t("ppls.ng.lineVenue", { team: x.team, venue: x.venueName, date: x.since.slice(0, 10) }) : t("ppls.ng.line", { team: x.team, date: x.since.slice(0, 10) })}
              </li>
            ))}
          </ul>
          <p className="mt-0.5 text-xs">{t("ppls.ng.help")}</p>
        </div>
      )}
      {(data.overCap?.length ?? 0) > 0 && (
        <div data-testid="people-over-cap">
          <p className="font-semibold">{t.plural("ppls.cap.title", data.overCap.length)}</p>
          <ul className="mt-0.5 space-y-0.5 text-xs">
            {data.overCap.map((x) => (
              <li key={x.gameId}>
                {t("ppls.cap.line", {
                  code: x.bookingCode,
                  venue: x.venueName,
                  court: x.courtName,
                  date: x.date,
                  time: formatHour(x.startMin / 60, t.locale),
                  inGame: x.inGame,
                  booked: x.booked,
                  places: x.places,
                })}
              </li>
            ))}
          </ul>
          <p className="mt-0.5 text-xs">{t("ppls.cap.help")}</p>
        </div>
      )}
    </div>
  );
}
