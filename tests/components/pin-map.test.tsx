// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MAP } from "../../src/lib/map-config";

/**
 * The map component (src/components/PinMap.tsx, ADR 0114): its tile layer as the configuration makes it, and the quiet
 * line when its tiles or its script cannot be had (that no page sending no referrer carries it is tests/map-config.test.ts).
 * Leaflet does not run in jsdom: a stand-in records the tile layer it is asked for and lets the test fire its events.
 */

const leaflet = vi.hoisted(() => ({
  layers: [] as { url: string; options: Record<string, unknown>; on: Record<string, () => void> }[],
  broken: false,
}));
vi.mock("leaflet", () => {
  const map = { setView: () => map, on: () => map, remove: () => {}, fitBounds: () => map };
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
