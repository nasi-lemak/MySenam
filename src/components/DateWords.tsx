"use client";

import { useT } from "@/components/Language";
import { longDate } from "@/lib/region";

/**
 * A date field's date written out in the site's language beside it ("Sat, 5 Dec 2026"). The field itself shows the browser's
 * own format (12/05/2026 in an English-US browser), which reads the other way round here; this says which day it is.
 *
 * It sits inside the field's label, so it is drawn by CSS from `data-words` rather than written as text: the label's own text,
 * and so the field's name, stays what it was, and screen readers (which read the field's value) are not told the date twice.
 */
export function DateWords({ value, weekday = true }: { value: string | null | undefined; weekday?: boolean }) {
  const t = useT();
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return (
    <span
      aria-hidden="true"
      data-testid="date-words"
      data-words={longDate(value, t.locale, weekday)}
      className="ml-1.5 whitespace-nowrap text-xs font-normal text-slate-500 after:content-[attr(data-words)]"
      suppressHydrationWarning
    />
  );
}
