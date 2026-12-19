// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MAP } from "../../src/lib/map-config";
import { region } from "../../src/lib/region";

/**
 * The map component (src/components/PinMap.tsx, ADR 0114): its tile layer as the configuration makes it, and the quiet
 * line when its tiles or its script cannot be had (that no page sending no referrer carries it is tests/map-config.test.ts).
 * Leaflet does not run in jsdom: a stand-in records the tile layer it is asked for and lets the test fire its events.
 */

const leaflet = vi.hoisted(() => ({
  layers: [] as { url: string; options: Record<string, unknown>; on: Record<string, () => void> }[],
  broken: false,
  // The map's zoom now, its handlers, and each view it was set to.
  zoom: 5,
  handlers: {} as Record<string, (e: unknown) => void>,
  views: [] as { at: unknown; zoom: number }[],
}));
vi.mock("leaflet", () => {
  const map = {
    setView: (at: unknown, zoom: number) => (leaflet.views.push({ at, zoom }), (leaflet.zoom = zoom), map),
    getZoom: () => leaflet.zoom,
    on: (event: string, fn: (e: unknown) => void) => ((leaflet.handlers[event] = fn), map),
    remove: () => {},
    fitBounds: () => map,
  };
  const marker = { addTo: () => marker, remove: () => {}, on: () => marker, setLatLng: () => marker, getLatLng: () => ({ lat: 0, lng: 0 }) };
  return {
    default: {
      map: () => {
        if (leaflet.broken) throw new Error("Leaflet could not start");
        return map;
      },
      tileLayer: (url: string, options: Record<string, unknown>) => {
        const made = { url, options, on: {} as Record<string, () => void> };
        leaflet.layers.push(made);
        const layer = { on: (event: string, fn: () => void) => ((made.on[event] = fn), layer), addTo: () => layer };
        return layer;
      },
      divIcon: () => ({}),
      marker: () => marker,
      circleMarker: () => marker,
      latLngBounds: () => ({}),
    },
  };
});

import PinMap from "../../src/components/PinMap";

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const fire = (event: string) => act(async () => leaflet.layers.at(-1)!.on[event]?.());

afterEach(() => {
  cleanup();
  leaflet.layers.length = 0;
  leaflet.broken = false;
  leaflet.handlers = {};
  leaflet.views.length = 0;
  window.history.replaceState(null, "", "/");
});

describe("the map's tiles", () => {
  it("are asked for from the configured provider, with the site's origin as the only referrer and no high-DPI doubling", async () => {
    window.history.replaceState(null, "", "/venue/7?date=2030-05-01&court=3&hour=18");
    await act(async () => void render(<PinMap pin={{ lat: 3.1, lng: 101.6 }} />));
    await settle();
    expect(leaflet.layers).toHaveLength(1);
    const [layer] = leaflet.layers;
    expect(layer.url).toBe(MAP.tiles.url);
    expect(layer.url).not.toContain("?");
    expect(layer.options).toMatchObject({ referrerPolicy: "strict-origin", detectRetina: false, maxZoom: 19 });
    expect(screen.getByTestId("map-credit").textContent).toBe("© OpenStreetMap contributors");
    expect(screen.getByTestId("map-credit").getAttribute("href")).toBe("https://www.openstreetmap.org/copyright");
  });
});

