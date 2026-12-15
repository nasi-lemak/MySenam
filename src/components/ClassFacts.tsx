import type { T } from "@/lib/i18n";
import type { ClassSession } from "@/lib/types";
import { shortDate } from "@/lib/region";
import "@/lib/phrases/classes";

type Facts = Pick<ClassSession, "level" | "ageMin" | "ageMax" | "description" | "equipment" | "equipmentNote" | "priorityEndsOn">;

/** The class's ages in words ("Ages 8 to 12", "Ages 8 and over", "Ages 12 and under"), or null for any age. */
export function agesWords(t: T, c: Pick<Facts, "ageMin" | "ageMax">): string | null {
  const min = c.ageMin ?? null;
  const max = c.ageMax ?? null;
  if (min !== null && max !== null) return t("tour.agesBetween", { min, max });
  if (min !== null) return t("tour.agesOver", { min });
  if (max !== null) return t("tour.agesUnder", { max });
  return null;
}

/**
 * What a class says about itself, for customers (docs/features/programmes.md#what-a-class-says-about-itself): its level, ages
 * and equipment as small labels, and its description (clamped on a card, whole in `full`, with the equipment note), and
 * "current students first until …" while its next-term window lasts (`today`, the reader's date). No hooks: the venue's page
 * (a server page) and the classes page both use it.
 */
export function ClassFacts({ t, session, full = false, today }: { t: T; session: Facts; full?: boolean; today: string }) {
  const level = session.level ? (session.level === "all" ? t("cdt.level.all") : t(`games.level.${session.level}`)) : null;
  const ages = agesWords(t, session);
  const equipment = session.equipment ? t(`cdt.equip.${session.equipment}`) : null;
  const first = session.priorityEndsOn && session.priorityEndsOn >= today ? session.priorityEndsOn : null;
  if (!level && !ages && !equipment && !session.description && !first) return null;
  const chip = "rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700";
  return (
    <div className="mt-1 space-y-1" data-testid="class-facts">
      <div className="flex flex-wrap gap-1.5">
        {level && <span className={chip} data-testid="class-level">{level}</span>}
        {ages && <span className={chip} data-testid="class-ages">{ages}</span>}
        {equipment && <span className={chip} data-testid="class-equipment">{equipment}</span>}
        {first && (
          <span className="rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-800" data-testid="class-priority">
            {t("cdt.priority", { date: shortDate(first, t.locale, true) })}
          </span>
        )}
      </div>
      {session.description && (
        <p className={`whitespace-pre-line text-sm text-slate-600 ${full ? "" : "line-clamp-2"}`} data-testid="class-description">
          {session.description}
        </p>
      )}
      {full && session.equipment && session.equipmentNote && <p className="text-xs text-slate-500" data-testid="class-equipment-note">{session.equipmentNote}</p>}
    </div>
  );
}
