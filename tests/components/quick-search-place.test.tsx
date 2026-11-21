// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { QuickSearch } from "../../src/app/QuickSearch";

/**
 * The home page's quick search when the phone will not say where it is (src/app/QuickSearch.tsx): it says so and
 * offers a place to type right there, looked up as the search page does, and searches around it.
 */

afterEach(() => {
  vi.unstubAllGlobals();
  push.mockReset();
});

describe("near me, refused", () => {
  it("offers a place to type on the spot, and searches around the place found", async () => {
    vi.stubGlobal("navigator", { ...navigator, geolocation: { getCurrentPosition: (_ok: unknown, fail: () => void) => fail() } });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => (String(url).includes("Bangsar") ? { found: { lat: 3.13, lng: 101.67 } } : { found: null }) }))
    );
    render(<QuickSearch sports={["badminton"]} />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: /Near me/ })));
    const box = screen.getByTestId("quick-place");
    expect(box.textContent).toContain("We couldn't get your location. Type a place instead.");
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "Nowhere" } });
    await act(async () => void fireEvent.submit(box));
    expect(screen.getByTestId("quick-place").textContent).toContain("find");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Bangsar" } });
    await act(async () => void fireEvent.submit(screen.getByTestId("quick-place")));
    expect(screen.queryByTestId("quick-place")).toBeNull();
    expect(screen.getByRole("button", { name: /Bangsar/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Show free courts/ }));
    expect(push.mock.calls[0][0]).toContain("near=3.13000%2C101.67000");
  });
});
