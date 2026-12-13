import { describe, expect, it } from "vitest";
import { retentionRate, retentionWindows } from "../src/lib/customer-retention";

describe("customer retention windows", () => {
  it("excludes today and future days and compares equal-length periods", () => {
    const w = retentionWindows("2026-12-01", "2026-12-31", "2026-12-13")!;
    expect(w.current).toEqual({ from: "2026-12-01", to: "2026-12-12" });
    expect(w.previous).toEqual({ from: "2026-11-19", to: "2026-11-30" });
    expect(w.cohorts).toHaveLength(6);
    expect(w.cohorts.at(-1)).toEqual({ from: "2026-10-01", to: "2026-10-31", followupFrom: "2026-11-01", followupTo: "2026-11-30" });
  });
  it("includes a fully completed month, including leap day", () => {
    const w = retentionWindows("2028-02-01", "2028-02-29", "2028-03-01")!;
    expect(w.cohorts.at(-1)).toEqual({ from: "2028-01-01", to: "2028-01-31", followupFrom: "2028-02-01", followupTo: "2028-02-29" });
  });
  it("does not present future or invalid periods", () => {
    expect(retentionWindows("2026-12-13", "2026-12-14", "2026-12-13")).toBeNull();
    expect(retentionWindows("2026-02-30", "2026-03-02", "2026-04-01")).toBeNull();
    expect(retentionWindows("2026-03-03", "2026-03-02", "2026-04-01")).toBeNull();
  });
  it("suppresses small denominators and rejects impossible rates", () => {
    expect(retentionRate(0, 0)).toBeNull();
    expect(retentionRate(4, 4)).toBeNull();
    expect(retentionRate(0, 5)).toBe(0);
    expect(retentionRate(3, 5)).toBe(0.6);
    expect(retentionRate(6, 5)).toBeNull();
  });
});
