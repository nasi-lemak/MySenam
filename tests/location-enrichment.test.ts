import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
process.env.MYSENAM_DB = ":memory:";
import { createCourt, createVenue, listVenuePage } from "../src/lib/store";
import { getDb } from "../src/lib/db";
import { enrichmentStatus, lookupVenueEnrichment, saveVenueEnrichment } from "../src/lib/location-enrichment";

const address = "12 Jalan Example, Kuala Lumpur";
const area = "Kuala Lumpur";
let n = 0;
async function venue() {
  const result = await createVenue({ name: "Enrichment hall " + ++n, address, area, phone: "0391110000", draft: true });
  if (!result.ok) throw new Error(result.error);
  const id = result.venue.id;
  // Public lists show only venues with something to book (lib/store.ts venueFilter).
  if (!(await createCourt({ venueId: id, name: "Court 1", sport: "badminton", offPeakRate: 10, peakRate: 10 })).ok) throw new Error("court");
  await getDb().prepare("UPDATE venues SET lat = NULL, lng = NULL, google_place_id = ?, published_at = datetime('now') WHERE id = ?").run("ChIJEnrichment" + n, id);
  return id;
}
const input = { confirmed: true, address, area, method: "manual", lat: 3.14, lng: 101.7 };
const providerResult = { results: [{
  lat: 3.14, lon: 101.7, country_code: "my", result_type: "building", rank: { confidence: 0.95 },
  formatted: address, city: area, datasource: { attribution: "© OpenStreetMap contributors", license: "ODbL" },
}] };
beforeEach(() => {
  vi.stubEnv("MYSENAM_SECRET", "enrichment-test-key");
  vi.stubEnv("MYSENAM_GEOAPIFY_API_KEY", "test");
  vi.stubEnv("MYSENAM_GEOAPIFY_PERSISTENCE", "on");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe("optional independent enrichment", () => {
  it("keeps a Google-only venue usable when independent lookup finds nothing", async () => {
    const id = await venue();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ results: [] })));
    expect(await lookupVenueEnrichment(id, 1)).toBeNull();
    expect(await enrichmentStatus(id)).toMatchObject({ available: true });
    expect((await listVenuePage({ venueIds: [id] })).venues[0]).toMatchObject({ id, lat: null, lng: null });
  });
  it("adds a first-party pin without overwriting the listing, enabling nearby results", async () => {
    const id = await venue();
    const near = { lat: 3.14, lng: 101.7, km: 1 };
    expect((await listVenuePage({ venueIds: [id], near })).venues).toEqual([]);
    expect(await saveVenueEnrichment(id, 1, input)).toMatchObject({ ok: true });
    const page = await listVenuePage({ venueIds: [id], near });
    expect(page.venues[0]).toMatchObject({ id, lat: 3.14, lng: 101.7, pinSource: "venue-submitted", googlePlaceId: expect.stringMatching(/^ChIJEnrichment/) });
    expect((await saveVenueEnrichment(id, 1, { ...input, lat: 3.2 })).ok).toBe(false);
  });
  it("requires confirmation, valid coordinates and sufficiently accurate reported GPS", async () => {
    const id = await venue();
    expect((await saveVenueEnrichment(id, 1, { ...input, confirmed: false })).ok).toBe(false);
    expect((await saveVenueEnrichment(id, 1, { ...input, lat: 51, lng: 0 })).ok).toBe(false);
    expect((await saveVenueEnrichment(id, 1, { ...input, method: "gps", accuracy: 101 })).ok).toBe(false);
    expect((await saveVenueEnrichment(id, 1, { ...input, method: "gps", accuracy: 15 })).ok).toBe(true);
  });
  it("binds geocoder results to the venue, manager and original address and retains attribution", async () => {
    const id = await venue();
    const other = await venue();
    const fetcher = vi.fn(async (_url: string) => Response.json(providerResult));
    vi.stubGlobal("fetch", fetcher);
    const match = await lookupVenueEnrichment(id, 7);
    expect(match).not.toBeNull();
    expect(new URL(fetcher.mock.calls[0][0]).searchParams.get("text")).toBe(address + ", " + area);
    const payload = { ...input, method: "geoapify", token: match!.token, lat: 4, lng: 102 };
    expect((await saveVenueEnrichment(other, 7, payload)).ok).toBe(false);
    expect((await saveVenueEnrichment(id, 8, payload)).ok).toBe(false);
    expect((await saveVenueEnrichment(id, 7, payload)).ok).toBe(true);
    const row = (await listVenuePage({ venueIds: [id] })).venues[0];
    expect(row).toMatchObject({ lat: 3.14, lng: 101.7, independentLocation: { license: "ODbL", provider: "geoapify" } });
  });
  it("rejects stale suggestions and does not call Geoapify without opt-in", async () => {
    const id = await venue();
    const fetcher = vi.fn(async () => Response.json(providerResult));
    vi.stubGlobal("fetch", fetcher);
    const match = await lookupVenueEnrichment(id, 1);
    expect(match).not.toBeNull();
    await getDb().prepare("UPDATE venues SET address = ? WHERE id = ?").run("14 Jalan Example", id);
    expect((await saveVenueEnrichment(id, 1, { ...input, address: "14 Jalan Example", method: "geoapify", token: match!.token })).ok).toBe(false);
    vi.stubEnv("MYSENAM_GEOAPIFY_PERSISTENCE", "");
    fetcher.mockClear();
    expect(await lookupVenueEnrichment(id, 1)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("does not change a venue with a pending Google listing change", async () => {
    const id = await venue();
    await getDb().prepare("UPDATE venues SET pending_google_place_id = ? WHERE id = ?").run("ChIJPending", id);
    expect(await enrichmentStatus(id)).toMatchObject({ available: false });
    expect((await saveVenueEnrichment(id, 1, input)).ok).toBe(false);
  });
});
