import Link from "next/link";
import type { T } from "@/lib/i18n";

export type CompeteSection = "tournaments" | "leagues" | "team-leagues" | "ladders";

const SECTIONS: { key: CompeteSection; label: (t: T) => string }[] = [
  { key: "tournaments", label: (t) => t("tour.title") },
  { key: "leagues", label: (t) => t("cmp.nav.leagues") },
  { key: "team-leagues", label: (t) => t("tml.title") },
  { key: "ladders", label: (t) => t("cmp.nav.ladders") },
];

/**
 * The four kinds of competition, side by side on each one's list (brief §7): Tournaments · Box leagues · Team leagues ·
 * Ladders, the current one marked for a screen reader (`aria-current`) as well as by look. Each is its own page with its
 * own address, so back, forward and a shared link work; a sport chosen goes along.
 */
export function CompeteNav({ t, current, sport }: { t: T; current: CompeteSection; sport?: string }) {
  return (
    <nav aria-label={t("cmp.nav.label")} data-testid="compete-nav">
      <ul className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:inline-flex sm:flex-wrap">
        {SECTIONS.map((s) => {
          const on = s.key === current;
          return (
            <li key={s.key}>
              <Link
                href={sport ? `/${s.key}?sport=${encodeURIComponent(sport)}` : `/${s.key}`}
                aria-current={on ? "page" : undefined}
                className={`flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-semibold transition ${
                  on ? "bg-white text-brand-800 shadow-sm ring-1 ring-brand-200" : "text-slate-600 hover:bg-white/70 hover:text-slate-900"
                }`}
              >
                {s.label(t)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
