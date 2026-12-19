import Link from "next/link";
import type { Phrase, T } from "@/lib/i18n";
import { ACTIVITY_CATEGORIES, BUILTIN_ACTIVITIES } from "@/lib/activity-catalogue";
import { BUSINESS_TYPES, composeTypes } from "@/lib/guide/business-types";
import { activityName, typeName } from "@/lib/guide/public/present";
import type { Selection } from "@/lib/guide/public/select";
import { BUSINESS_TONES } from "@/lib/icons/glyphs";
import { ActivityGlyph, GlyphTile } from "@/components/Glyph";
import PickerLive from "./PickerLive";
import { ctaCount } from "@/lib/venue-sales-events";

/**
 * The picker: the kinds of business, several at once, and the activities to
 * refine by (docs/features/venue-guide.md#the-public-guide).
 *
 * A plain form that asks the same page again (`GET /for-venues?types=…`): it
 * works with no script at all, and what it asks for is in the address, so a
 * choice can be shared, bookmarked and reloaded. Every box is inside its own
 * label, with a target well over 24 pixels, and a chosen card says so by its
 * tick, its border and its fill, never by colour alone. Nothing here writes
 * anything. The answer opens at the explanation (`#fit-result`), not back at
 * the top of the picker, so the change is the first thing seen; the browser
 * keeps the action's fragment on a `GET` form, so this needs no script either.
 *
 * On a phone the first kinds are shown and the rest open with *Show all*, a
 * box with no name that the form never sends, read by the style sheet alone; a
 * chosen kind is never folded away. An activity a chosen kind already brings
 * is shown ticked, *Included with …*, and not sent (the guide adds a kind's
 * own activities itself); one the visitor ticked as well is kept in a hidden
 * field, so taking the kind off later never drops it (`PickerLive`).
 */

const SHOWN_ON_PHONE = 6;
const CARD =
  "flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 hover:border-brand-600 has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50 has-[:checked]:ring-1 has-[:checked]:ring-brand-600 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-500";
const BOX =
  "flex min-h-10 pointer-coarse:min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm hover:border-brand-600 has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50 has-[:disabled]:cursor-default has-[:disabled]:hover:border-brand-600";

/**
 * `guidesHeading` is the level of the guides list's heading: an h3 under the sales page's own h2, an h2 where the
 * picker sits straight under the page's h1 (a choice's result), so headings never skip a level.
 */
