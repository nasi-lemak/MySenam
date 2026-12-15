import { afterEach, describe, expect, it, vi } from "vitest";
import { discoverGoogleVenues, readGooglePredictions } from "../src/lib/google-venue-discovery";
import { readGooglePlaceId } from "../src/lib/google-place-id";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe("Google venue discovery", () => {
  it("returns only an opaque id and transient label, not location or address fields", () => {
    const p = { placeId: "ChIJ123", text: { text: "Example court" }, location: { latitude: 3, longitude: 101 } };
    expect(readGooglePredictions({ suggestions: [{ placePrediction: p }, { placePrediction: p }, { queryPrediction: {} }] })).toEqual([{ id: "ChIJ123", text: "Example court" }]);
    expect(readGooglePlaceId("https://example.com")).toBeNull();
  });
  it("makes no provider request without a key", async () => {
    vi.stubEnv("MYSENAM_GOOGLE_PLACES_API_KEY", "");
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(await discoverGoogleVenues("court", "en")).toEqual({ status: "disabled", predictions: [] });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("restricts search to the installation country and avoids caching", async () => {
    vi.stubEnv("MYSENAM_GOOGLE_PLACES_API_KEY", "secret");
    const fetcher = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ suggestions: [] }));
    vi.stubGlobal("fetch", fetcher);
    await discoverGoogleVenues("court", "en");
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://places.googleapis.com/v1/places:autocomplete");
    expect(init.cache).toBe("no-store");
    expect(JSON.parse(String(init.body)).includedRegionCodes).toEqual(["my"]);
    expect(JSON.parse(String(init.body)).includeQueryPredictions).toBe(false);
  });
  it("leaves manual onboarding available when the provider fails", async () => {
    vi.stubEnv("MYSENAM_GOOGLE_PLACES_API_KEY", "secret");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 429 })));
    expect(await discoverGoogleVenues("court", "en")).toEqual({ status: "unavailable", predictions: [] });
  });
});
