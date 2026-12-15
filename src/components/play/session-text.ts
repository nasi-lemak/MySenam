import type { Phrase, T } from "@/lib/i18n";
import { formatHour } from "@/lib/time";
import { money, shortDate } from "@/lib/region";
import type { ShownReason } from "@/lib/session-proposals";
import type { Change } from "@/lib/make-it-happen-alternatives";
import "@/lib/phrases/games";

/** A level's or an intensity's name, lower-case where the language has case ("Both intermediate"). */
const named = (t: T, key: string) => t(key as Phrase).toLocaleLowerCase(t.locale);

/** A reason two players were put together, in the reader's language: no more than the rule that was met. */
export function reasonText(t: T, r: ShownReason): string {
  const v = r.vars ?? {};
  switch (r.code) {
    case "BOTH_FREE":
      return t("session.reason.BOTH_FREE", { day: shortDate(String(v.date), t.locale, true), from: formatHour(Number(v.from), t.locale), to: formatHour(Number(v.to), t.locale) });
    case "NEAR_EACH_OTHER":
      return t("session.reason.NEAR_EACH_OTHER", { km: v.km });
    case "SAME_AREA":
      return t("session.reason.SAME_AREA", { area: v.area });
    case "LEVEL_SAME":
      return t("session.reason.LEVEL_SAME", { level: named(t, `games.level.${v.level}`) });
    case "LEVEL_NEXT":
      return t("session.reason.LEVEL_NEXT", { mine: t(`games.level.${v.mine}` as Phrase), theirs: named(t, `games.level.${v.theirs}`) });
    case "INTENSITY_SAME":
      return t("session.reason.INTENSITY_SAME", { intensity: named(t, `games.intensity.${v.intensity}`) });
    case "SHARE_FITS":
      return t("session.reason.SHARE_FITS", { share: money(Number(v.share)) });
  }
}

/** "30 minutes", "1 hour 30 minutes", "2 hours". */
export function spanText(t: T, minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h > 0 ? t.plural("alt.hours", h) : null, m > 0 ? t.plural("alt.mins", m) : null].filter(Boolean).join(" ");
}

/** What an alternative changes from the request, said. */
export function changeText(t: T, c: Change): string {
  const v = c.vars;
  switch (c.code) {
    case "LATER":
      return t("alt.LATER", { span: spanText(t, Number(v.minutes)) });
    case "EARLIER":
      return t("alt.EARLIER", { span: spanText(t, Number(v.minutes)) });
    case "AREA":
      return t("alt.AREA", { area: v.area, from: v.from, km: v.km });
    case "BUDGET":
      return t("alt.BUDGET", { more: money(Number(v.more)) });
    case "WITH_PLAYER":
      return t("alt.WITH_PLAYER", { name: v.name, share: money(Number(v.share)) });
  }
}

/** A session's day and start: "Tue 15 Dec 7:00 PM". */
export const whenText = (t: T, date: string, startMin: number) => `${shortDate(date, t.locale, true)} ${formatHour(startMin / 60, t.locale)}`;
