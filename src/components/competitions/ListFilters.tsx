import Link from "next/link";
import type { ReactNode } from "react";
import { ActivityGlyph } from "@/components/Glyph";
import { buttonClass } from "@/components/ui/Button";
import { type CompetitionList, FEE_STEPS, LEVELS, listAddress, moreOn, narrowedBy, TOURNAMENT_FORMATS } from "@/lib/competition-filters";
import { sportLabel, type T } from "@/lib/i18n";
import { CATEGORIES } from "@/lib/who-shared";

/**
 * A list page's filters as links (docs/features/tournaments.md#finding-competitions): each choice is an address, so back and
 * forward step through them and a link shared opens the same list. Only filters the list's query honours are offered.
 */

export interface Chip {
  key: string;
  label: ReactNode;
  href: string;
  on: boolean;
}

/** One row of choices, named for a screen reader; the one in force marked `aria-current`. */
export function ChipRow({ label, chips, testId }: { label: string; chips: Chip[]; testId?: string }) {
  return (
    <nav aria-label={label} data-testid={testId}>
      <ul className="flex flex-wrap gap-2">
        {chips.map((c) => (
          <li key={c.key}>
            <Link
              href={c.href}
              aria-current={c.on ? "true" : undefined}
              className={`inline-flex min-h-11 items-center sm:min-h-9 pointer-coarse:min-h-11 gap-1 rounded-full px-3 text-sm font-medium ${
                c.on ? "bg-brand-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-brand-400"
              }`}
            >
              {c.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * The sport chips: every sport the list has anything for, and "All sports". Shown where there is a choice to make (more
 * than one sport), and always while a sport is chosen, so it can be undone. `href` builds a sport's address, the other
 * filters kept.
 */
export function SportChips({ t, sports, current, href }: { t: T; sports: string[]; current?: string; href: (sport?: string) => string }) {
  const shown = current && !sports.includes(current) ? [...sports, current] : sports;
  if (shown.length <= 1 && !current) return null;
  return (
    <ChipRow
      label={t("cmp.filter.sport")}
      testId="sport-chips"
      chips={[
        { key: "", label: t("games.allSports"), href: href(undefined), on: !current },
        ...shown.map((s) => ({
          key: s,
          label: (
            <>
              <ActivityGlyph sport={s} /> {sportLabel(t, s)}
            </>
          ),
          href: href(s),
          on: s === current,
        })),
      ]}
    />
  );
}

interface Choice {
  param: string;
  label: string;
  options: { value: string; label: string }[];
}

const FIELD = "mt-1 block min-h-11 rounded-md border border-slate-300 bg-white px-2 text-sm focus:border-brand-500 focus:outline-none sm:min-h-9 pointer-coarse:min-h-11";

/** The choices behind *More filters* for a list: only those its query honours (lib/competition-filters.ts). */
function moreChoices(t: T, list: CompetitionList): Choice[] {
  const any = { value: "", label: t("cmp.filter.any") };
  const level: Choice = {
    param: "level",
    label: t("cmp.filter.level"),
    options: [{ value: "", label: t("games.anyLevel") }, ...LEVELS.map((l) => ({ value: l, label: t(`games.level.${l}`) }))],
  };
  switch (list) {
    case "tournaments":
      return [
        {
          param: "entries",
          label: t("cmp.filter.entries"),
          options: [
            { value: "", label: t("cmp.filter.anyEntries") },
            { value: "open", label: t("tour.status.open") },
            { value: "soon", label: t("cmp.status.closingSoon") },
          ],
        },
        { param: "places", label: t("cmp.filter.places"), options: [any, { value: "left", label: t("cmp.filter.placesLeft") }] },
        {
          param: "format",
          label: t("cmp.filter.format"),
          options: [
            { value: "", label: t("cmp.filter.anyFormat") },
            ...TOURNAMENT_FORMATS.map((f) => ({ value: f.param, label: f.kind === "team" ? t("cmp.format.team") : f.kind === "pair" ? t("tour.doubles") : t("tour.singles") })),
          ],
        },
        { param: "category", label: t("cmp.filter.category"), options: [any, ...CATEGORIES.map((c) => ({ value: c, label: t(`cat.${c}`) }))] },
        level,
        {
          param: "fee",
          label: t("cmp.filter.fee"),
          options: [
            any,
            ...FEE_STEPS.map((n) => (n === 0 ? { value: "free", label: t("tour.free") } : { value: String(n), label: t("cmp.filter.feeUpTo", { amount: n }) })),
          ],
        },
      ];
    case "leagues":
      return [
        { param: "entries", label: t("cmp.filter.entries"), options: [{ value: "", label: t("cmp.filter.anyEntries") }, { value: "open", label: t("cmp.filter.leagForming") }] },
        {
          param: "format",
          label: t("cmp.filter.formatPair"),
          options: [
            { value: "", label: t("cmp.filter.anyFormat") },
            { value: "singles", label: t("tour.singles") },
            { value: "doubles", label: t("tour.doubles") },
          ],
        },
        level,
      ];
    case "team-leagues":
      return [
        { param: "entries", label: t("cmp.filter.entries"), options: [{ value: "", label: t("cmp.filter.anyEntries") }, { value: "open", label: t("tml.status.forming") }] },
        {
          param: "legs",
          label: t("cmp.filter.legs"),
          options: [any, { value: "1", label: t("tml.legs.1") }, { value: "2", label: t("tml.legs.2") }],
        },
        level,
        { param: "members", label: t("cmp.filter.members"), options: [any, { value: "no", label: t("cmp.filter.notMembers") }] },
      ];
    case "ladders":
      return [
        {
          param: "audience",
          label: t("cmp.filter.audience"),
          options: [any, { value: "adults", label: t("ldp.audience.adults") }, { value: "juniors", label: t("ldp.audience.juniors") }],
        },
        {
          param: "who",
          label: t("cmp.filter.who"),
          options: [any, { value: "women", label: t("cmp.filter.whoWomen") }, { value: "men", label: t("cmp.filter.whoMen") }],
        },
      ];
  }
}

function Select({ choice, value }: { choice: Choice; value: string | undefined }) {
  // A value in the address that is no longer offered (an area with nothing left) stays chosen, so it can be undone.
  const options = value && !choice.options.some((o) => o.value === value) ? [...choice.options, { value, label: value }] : choice.options;
  return (
    <label className="text-sm font-medium text-slate-700">
      {choice.label}
      <select name={choice.param} defaultValue={value ?? ""} className={FIELD}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * A list's filters beyond the sport (docs/features/tournaments.md#finding-competitions): a form whose address is the list's,
 * so a search is a link that can be shared, reloaded and stepped back through, and works with no script. The area and the
 * dates (a ladder's venue) are in view; the rarer choices are behind *More filters*, open while any of them is on. Every
 * choice is one the list's function applies in its own query, before its limit.
 */
export function CompetitionFilters({
  t,
  list,
  chosen,
  areas,
  venues = [],
}: {
  t: T;
  list: CompetitionList;
  /** The choices in force (`readListQuery`). */
  chosen: Record<string, string>;
  /** The areas the list has anything in, for the sport chosen. */
  areas: string[];
  /** A ladder list's venues. */
  venues?: { id: number; name: string }[];
}) {
  const more = moreOn(chosen);
  const dated = list === "tournaments" || list === "leagues";
  const area: Choice = { param: "area", label: t("cmp.filter.area"), options: [{ value: "", label: t("cmp.filter.anyArea") }, ...areas.map((a) => ({ value: a, label: a }))] };
  const venue: Choice = {
    param: "venue",
    label: t("cmp.filter.venue"),
    options: [{ value: "", label: t("cmp.filter.anyVenue") }, ...venues.map((v) => ({ value: String(v.id), label: v.name }))],
  };
  return (
    <form method="get" action={`/${list}`} data-testid="list-filters" className="space-y-3">
      {chosen.sport && <input type="hidden" name="sport" value={chosen.sport} />}
      <div className="flex flex-wrap items-end gap-3">
        {(areas.length > 1 || chosen.area) && <Select choice={area} value={chosen.area} />}
        {list === "ladders" && (venues.length > 1 || chosen.venue) && <Select choice={venue} value={chosen.venue} />}
        {dated && (
          <fieldset className="flex flex-wrap items-end gap-3">
            <legend className="sr-only">{t("cmp.filter.dates")}</legend>
            <label className="text-sm font-medium text-slate-700">
              {t("cmp.filter.from")}
              <input type="date" name="from" defaultValue={chosen.from ?? ""} className={FIELD} />
            </label>
            <label className="text-sm font-medium text-slate-700">
              {t("cmp.filter.to")}
              <input type="date" name="to" defaultValue={chosen.to ?? ""} min={chosen.from} className={FIELD} />
            </label>
          </fieldset>
        )}
      </div>
      <details open={more > 0} data-testid="more-filters">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-brand-700 underline sm:min-h-9 pointer-coarse:min-h-11">
          {more > 0 ? t("search.moreFiltersOn", { n: more }) : t("search.moreFilters")}
        </summary>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          {moreChoices(t, list).map((c) => (
            <Select key={c.param} choice={c} value={chosen[c.param]} />
          ))}
        </div>
      </details>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={buttonClass({ variant: "primary", size: "md" })}>
          {t("cmp.filter.show")}
        </button>
        {narrowedBy(chosen) > 0 && (
          <Link href={listAddress(list, chosen.sport ? { sport: chosen.sport } : {})} className="text-sm font-medium text-brand-700 underline">
            {t("cmp.empty.clear")}
          </Link>
        )}
      </div>
    </form>
  );
}
