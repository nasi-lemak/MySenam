import { describe, expect, it, vi, afterEach } from "vitest";
import { chooseIndependentLocation, chooseReverseLocation, independentQuickFill, independentReverseFill, verifyAcceptedQuickFill, verifyQuickFill } from "../src/lib/independent-quick-fill";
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

describe("independent reverse fill", () => {
  const selected = { lat: 3.1402, lng: 101.7002 };
  it("accepts an attributed nearby building but retains the provider coordinates as evidence", () => {
    const match = chooseReverseLocation({ results: [building] }, selected);
    expect(match).toMatchObject({ lat: building.lat, lng: building.lon, address: building.formatted, license: "ODbL" });
    expect(match?.lat).not.toBe(selected.lat);
  });
  it("rejects distant, imprecise, conflicting, wrong-country and unattributed candidates", () => {
    for (const results of [
      [{ ...building, lon: 101.8 }],
      [{ ...building, result_type: "street" }],
      [{ ...building, country_code: "sg" }],
      [{ ...building, datasource: {} }],
      [building, { ...building, lat: 3.1408, lon: 101.7002 }],
    ]) expect(chooseReverseLocation({ results }, selected)).toBeNull();
    expect(chooseReverseLocation({ results: [building] }, { lat: 51.5, lng: 0 })).toBeNull();
  });
  it("does not call the provider when persistence is disabled or the pin is invalid", async () => {
    vi.stubEnv("MYSENAM_GEOAPIFY_API_KEY", "test");
    vi.stubEnv("MYSENAM_GEOAPIFY_PERSISTENCE", "");
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(await independentReverseFill(selected)).toBeNull();
    vi.stubEnv("MYSENAM_GEOAPIFY_PERSISTENCE", "on");
    expect(await independentReverseFill({ lat: NaN, lng: 101.7 })).toBeNull();
    expect(await independentReverseFill({ lat: 51.5, lng: 0 })).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("uses only coordinates and the country filter; authenticates the returned credit", async () => {
    vi.stubEnv("MYSENAM_SECRET", "test-reverse-fill-secret");
    vi.stubEnv("MYSENAM_GEOAPIFY_API_KEY", "test");
    vi.stubEnv("MYSENAM_GEOAPIFY_PERSISTENCE", "on");
    const fetcher = vi.fn(async (url: string, init: RequestInit) => {
      const u = new URL(url);
      expect(u.origin + u.pathname).toBe("https://api.geoapify.com/v1/geocode/reverse");
      expect(u.searchParams.get("lat")).toBe(String(selected.lat));
      expect(u.searchParams.get("lon")).toBe(String(selected.lng));
      expect(u.searchParams.get("countrycodes")).toBe("my");
      expect(u.searchParams.has("text")).toBe(false);
      expect(u.searchParams.has("place_id")).toBe(false);
      expect(init.cache).toBe("no-store");
      return Response.json({ results: [building] });
    });
    vi.stubGlobal("fetch", fetcher);
    const result = await independentReverseFill(selected);
    expect(result).not.toBeNull();
    expect(verifyQuickFill(result!.token)).toEqual(result!.location);
    vi.stubEnv("MYSENAM_GEOAPIFY_PERSISTENCE", "");
    expect(verifyQuickFill(result!.token)).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("degrades to no suggestion on provider errors", async () => {
    vi.stubEnv("MYSENAM_GEOAPIFY_API_KEY", "test");
    vi.stubEnv("MYSENAM_GEOAPIFY_PERSISTENCE", "on");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 429 })));
    expect(await independentReverseFill(selected)).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await independentReverseFill(selected)).toBeNull();
  });
});

describe("accepted onboarding lookup recovery", () => {
  it("allows overnight onboarding without extending the enrichment token lifetime or calling Geoapify again", async () => {
    vi.stubEnv("MYSENAM_SECRET", "test-accepted-fill-secret");
    vi.stubEnv("MYSENAM_GEOAPIFY_API_KEY", "test");
    vi.stubEnv("MYSENAM_GEOAPIFY_PERSISTENCE", "on");
    const fetcher = vi.fn(async () => Response.json({ results: [building] }));
    vi.stubGlobal("fetch", fetcher);
    const match = await independentQuickFill("Example hall");
    expect(match).not.toBeNull();
    const now = Date.now();
    expect(verifyQuickFill(match!.token, now + 3 * 60 * 60 * 1000)).toBeNull();
    expect(verifyAcceptedQuickFill(match!.token, now + 23 * 60 * 60 * 1000)).toEqual(match!.location);
    expect(verifyAcceptedQuickFill(match!.token, now + 25 * 60 * 60 * 1000)).toBeNull();
    expect(verifyAcceptedQuickFill("v1:invalid")).toBeNull();
    vi.stubEnv("MYSENAM_GEOAPIFY_PERSISTENCE", "");
    expect(verifyAcceptedQuickFill(match!.token)).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
