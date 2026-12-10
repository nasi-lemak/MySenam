"use client";

import { longDate } from "@/lib/region";
import { useStaffT } from "./StaffLanguage";

/**
 * A staff date field's date written out in the staff member's language beside it ("Thu, 10 Dec 2026"), as
 * `components/DateWords.tsx` does on customers' pages: the field shows the browser's own order (12/10/2026), which
 * reads the other way round here (docs/development/design-system.md#forms). Drawn by CSS from `data-words`, so a
 * field's name stays what it was and a screen reader, which reads the field's value, is not told the date twice.
 */
export function StaffDateWords({ value, weekday = true }: { value: string | null | undefined; weekday?: boolean }) {
  const t = useStaffT();
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return (
    <span
      aria-hidden="true"
      data-testid="date-words"
      data-words={longDate(value, t.locale, weekday)}
      className="whitespace-nowrap text-xs font-normal text-slate-500 after:content-[attr(data-words)]"
      suppressHydrationWarning
    />
  );
}
