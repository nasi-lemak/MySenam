import type { StaffT } from "@/lib/staff-i18n";

/**
 * A refusal from a change to several courts at once: the court's own refusal, in the staff language, and which
 * court it was, since nothing was saved for any of them (lib/court-batches.ts, lib/outages.ts `createOutages`).
 */
export function batchRefusal(t: StaffT, data: unknown): string {
  const reason = t.err(data as never);
  const court = (data as { court?: unknown } | null)?.court;
  return typeof court === "string" && court !== "" ? t("ct.batchStopped", { court, reason }) : reason;
}
