import { afterEach, describe, expect, it, vi } from "vitest";
import { discoverAddresses, readGeoapifySuggestions } from "../src/lib/location-discovery";
import { rasterTiles } from "../src/lib/map-tiles";

const valid = { lat: 3, lon: 101, country_code: "my", formatted: "Court", datasource: { attribution: "OpenStreetMap contributors", license: "ODbL" } };
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe("licensed location discovery", () => {
  it("keeps provider and attribution and rejects wrong countries or missing source", () => {
    const suggestions = readGeoapifySuggestions({ results: [valid, { ...valid, country_code: "sg" }, { ...valid, datasource: undefined }, { ...valid, lat: NaN }] });
    expect(suggestions).toEqual([{ lat: 3, lng: 101, label: "Court", provider: "geoapify", attribution: "OpenStreetMap contributors", license: "ODbL" }]);
  });
  it("does not call a provider if disabled", async () => {
    vi.stubEnv("MYSENAM_GEOAPIFY_API_KEY", "");
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(await discoverAddresses("Court")).toEqual({ status: "disabled", suggestions: [] });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("uses the configured country and does not return the key", async () => {
    vi.stubEnv("MYSENAM_GEOAPIFY_API_KEY", "test-secret");
    const fetcher = vi.fn(async () => Response.json({ results: [valid] }));
    vi.stubGlobal("fetch", fetcher);
    const result = await discoverAddresses("Court");
    expect(fetcher).toHaveBeenCalledWith(expect.stringContaining("filter=countrycode%3Amy"), expect.anything());
    expect(JSON.stringify(result)).not.toContain("test-secret");
    expect(result.suggestions).toHaveLength(1);
  });
  it("does not fall back to public Nominatim on a provider failure", async () => {
    vi.stubEnv("MYSENAM_GEOAPIFY_API_KEY", "test-secret");
    const fetcher = vi.fn(async () => new Response(null, { status: 429 }));
    vi.stubGlobal("fetch", fetcher);
    expect(await discoverAddresses("Court")).toEqual({ status: "unavailable", suggestions: [] });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
describe("raster tile configuration", () => {
  it("uses a custom HTTPS template with explicit credit or fails closed", () => {
    expect(rasterTiles("https://tiles.example/{z}/{x}/{y}.png", "Provider / OSM", "https://tiles.example/credit")?.name).toBe("Provider / OSM");
    expect(rasterTiles("https://tiles.example/{z}/{x}/{y}.png")).toBeNull();
    expect(rasterTiles("http://tiles.example/{z}/{x}/{y}.png", "Provider", "https://tiles.example/credit")).toBeNull();
    expect(rasterTiles()?.name).toBe("OpenStreetMap");
  });
});
