import { describe, expect, it } from "vitest";
import { discoveryStorageKey, readSavedDiscovery } from "@/lib/saved-discovery";

describe("explicit device discovery shortcut", () => {
  it("keeps only sport and broad area", () => {
    expect(readSavedDiscovery({ sport: "badminton", area: " Bangsar ", near: { lat: 3, lng: 101 }, date: "2026-12-17", t: "secret", person: 42 })).toEqual({ sport: "badminton", area: "Bangsar" });
  });
  it("rejects corrupt or unbounded input", () => {
    expect(readSavedDiscovery(null)).toBeNull();
    expect(readSavedDiscovery({ sport: "all", area: "" })).toBeNull();
    expect(readSavedDiscovery({ sport: "https://example.org", area: "" })).toBeNull();
    expect(readSavedDiscovery({ sport: "tennis", area: "a".repeat(81) })).toBeNull();
  });
  it("keeps device records separate per account", () => {
    expect(discoveryStorageKey(12)).not.toBe(discoveryStorageKey(13));
  });
});
