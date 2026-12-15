import { venueReport } from "./reports";
import { customerReport } from "./customer-report";
import { toCsv } from "./export";
import { region } from "./region";
import { MANAGEMENT_HEADER, managementRows, businessManagementRows } from "./management-report";
import type { BusinessReport } from "./business-reports";

export async function managementCsv(venueId: number, from: string, to: string): Promise<string | null> {
  const report = await venueReport(venueId, from, to);
  if (!report) return null;
  const customer = await customerReport(venueId, from, to);
  return toCsv(MANAGEMENT_HEADER, managementRows(report, {
    scope: "venue", id: venueId, name: report.venueName, from, to, currency: region().currency.code, generated: new Date().toISOString(),
  }, customer));
}

export function businessManagementCsv(report: BusinessReport): string {
  return toCsv(MANAGEMENT_HEADER, businessManagementRows(report, new Date().toISOString()));
}
