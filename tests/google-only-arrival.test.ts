import { describe, it, expect, vi, afterEach } from "vitest";
import { googleEmbedUrl } from "../src/lib/google-embed";
import { directionsUrl } from "../src/lib/booking-links";
import { arrivalVenue } from "../src/lib/venue-arrival";
import { googleListingPreview } from "../src/lib/google-listing-preview";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe("Google-only arrival", () => {
  it("passes only place ID and first-party destination to Google Maps", () => {
    const v = arrivalVenue({ address: "12 Jalan Example", lat: null, lng: null, amenities: [], googlePlaceId: "ChIJExample" });
    expect(v.googlePlaceId).toBe("ChIJExample");
    expect(v.lat).toBeNull();
    const url = new URL(directionsUrl(v)!);
    expect(url.searchParams.get("destination_place_id")).toBe("ChIJExample");
    expect(url.searchParams.get("destination")).toBe("12 Jalan Example");
    expect(new URL(googleEmbedUrl(v.googlePlaceId, "public-key")!).searchParams.get("q")).toBe("place_id:ChIJExample");
    expect(googleEmbedUrl("https://example.com", "public-key")).toBeNull();
    expect(googleEmbedUrl("ChIJExample", "")).toBeNull();
  });
  it("requests only transient preview fields and rejects another country", async () => {
    vi.stubEnv("MYSENAM_GOOGLE_PLACES_API_KEY", "test");
    const payload = { id: "ChIJExample", displayName: { text: "Example Hall" }, formattedAddress: "Example address",
      addressComponents: [{ types: ["country"], shortText: "MY" }], location: { latitude: 3, longitude: 101 } };
    const fetcher = vi.fn(async (_url: string, _init: RequestInit) => Response.json(payload));
    vi.stubGlobal("fetch", fetcher);
    expect(await googleListingPreview("ChIJExample", "en")).toEqual({ name: "Example Hall", address: "Example address" });
    expect(fetcher.mock.calls[0][1].cache).toBe("no-store");
    expect(JSON.stringify(fetcher.mock.calls[0][1].headers)).not.toContain("location");
    payload.addressComponents[0].shortText = "US";
    expect(await googleListingPreview("ChIJExample", "en")).toBeNull();
  });
});
