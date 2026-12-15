"use client";

import type { Answer, AnswerValue } from "@/lib/report-answers";
import { intlTag, money, shortDate } from "@/lib/region";
import type { StaffT } from "@/lib/staff-i18n";
import { useStaffT } from "./StaffLanguage";

/** An amount as the reports show it: whole ringgit without cents. */
const amount = (n: number) => {
  const r = Math.round(n * 100) / 100;
  const cents = Number.isInteger(r) ? 0 : 2;
  return money(r.toLocaleString(intlTag("en"), { minimumFractionDigits: cents, maximumFractionDigits: cents }));
};

/** A section's one-sentence answer (lib/report-answers.ts) in the reader's language: its values formatted, then the phrase. */
export function sayAnswer(t: StaffT, answer: Answer): string {
  const show = (v: AnswerValue): string =>
    "money" in v
      ? amount(v.money)
      : "count" in v
        ? v.count.toLocaleString(intlTag(t.locale))
        : "percent" in v
          ? v.percent.toLocaleString(intlTag(t.locale), { style: "percent", maximumFractionDigits: 0 })
          : "date" in v
            ? shortDate(v.date, t.locale, true)
            : "phrase" in v
              ? t(v.phrase)
              : v.text;
  const vars = Object.fromEntries(Object.entries(answer.vars).map(([k, v]) => [k, show(v)]));
  return answer.n === undefined ? t(answer.stem as Parameters<StaffT>[0], vars) : t.plural(answer.stem, answer.n, vars);
}

export function ReportAnswer({ answer }: { answer: Answer }) {
  const t = useStaffT();
  return <>{sayAnswer(t, answer)}</>;
}
