import { describe, it, expect, vi, afterEach } from "vitest";
import { googleEmbedUrl } from "../src/lib/google-embed";
import { directionsUrl } from "../src/lib/booking-links";
import { locationCredit } from "../src/lib/independent-location";
import { arrivalVenue } from "../src/lib/venue-arrival";
import { googleListingHealth, googleListingPreview } from "../src/lib/google-listing-preview";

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

describe("Google listing lifecycle", () => {
  const id = "ChIJOriginal";
  const base = { id, addressComponents: [{ types: ["country"], shortText: "MY" }], displayName: { text: "Venue" }, formattedAddress: "Address" };
  function reply(data: unknown, status = 200) {
    vi.stubEnv("MYSENAM_GOOGLE_PLACES_API_KEY", "test");
    const f = vi.fn(async (_url: string, _init: RequestInit) => Response.json(data, { status }));
    vi.stubGlobal("fetch", f);
    return f;
  }
  it.each([
    ["OPERATIONAL", "operational"],
    ["CLOSED_TEMPORARILY", "temporary-closure"],
    ["CLOSED_PERMANENTLY", "permanent-closure"],
    [undefined, "unknown"],
  ])("distinguishes %s from venue booking status", async (businessStatus, status) => {
    const f = reply({ ...base, businessStatus });
    expect(await googleListingHealth(id)).toEqual({ status });
    expect(f.mock.calls[0][1].cache).toBe("no-store");
    expect(JSON.stringify(f.mock.calls[0][1].headers)).not.toContain("location");
  });
  it("suggests a relocated ID without automatically following it", async () => {
    const f = reply({ ...base, businessStatus: "CLOSED_PERMANENTLY", movedPlaceId: "ChIJNew" });
    expect(await googleListingHealth(id)).toEqual({ status: "moved", replacementId: "ChIJNew" });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("distinguishes an ID replacement and a foreign-country response", async () => {
    reply({ ...base, id: "ChIJReplacement" });
    expect(await googleListingHealth(id)).toEqual({ status: "moved", replacementId: "ChIJReplacement" });
    reply({ ...base, id: "ChIJReplacement", addressComponents: [{ types: ["country"], shortText: "US" }] });
    expect(await googleListingHealth(id)).toEqual({ status: "different-country" });
  });
  it.each([[404, "obsolete"], [429, "unavailable"], [503, "unavailable"]])("handles HTTP %s without guessing a closure", async (code, status) => {
    reply({}, Number(code));
    expect(await googleListingHealth(id)).toEqual({ status });
  });
  it("does not fetch without a configured key", async () => {
    const f = reply(base);
    vi.stubEnv("MYSENAM_GOOGLE_PLACES_API_KEY", "");
    expect(await googleListingHealth(id)).toEqual({ status: "unavailable" });
    expect(f).not.toHaveBeenCalled();
  });
  it("refuses a permanently closed or moved listing during proposal validation", async () => {
    const f = reply({ ...base, businessStatus: "CLOSED_PERMANENTLY", movedPlaceId: "ChIJNew" });
    expect(await googleListingPreview(id, "en", true)).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
    reply({ ...base, businessStatus: "OPERATIONAL" });
    expect(await googleListingPreview(id, "en", true)).toEqual({ name: "Venue", address: "Address" });
  });
});

describe("independent location read-model credit", () => {
  const location = { provider: "geoapify" as const, attribution: "© OpenStreetMap contributors", license: "ODbL 1.0",
    lat: 3.15, lng: 101.6, name: "Venue", address: "Original address", area: "Cheras", city: "", state: "", postcode: "" };
  it("retains only credit metadata, not original geocoder details", () => {
    expect(locationCredit(location)).toEqual({ provider: "geoapify", attribution: location.attribution, license: location.license });
  });
  it("retains attribution across arrival projection and later pin edits", () => {
    const v = arrivalVenue({ address: "Edited address", lat: 3.16, lng: 101.61, amenities: [], independentLocation: location, googlePlaceId: "ChIJExample" });
    expect(v.locationCredit).toEqual(locationCredit(location));
    expect(v).not.toHaveProperty("independentLocation");
    expect(arrivalVenue(v)).toEqual(v);
    expect(v.lat).toBe(3.16);
  });
  it("does not invent independent attribution for Google-only and manual venues", () => {
    expect(arrivalVenue({ address: "Manual address", lat: null, lng: null, amenities: [], googlePlaceId: "ChIJExample" })).not.toHaveProperty("locationCredit");
    expect(locationCredit({ provider: "google", attribution: "Google Maps", license: "unknown" })).toBeNull();
    expect(locationCredit({ provider: "geoapify", attribution: "", license: "ODbL" })).toBeNull();
  });
});
