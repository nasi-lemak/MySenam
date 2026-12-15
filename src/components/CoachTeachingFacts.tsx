import type { CoachTeaching } from "@/lib/coach-teaching-shared";
import { teachingAges, teachingLanguageName } from "@/lib/coach-teaching-shared";
import { sportLabel, type T } from "@/lib/i18n";
import "@/lib/phrases/classes";

/**
 * What a venue says a coach prefers to teach, on the coach's public card (B142; docs/features/programmes.md#what-a-coach-teaches):
 * for each activity something is said of, its levels, ages, kinds of lesson and specialities, then its qualifications as
 * declared by the venue (its staff enter them; nothing is entered at the coach's own link), said to be unverified (none
 * where none were declared); the languages they teach in, named in the reader's language; and that these are
 * preferences, not rules. Nothing at all where nothing is said, never "all levels". Server and client alike: no hooks;
 * spans, so it sits inside a line of text too.
 */
export function CoachTeachingFacts({ t, teaching, className = "" }: { t: T; teaching: CoachTeaching | undefined; className?: string }) {
  if (!teaching || (teaching.languages.length === 0 && teaching.activities.length === 0)) return null;
  return (
    <span className={`block space-y-0.5 text-xs text-slate-600 ${className}`} data-testid="coach-teaching">
      {teaching.activities.map((a) => {
        const sport = sportLabel(t, a.sport);
        const parts = [
          a.levels.map((l) => t(`games.level.${l}`)).join(", "),
          teachingAges(a) && t("coach.t.ages", { ages: teachingAges(a) }),
          a.formats.map((f) => t(`coach.t.format.${f}`)).join(", "),
          a.specialities && t("coach.t.special", { list: a.specialities }),
        ].filter(Boolean);
        const qualified = a.qualifications && t("coach.t.qualified", { list: a.qualifications });
        return (
          <span key={a.sport} className="block">
            {parts.length > 0 ? t("coach.t.activity", { sport, list: parts.join(" · ") }) : qualified && t("coach.t.activity", { sport, list: qualified })}
            {parts.length > 0 && qualified && <span className="block">{qualified}</span>}
          </span>
        );
      })}
      {teaching.languages.length > 0 && <span className="block">{t("coach.t.speaks", { list: teaching.languages.map((l) => teachingLanguageName(l, t.locale)).join(", ") })}</span>}
      <span className="block text-slate-500">{t("coach.t.note")}</span>
    </span>
  );
}
