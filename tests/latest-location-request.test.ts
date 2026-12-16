import { describe, expect, it } from "vitest";
import { LatestLocationRequest } from "../src/lib/latest-location-request";

describe("latest location intent", () => {
  it("invalidates an older address lookup even if its response arrives later", () => {
    const gate = new LatestLocationRequest();
    const older = gate.begin();
    const newer = gate.begin();
    expect(older.signal.aborted).toBe(true);
    expect(gate.current(older)).toBe(false);
    expect(gate.current(newer)).toBe(true);
  });
  it("rejects late GPS callbacks after a manual pin or unmount", () => {
    const gate = new LatestLocationRequest();
    const gps = gate.begin();
    gate.cancel();
    expect(gps.signal.aborted).toBe(true);
    expect(gate.current(gps)).toBe(false);
    const next = gate.begin();
    expect(gate.current(next)).toBe(true);
    expect(gate.current(gps)).toBe(false);
  });
});
