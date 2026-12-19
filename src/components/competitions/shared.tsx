import Link from "next/link";
import type { ReactNode } from "react";
import { ActivityGlyph } from "@/components/Glyph";
import { errorText, translateError, type ErrorCode, type RefusalBody, type T } from "@/lib/i18n";
import { tournamentStatus, type CompetitionState, type CompetitionStatus, type TournamentStatusInput } from "@/lib/competition-status";
import { formatMinute } from "@/lib/interval";
import { longDate, shortDate } from "@/lib/region";
import "@/lib/phrases/competitions";
// `refusalText` says a refusal by its code: the refusals are in this part.
import "@/lib/phrases/errors";

/**
 * What every competition card shares (docs/features/tournaments.md#finding-competitions): one frame, one status badge and one
 * way of writing dates, so the four kinds read as one family while each card leads with what its own decision needs. Plain
 * components that take the page's `t`: they render on the server (the list pages, the Play page) and in the browser alike.
 */

export type CompetitionKind = "tournament" | "league" | "team_league" | "ladder";

/** A day in the visitor's language: "Sat, 12 Dec", with the year only when it is not this year's. */
export function cardDate(t: T, date: string, today: string, weekday = false): string {
  return date.slice(0, 4) === today.slice(0, 4) ? shortDate(date, t.locale, weekday) : longDate(date, t.locale, weekday);
}

/**
 * A refusal in the visitor's language, its day in words: a refusal that carries a `date` (YYYY-MM-DD, "not played until
 * …") says it as `longDate` writes it ("Sat, 20 Feb 2027"), in English too, never as stored (B335).
 */
export function refusalText(t: T, out: RefusalBody): string {
  const date = out.vars?.date;
  if (out.code && typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date))
    return errorText(t, out.code as ErrorCode, { ...out.vars, date: longDate(date, t.locale) });
  return translateError(t, out) || (out.error ?? "");
}

/** One day ("Sat, 12 Dec") or a span of days ("12 Dec – 14 Dec"). */
export function dateRange(t: T, from: string, to: string, today: string): string {
  return from === to ? cardDate(t, from, today, true) : `${cardDate(t, from, today)} – ${cardDate(t, to, today)}`;
}

/** A tournament's days and hours: "Sat, 12 Dec, 09:00–18:00", or "12 Dec to 14 Dec, 09:00–18:00 each day". */
export function tournamentWhen(t: T, x: { startsOn: string; endsOn: string; startMin: number; endMin: number }, today: string): string {
  const start = formatMinute(x.startMin, t.locale);
  const end = formatMinute(x.endMin, t.locale);
  return x.startsOn === x.endsOn
    ? t("tour.whenOne", { day: cardDate(t, x.startsOn, today, true), start, end })
    : t("tour.when", { from: cardDate(t, x.startsOn, today), to: cardDate(t, x.endsOn, today), start, end });
}

/**
 * A tournament as a WhatsApp message: its name, venue and dates in the reader's language, and the page to enter at while it
 * takes entries, by the status its card and page show, counted on the venue's day (never "entries are open" once they have
 * closed, B117), or the live board once the draw is made. Only what the public page already shows.
 */
export function tournamentShareText(
  t: T,
  x: TournamentStatusInput & { id: number; name: string; venueName: string; format: string; startMin: number; endMin: number },
  today: string,
  origin: string
): string {
  if (x.status === "drawn" && x.format !== "performance") return t("tour.shareLive", { name: x.name, venue: x.venueName, link: `${origin}/tournaments/${x.id}/live` });
  const state = tournamentStatus(x, today).state;
  const open = state === "open" || state === "closing_soon";
  return t(open ? "tour.shareOpen" : "tour.share", { name: x.name, venue: x.venueName, when: tournamentWhen(t, x, today), link: `${origin}/tournaments/${x.id}` });
}

/** The status in words, as the kind of competition says it: a tournament takes entries, a league or ladder players, a team league teams. */
export function statusLabel(t: T, kind: CompetitionKind, s: CompetitionStatus): string {
  switch (s.state) {
    case "open":
      return kind === "tournament" ? t("tour.status.open") : kind === "team_league" ? t("tml.status.forming") : t("cmp.status.players");
    case "closing_soon":
      return t("cmp.status.closingSoon");
    case "full":
      return t("cmp.status.full");
    case "waitlist":
      return t("cmp.status.waitlist");
    case "closed":
      return t("tour.status.closed");
    case "in_progress":
      return kind === "league" ? t("cmp.status.seasonOn") : t("cmp.status.inProgress");
    case "finished":
      return t("tour.status.finished");
    case "cancelled":
      return t("tour.status.cancelled");
    case "stopped":
      return t("tml.status.closed");
  }
}

