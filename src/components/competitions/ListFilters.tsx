import Link from "next/link";
import type { ReactNode } from "react";
import { ActivityGlyph } from "@/components/Glyph";
import { sportLabel, type T } from "@/lib/i18n";

/**
 * A list page's filters as links (docs/features/tournaments.md#finding-competitions): each choice is an address, so back and
 * forward step through them and a link shared opens the same list. Only filters the list's query honours are offered.
 */

/** The address of a list with these filters, the empty ones left out, in a fixed order. */
export function listHref(path: string, params: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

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
              className={`inline-flex min-h-9 items-center gap-1 rounded-full px-3 text-sm font-medium ${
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
