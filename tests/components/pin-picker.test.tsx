// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The venue sign-up form's map (components/PinPicker.tsx): nobody has to hunt for their venue on it. The typed address puts the
 * pin there and moves it again when the address changes, until the person moves the pin themselves; the phone's location puts
 * the pin there and tells the form what the map calls the place, to fill the address in.
 */

// The map itself (Leaflet) does not run in jsdom: a stand-in that shows the pin and lets the test tap somewhere.
vi.mock("next/dynamic", () => ({
  default: () =>
    function MapStandIn({ pin, onPin }: { pin: { lat: number; lng: number } | null; onPin: (p: { lat: number; lng: number }) => void }) {
      return (
        <div>
          <span data-testid="pin">{pin ? `${pin.lat},${pin.lng}` : "none"}</span>
          <button type="button" onClick={() => onPin({ lat: 3.2, lng: 101.7 })}>
            tap the map
          </button>
        </div>
      );
    },
}));

import PinPicker, { PIN_TEXT_EN } from "@/components/PinPicker";

const places: Record<string, { lat: number; lng: number }> = {
  "12 Jalan SS2/61, Petaling Jaya": { lat: 3.1185, lng: 101.623 },
  "3 Jalan Maarof, Bangsar": { lat: 3.135, lng: 101.672 },
};
let asked: string[] = [];
// Whether the install looks addresses up (`GET /api/geocode?status`).
let lookupOn = true;

beforeEach(() => {
  vi.useFakeTimers();
  asked = [];
  lookupOn = true;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const u = new URL(url, "http://local");
      if (u.searchParams.has("status")) return new Response(JSON.stringify({ lookup: lookupOn }), { status: 200 });
      asked.push(url);
      if (u.searchParams.has("lat")) return new Response(JSON.stringify({ place: "Jalan Telawi, Bangsar, Kuala Lumpur, Malaysia" }), { status: 200 });
      return new Response(JSON.stringify({ found: places[u.searchParams.get("q") ?? ""] ?? null }), { status: 200 });
    })
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Form() {
  const [address, setAddress] = useState("");
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  return (
    <div>
      <input aria-label="address" value={address} onChange={(e) => setAddress(e.target.value)} />
      <PinPicker query={address} pin={pin} onPin={setPin} text={PIN_TEXT_EN} onPlace={(p) => setAddress((a) => (a.trim() ? a : p))} />
    </div>
  );
}

const type = async (value: string) => {
  // The map first asks whether this install looks addresses up.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  fireEvent.change(screen.getByLabelText("address"), { target: { value } });
  // The pause before the lookup, then its answer.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1300);
  });
};

describe("the venue's pin, without hunting for it", () => {
  it("the typed address puts the pin there, and says so", async () => {
    render(<Form />);
    expect(screen.getByTestId("pin").textContent).toBe("none");
    await type("12 Jalan SS2/61, Petaling Jaya");
    expect(screen.getByTestId("pin").textContent).toBe("3.1185,101.623");
    expect(screen.getByText(PIN_TEXT_EN.pinned)).toBeTruthy();
  });

  it("a changed address moves a pin the address put there", async () => {
    render(<Form />);
    await type("12 Jalan SS2/61, Petaling Jaya");
    await type("3 Jalan Maarof, Bangsar");
    expect(screen.getByTestId("pin").textContent).toBe("3.135,101.672");
  });

  it("once they put the pin down themselves, the address no longer moves it", async () => {
    render(<Form />);
    await type("12 Jalan SS2/61, Petaling Jaya");
    fireEvent.click(screen.getByText("tap the map"));
    expect(screen.getByTestId("pin").textContent).toBe("3.2,101.7");
    const before = asked.length;
    await type("3 Jalan Maarof, Bangsar");
    expect(screen.getByTestId("pin").textContent).toBe("3.2,101.7");
    expect(asked.length).toBe(before);
  });

  it("an address the map does not know puts no pin anywhere, and says to tap", async () => {
    render(<Form />);
    await type("Lot 99, Taman Baru Sekali");
    expect(screen.getByTestId("pin").textContent).toBe("none");
    expect(screen.getByText(PIN_TEXT_EN.notFound)).toBeTruthy();
  });

  it("the phone's location puts the pin where it is and fills an empty address with the place", async () => {
    vi.stubGlobal("navigator", {
      geolocation: { getCurrentPosition: (ok: (p: { coords: { latitude: number; longitude: number } }) => void) => ok({ coords: { latitude: 3.1328, longitude: 101.6716 } }) },
    });
    render(<Form />);
    await act(async () => {
      fireEvent.click(screen.getByText(PIN_TEXT_EN.useLocation));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(screen.getByTestId("pin").textContent).toBe("3.1328,101.6716");
    expect((screen.getByLabelText("address") as HTMLInputElement).value).toBe("Jalan Telawi, Bangsar, Kuala Lumpur, Malaysia");
    expect(asked.some((u) => u.includes("lat=3.1328") && u.includes("lng=101.6716"))).toBe(true);
  });

  it("the phone's location never overwrites an address already typed", async () => {
    vi.stubGlobal("navigator", {
      geolocation: { getCurrentPosition: (ok: (p: { coords: { latitude: number; longitude: number } }) => void) => ok({ coords: { latitude: 3.1328, longitude: 101.6716 } }) },
    });
    render(<Form />);
    fireEvent.change(screen.getByLabelText("address"), { target: { value: "Unit 5" } });
    await act(async () => {
      fireEvent.click(screen.getByText(PIN_TEXT_EN.useLocation));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect((screen.getByLabelText("address") as HTMLInputElement).value).toBe("Unit 5");
  });
});

describe("where this install looks no address up", () => {
  it("offers no Find, says to put the pin in by hand rather than that the address is unknown, and looks nothing up", async () => {
    lookupOn = false;
    render(<Form />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(screen.queryByText(PIN_TEXT_EN.find)).toBeNull();
    expect(screen.getByText(PIN_TEXT_EN.noLookup)).toBeTruthy();
    await type("12 Jalan SS2/61, Petaling Jaya");
    expect(asked).toEqual([]);
    expect(screen.queryByText(PIN_TEXT_EN.notFound)).toBeNull();
    fireEvent.click(screen.getByText("tap the map"));
    expect(screen.getByTestId("pin").textContent).toBe("3.2,101.7");
    expect(screen.getByText(PIN_TEXT_EN.pinned)).toBeTruthy();
  });

  it("offers Find where it does", async () => {
    render(<Form />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(screen.getByText(PIN_TEXT_EN.find)).toBeTruthy();
    expect(screen.getByText(PIN_TEXT_EN.hint)).toBeTruthy();
  });
});