/** The status's date in words: "Entries close Thu, 10 Dec", "Starts 12 Dec"; null where it has none. */
export function statusDate(t: T, s: CompetitionStatus, today: string): string | null {
  if (!s.date || !s.dateIs) return null;
  if (s.dateIs === "closes") return s.date === today ? t("cmp.date.closesToday") : t("tour.entriesClose", { date: cardDate(t, s.date, today, true) });
  const date = cardDate(t, s.date, today);
  return s.dateIs === "starts"
    ? t("cmp.date.starts", { date })
    : s.dateIs === "ends"
      ? t("cmp.date.ends", { date })
      : s.dateIs === "ended"
        ? t("cmp.date.ended", { date })
        : t("cmp.date.started", { date });
}

const TONE: Record<CompetitionState, string> = {
  open: "bg-success-soft text-success",
  closing_soon: "bg-warning-soft text-warning",
  full: "bg-warning-soft text-warning",
  waitlist: "bg-warning-soft text-warning",
  closed: "bg-slate-100 text-slate-700",
  in_progress: "bg-brand-50 text-brand-700",
  finished: "bg-slate-100 text-slate-700",
  cancelled: "bg-danger-soft text-danger",
  stopped: "bg-slate-100 text-slate-700",
};

/** The status as a badge: its words carry it, the colour only repeats them. */
export function StatusBadge({ t, kind, status }: { t: T; kind: CompetitionKind; status: CompetitionStatus }) {
  return (
    <span data-testid="competition-status" data-state={status.state} className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[status.state]}`}>
      {statusLabel(t, kind, status)}
    </span>
  );
}

/** A small fact on a card: a format, a level, who may enter. */
export function Fact({ children, strong = false }: { children: ReactNode; strong?: boolean }) {
  return (
    <li className={`inline-block rounded-full px-2 py-0.5 first-letter:uppercase ${strong ? "bg-brand-50 font-medium text-brand-800" : "bg-slate-100 text-slate-700"}`}>
      {children}
    </li>
  );
}

/** Ages a competition is for, as entered: "Ages 12 to 17", "Ages 40 and over"; null for any age. */
export function agesText(t: T, range: { min: number | null; max: number | null } | null): string | null {
  if (!range || (range.min === null && range.max === null)) return null;
  const { min, max } = range;
  return min !== null && max !== null ? t("tour.agesBetween", { min, max }) : min !== null ? t("tour.agesOver", { min }) : t("tour.agesUnder", { max: max ?? 0 });
}

/**
 * The frame of a competition card: the whole card is the link to the competition, its name a heading, the status badge
 * beside it, where it is, then the lines the decision needs (`lead`), the facts, and a foot (places, the fee). Its
 * heading is an h2 on a list page and one level below its section elsewhere (`heading`, the Play hub).
 */
export type CardHeading = "h2" | "h3" | "h4";

export function CompetitionCardFrame({
  href,
  sport,
  name,
  badge,
  place,
  lead,
  facts,
  foot,
  testId,
  heading: H = "h2",
}: {
  href: string;
  sport: string;
  name: string;
  badge: ReactNode;
  place: string;
  lead: ReactNode;
  facts: ReactNode;
  foot?: ReactNode;
  testId: string;
  heading?: CardHeading;
}) {
  return (
    <Link
      href={href}
      data-testid={testId}
      className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-brand-500 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      <div className="flex items-start justify-between gap-2">
        <H className="text-lg font-semibold text-slate-900">
          <ActivityGlyph sport={sport} /> {name}
        </H>
        {badge}
      </div>
      <p className="mt-1 text-sm text-slate-600">{place}</p>
      <div className="mt-2 space-y-0.5 text-sm text-slate-700">{lead}</div>
      <ul className="mt-3 flex flex-wrap gap-2 text-xs">{facts}</ul>
      {foot && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-sm">{foot}</div>}
    </Link>
  );
}

/** Where it is: the venue, and its area where there is one. */
export function placeLine(venueName: string, area: string | null | undefined): string {
  return area ? `${venueName} · 📍 ${area}` : venueName;
}
