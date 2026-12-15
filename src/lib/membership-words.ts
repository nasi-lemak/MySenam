import type { T } from "./i18n";
import type { Membership } from "./types";
import "./phrases/account";

/**
 * What a membership gives, in words (FAM-12): from the benefits its term carries, else its plan's; the venue's member
 * rates by default (ADR 0071). Shared by the account page (components/MyMemberships.tsx) and the renewal reminder
 * (lib/standing-notices.ts), which says what the next term gives where the plan has changed since this one was sold.
 */
export function benefitWords(t: T, m: Pick<Membership, "benefits" | "ratePercent" | "aheadDays">): string[] {
  const b = m.benefits;
  const rate = b ? b.ratePercent : (m.ratePercent ?? null);
  const ahead = b ? b.aheadDays : (m.aheadDays ?? null);
  const words: string[] = [];
  if (rate === null) words.push(t("hub.mem.memberRates"));
  else if (rate < 100) words.push(t("member.tierRate", { pct: 100 - rate }));
  if (ahead !== null) words.push(t("member.tierAhead", { n: ahead }));
  if (b?.admitsEntry) words.push(t("hub.mem.entry"));
  if (b?.classesIncluded?.kind === "unlimited") words.push(t("hub.mem.classesAll"));
  if (b?.classesIncluded?.kind === "monthly" && b.classesIncluded.perMonth) words.push(t("hub.mem.classesMonthly", { n: b.classesIncluded.perMonth }));
  return words.length > 0 ? words : [t("hub.mem.none")];
}