describe("when the map cannot be drawn", () => {
  it("says so quietly when no tile loads, and the line goes once one does", async () => {
    await act(async () => void render(<PinMap pin={{ lat: 3.1, lng: 101.6 }} />));
    await settle();
    expect(screen.queryByTestId("map-unavailable")).toBeNull();
    await fire("tileerror");
    const line = screen.getByTestId("map-unavailable");
    expect(line.getAttribute("role")).toBe("status");
    expect(line.textContent).toBe("The map couldn't load just now. The address and directions on this page still work.");
    expect(screen.getByTestId("pin-map").dataset.state).toBe("failed");
    // The credit stays, as a link.
    expect(screen.getByTestId("map-credit")).toBeTruthy();
    await fire("tileload");
    expect(screen.queryByTestId("map-unavailable")).toBeNull();
    expect(screen.getByTestId("pin-map").dataset.state).toBe("shown");
  });

  it("says nothing for one tile missing among those drawn", async () => {
    await act(async () => void render(<PinMap pin={{ lat: 3.1, lng: 101.6 }} />));
    await settle();
    await fire("tileload");
    await fire("tileerror");
    expect(screen.queryByTestId("map-unavailable")).toBeNull();
  });

  it("on the venue form, says finding the address still places the pin", async () => {
    await act(async () => void render(<PinMap pin={null} onPin={() => {}} />));
    await settle();
    await fire("tileerror");
    expect(screen.getByTestId("map-unavailable").textContent).toBe(
      "The map couldn't load just now. Finding the address still puts the pin there; try the map again in a moment."
    );
  });
});

describe("when the map's script fails", () => {
  it("says so quietly, and the credit and the page around it stay", async () => {
    leaflet.broken = true;
    await act(async () => void render(<PinMap pin={{ lat: 3.1, lng: 101.6 }} />));
    await settle();
    expect(screen.getByTestId("map-unavailable").textContent).toMatch(/^The map couldn't load just now/);
    expect(screen.getByTestId("pin-map").dataset.state).toBe("failed");
    expect(screen.getByTestId("map-credit")).toBeTruthy();
  });
});

// B313: on a blank form the map opens on the whole country, where one tap gave a green "Pinned" tens of kilometres out.
describe("putting the pin in", () => {
  const tap = (lat: number, lng: number) => act(async () => leaflet.handlers.click?.({ latlng: { lat, lng } }));

  it("opens on Peninsular Malaysia, not the South China Sea", async () => {
    await act(async () => void render(<PinMap pin={null} onPin={() => {}} />));
    await settle();
    const [{ at, zoom }] = leaflet.views as { at: [number, number]; zoom: number }[];
    expect(at).toEqual(region().map.center);
    // Kuala Lumpur and Penang are in view at that zoom; the middle of the sea between the peninsula and Borneo is not where it opens.
    expect(at[1]).toBeGreaterThan(100);
    expect(at[1]).toBeLessThan(104.5);
    expect(zoom).toBe(region().map.zoom);
  });

  it("zooms in on a tap below street level and says to tap the entrance, putting no pin in", async () => {
    const onPin = vi.fn();
    await act(async () => void render(<PinMap pin={null} onPin={onPin} />));
    await settle();
    leaflet.zoom = region().map.zoom;
    await tap(3.1, 101.6);
    expect(onPin).not.toHaveBeenCalled();
    expect(leaflet.views.at(-1)).toEqual({ at: { lat: 3.1, lng: 101.6 }, zoom: region().map.zoom + MAP.pinStep });
    expect(screen.getByTestId("map-zoom-in").textContent).toMatch(/Zoom in and tap the entrance/);
    // Still short of a street: nearer again, never past the street's zoom, and still no pin.
    await tap(3.11, 101.61);
    expect(onPin).not.toHaveBeenCalled();
    expect(leaflet.views.at(-1)!.zoom).toBeGreaterThanOrEqual(MAP.pinZoom);
    expect(leaflet.views.at(-1)!.zoom).toBeLessThanOrEqual(MAP.streetZoom);
    // At street level a tap puts the pin in, and the line goes.
    await tap(3.112, 101.612);
    expect(onPin).toHaveBeenCalledWith({ lat: 3.112, lng: 101.612 });
    expect(screen.queryByTestId("map-zoom-in")).toBeNull();
  });

  it("puts the pin in at once on a map already at street level", async () => {
    const onPin = vi.fn();
    await act(async () => void render(<PinMap pin={{ lat: 3.1, lng: 101.6 }} onPin={onPin} />));
    await settle();
    expect(leaflet.zoom).toBe(MAP.streetZoom);
    await tap(3.1001, 101.6001);
    expect(onPin).toHaveBeenCalledWith({ lat: 3.1001, lng: 101.6001 });
  });
});
