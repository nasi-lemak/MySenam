import { describe, expect, it, vi, afterEach } from "vitest";
import { chooseIndependentLocation, independentQuickFill, verifyQuickFill } from "../src/lib/independent-quick-fill";
import { storedIndependentLocation } from "../src/lib/independent-location";

const building = {
  lat: 3.14, lon: 101.7, country_code: "my", result_type: "building",
  rank: { confidence: 0.95 }, datasource: { attribution: "© OpenStreetMap contributors", license: "ODbL" },
  name: "Example Sports Hall", formatted: "Example Sports Hall, Kuala Lumpur, Malaysia",
  city: "Kuala Lumpur", state: "Kuala Lumpur", postcode: "50000",
};
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe("independent quick-fill", () => {
  it("retains licensed source attribution for a building match", () => {
    const found = chooseIndependentLocation({ results: [building] });
    expect(found).toMatchObject({ provider: "geoapify", lat: 3.14, lng: 101.7, area: "Kuala Lumpur", license: "ODbL" });
    expect(storedIndependentLocation(JSON.stringify(found))).toEqual(found);
  });
  it("does not choose low confidence, imprecise, cross-country or unattributed matches", () => {
    for (const invalid of [
      { ...building, rank: { confidence: 0.4 } },
      { ...building, result_type: "city" },
      { ...building, country_code: "sg" },
      { ...building, datasource: {} },
    ]) expect(chooseIndependentLocation({ results: [invalid] })).toBeNull();
  });
  it("rejects distant competing candidates", () => {
    expect(chooseIndependentLocation({ results: [building, { ...building, lon: 101.8 }] })).toBeNull();
  });
  it("makes no provider request before explicit persistence opt-in", async () => {
    vi.stubEnv("MYSENAM_GEOAPIFY_API_KEY", "test");
    vi.stubEnv("MYSENAM_GEOAPIFY_PERSISTENCE", "");
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(await independentQuickFill("Example hall")).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("authenticates the provider result and rejects expired or tampered tokens", async () => {
    vi.stubEnv("MYSENAM_SECRET", "test-quick-fill-secret");
    vi.stubEnv("MYSENAM_GEOAPIFY_API_KEY", "test");
    vi.stubEnv("MYSENAM_GEOAPIFY_PERSISTENCE", "on");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ results: [building] })));
    const result = await independentQuickFill("Example hall");
    expect(result).not.toBeNull();
    expect(verifyQuickFill(result!.token)).toEqual(result!.location);
    expect(verifyQuickFill(result!.token, Date.now() + 3 * 60 * 60 * 1000)).toBeNull();
    expect(verifyQuickFill("v1:invalid")).toBeNull();
  });
});
