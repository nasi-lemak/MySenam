import { afterEach, describe, expect, it, vi } from "vitest";
process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_GEOCODER = "off";
import { createVenue, getVenue } from "../src/lib/store";
import { getDb } from "../src/lib/db";
import { lookupVenueReverseAddress, missingReverseDetails, saveVenueReverseAddress, venueReverseAddressStatus } from "../src/lib/venue-reverse-address";
import type { IndependentLocation } from "../src/lib/independent-location";
import { encodeAddressDetails } from "../src/lib/venue-address";

const pin = { lat: 3.15, lng: 101.7 };
const loc: IndependentLocation = { ...pin, provider: "geoapify", attribution: "OSM", license: "ODbL", address: "12 Jalan Example, Kuala Lumpur", area: "Cheras", name: "Example Hall", city: "Kuala Lumpur", state: "Kuala Lumpur", postcode: "56000" };
let count = 0;
async function setup() {
  const result = await createVenue({ name: "Reverse test " + ++count, address: "12 Jalan Example", area: "Cheras", phone: "0391110000", draft: true });
  if (!result.ok) throw new Error(result.error);
  const id = result.venue.id;
  const address = result.venue.address;
  const area = result.venue.area;
  await getDb().prepare("UPDATE venues SET lat = ?, lng = ?, google_place_id = ?, address_details = ? WHERE id = ?")
    .run(pin.lat, pin.lng, "ChIJReverseTest", encodeAddressDetails({ unit: "2", city: "Manager city" }, address, area), id);
  return { id, input: { ...pin, address, area, confirmed: true } };
}
function provider() {
  vi.stubEnv("MYSENAM_SECRET", "test-reverse-address-secret");
  vi.stubEnv("MYSENAM_GEOAPIFY_PERSISTENCE", "on");
  vi.stubEnv("MYSENAM_GEOAPIFY_API_KEY", "test");
  const fetcher = vi.fn(async () => Response.json({ results: [{ lat: loc.lat, lon: loc.lng, country_code: "my", result_type: "building",
    rank: { confidence: 0.95 }, datasource: { attribution: loc.attribution, license: loc.license }, formatted: loc.address,
    suburb: loc.area, name: loc.name, city: loc.city, state: loc.state, postcode: loc.postcode }] }));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe("existing venue reverse address", () => {
  it("only fills missing validated regional fields", () => {
    expect(missingReverseDetails({ unit: "2", city: "Manager city" }, loc, "MY")).toEqual({ state: "Kuala Lumpur", postcode: "56000" });
    expect(missingReverseDetails({}, loc, "SG")).toEqual({ city: "Kuala Lumpur" });
  });
  it("retains routing, manager-entered fields and source credit", async () => {
    const fetcher = provider();
    const { id, input } = await setup();
    expect(await venueReverseAddressStatus(id)).toEqual({ available: true });
    const match = await lookupVenueReverseAddress(id, 7, input);
    expect(match?.additions).toEqual({ state: loc.state, postcode: loc.postcode });
    expect(await saveVenueReverseAddress(id, 7, { confirmed: true, token: match!.token })).toMatchObject({ ok: true });
    expect(await getVenue(id)).toMatchObject({ address: input.address, area: input.area, ...pin, googlePlaceId: "ChIJReverseTest", addressDetails: { unit: "2", city: "Manager city", state: loc.state, postcode: loc.postcode }, independentLocation: loc });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect((await saveVenueReverseAddress(id, 7, { confirmed: true, token: match!.token })).ok).toBe(false);
  });
  it("does not look up without explicit confirmation or matching saved pin", async () => {
    const fetcher = provider();
    const { id, input } = await setup();
    expect(await lookupVenueReverseAddress(id, 7, { ...input, confirmed: false })).toBeNull();
    expect(await lookupVenueReverseAddress(id, 7, { ...input, lat: 4 })).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rejects another administrator or venue and stale evidence", async () => {
    provider();
    const { id, input } = await setup();
    const other = await setup();
    const match = await lookupVenueReverseAddress(id, 7, input);
    const save = { confirmed: true, token: match!.token };
    expect((await saveVenueReverseAddress(id, 8, save)).ok).toBe(false);
    expect((await saveVenueReverseAddress(other.id, 7, save)).ok).toBe(false);
    await getDb().prepare("UPDATE venues SET address_details = ? WHERE id = ?").run(encodeAddressDetails({ postcode: "50000" }, input.address, input.area), id);
    expect((await saveVenueReverseAddress(id, 7, save)).ok).toBe(false);
    expect((await getVenue(id))?.addressDetails).toEqual({ postcode: "50000" });
  });
  it("blocks pending listing review and incompatible existing attribution", async () => {
    const fetcher = provider();
    const { id, input } = await setup();
    await getDb().prepare("UPDATE venues SET pending_google_place_id = ? WHERE id = ?").run("ChIJPending", id);
    expect(await lookupVenueReverseAddress(id, 7, input)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
    await getDb().prepare("UPDATE venues SET pending_google_place_id = NULL, independent_location = ? WHERE id = ?").run(JSON.stringify({ ...loc, attribution: "Different source" }), id);
    expect(await lookupVenueReverseAddress(id, 7, input)).toBeNull();
    expect((await getVenue(id))?.independentLocation?.attribution).toBe("Different source");
  });
  it("refuses save while persistence disabled", async () => {
    provider();
    const { id, input } = await setup();
    const match = await lookupVenueReverseAddress(id, 7, input);
    vi.stubEnv("MYSENAM_GEOAPIFY_PERSISTENCE", "");
    expect((await saveVenueReverseAddress(id, 7, { confirmed: true, token: match!.token })).ok).toBe(false);
  });
});