export default function FitPicker({ selection, t, guidesHeading = "h3" }: { selection: Selection; t: T; guidesHeading?: "h2" | "h3" }) {
  const GuidesHeading = guidesHeading;
  const types = new Set<string>(selection.types);
  const own = new Set(selection.activities);
  // What the chosen kinds bring, and the first kind that brings each.
  const brought = new Map<string, string>();
  for (const a of composeTypes(selection.types).activities) {
    const by = a.from[0];
    if (by && !brought.has(a.key)) brought.set(a.key, typeName(t, by));
  }
  const refining = own.size > 0;
  return (
    <div className="space-y-5">
      <form id="fit-picker" method="get" action="/for-venues#fit-result" className="group/picker scroll-mt-20 space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className="mb-3 p-0 font-semibold text-slate-900">{t("fit.picker.legend")}</legend>
          <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 lg:grid-cols-3">
            {BUSINESS_TYPES.map((b, i) => (
              <li key={b.id} className={i < SHOWN_ON_PHONE ? "" : "max-sm:hidden max-sm:has-[:checked]:block group-has-[#fit-more:checked]/picker:max-sm:block"}>
                <label className={CARD}>
                  <GlyphTile name={`business/${b.id}`} tone={BUSINESS_TONES[b.id]} size={36} />
                  <span className="flex-1">{t(b.titleKey)}</span>
                  <input type="checkbox" name="types" value={b.id} defaultChecked={types.has(b.id)} className="h-5 w-5 shrink-0 accent-brand-700" />
                </label>
              </li>
            ))}
          </ul>
          <label className="mt-2 inline-flex min-h-10 pointer-coarse:min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-brand-800 sm:hidden">
            <input type="checkbox" id="fit-more" className="h-4 w-4 accent-brand-700" />
            {t("fv.pick.more", { n: BUSINESS_TYPES.length })}
          </label>
        </fieldset>
        <details open={refining} className="rounded-xl border border-slate-200 px-3 py-2">
          <summary className="min-h-10 pointer-coarse:min-h-11 cursor-pointer py-2 font-semibold text-slate-900">{t("fit.picker.activities")}</summary>
          <p className="m-0 mt-1 text-sm text-slate-600">{t("fit.picker.activitiesHint")}</p>
          <div className="mt-3 space-y-4">
            {ACTIVITY_CATEGORIES.map((cat) => {
              const rows = BUILTIN_ACTIVITIES.filter((a) => a.category === cat);
              if (rows.length === 0) return null;
              return (
                <fieldset key={cat} className="m-0 min-w-0 border-0 p-0">
                  <legend className="mb-1 p-0 text-sm font-medium text-slate-600">{t(`fit.cat.${cat}` as Phrase)}</legend>
                  <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 lg:grid-cols-3">
                    {rows.map((a) => {
                      const by = brought.get(a.key);
                      return (
                        <li key={a.key}>
                          <label className={BOX}>
                            {by ? (
                              <input type="checkbox" value={a.key} defaultChecked disabled data-name="activities" className="h-4 w-4 shrink-0 accent-brand-700" />
                            ) : (
                              <input type="checkbox" name="activities" value={a.key} defaultChecked={own.has(a.key)} className="h-4 w-4 shrink-0 accent-brand-700" />
                            )}
                            <ActivityGlyph sport={a.key} className="text-slate-600" />
                            <span className="flex flex-col">
                              <span data-label>{activityName(t, a.key)}</span>
                              <span data-included className="text-xs font-normal text-slate-600">
                                {by ? t("fv.pick.included", { type: by }) : ""}
                              </span>
                            </span>
                          </label>
                          {by && own.has(a.key) && <input type="hidden" name="activities" value={a.key} data-kept="" />}
                        </li>
                      );
                    })}
                  </ul>
                </fieldset>
              );
            })}
          </div>
        </details>
        <PickerLive
          formId="fit-picker"
          typeActivities={Object.fromEntries(BUSINESS_TYPES.map((b) => [b.id, b.activities]))}
          typeNames={Object.fromEntries(BUSINESS_TYPES.map((b) => [b.id, t(b.titleKey)]))}
          includedText={t("fv.pick.included", { type: "{type}" })}
          summaryText={t("fv.pick.summary", { list: "{list}" })}
          noneText={t("fv.pick.summaryNone")}
          locale={t.locale}
        />
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" data-count={ctaCount("picker-submit")} className="inline-flex min-h-11 items-center rounded-lg bg-brand-700 px-5 font-semibold text-white hover:bg-brand-800">
            {t("fit.picker.submit")}
          </button>
          <Link href="/for-venues#fit-picker" className="inline-flex min-h-10 pointer-coarse:min-h-11 items-center rounded-md px-2 text-sm font-medium text-brand-800 underline">
            {t("fit.picker.clear")}
          </Link>
        </div>
      </form>
      <nav aria-labelledby="fit-guides-h">
        <GuidesHeading id="fit-guides-h" className="m-0 text-sm font-semibold text-slate-700">
          {t("fv.guides.title")}
        </GuidesHeading>
        <ul className="m-0 mt-2 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-sm">
          {BUSINESS_TYPES.map((b) => (
            <li key={b.id}>
              <Link href={`/for-venues/${b.id}`} data-count={ctaCount("industry-guide")} className="inline-flex min-h-9 pointer-coarse:min-h-11 items-center text-brand-800 underline underline-offset-2 hover:text-brand-900">
                {t(b.titleKey)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
