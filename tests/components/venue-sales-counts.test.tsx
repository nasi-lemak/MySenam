// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StrictMode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, cleanup, render, screen } from "@testing-library/react";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import SalesCount, { COUNT_URL } from "../../src/components/fit/SalesCount";
import { VenueSalesCounts } from "../../src/components/admin/VenueSalesCounts";
import { SALES_CTAS } from "../../src/lib/venue-sales-events";
import ForVenuesPage from "../../src/app/for-venues/page";
import ForVenueTypePage from "../../src/app/for-venues/[type]/page";

/**
 * The sales pages counting themselves in the browser (ADR 0100): the page and a choice's kinds once for each page
 * shown, a call to action on its click, nothing for a browser that asks not to be tracked; every call to action on the
 * pages marked; and the platform owner's table of the totals.
 */

let beacon: ReturnType<typeof vi.fn>;
const sent = () => beacon.mock.calls.map((c) => [c[0], JSON.parse(String(c[1]))]);

beforeEach(() => {
  beacon = vi.fn(() => true);
  Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true, writable: true });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, "globalPrivacyControl", { value: undefined, configurable: true });
  delete process.env.MYSENAM_MARKETPLACE;
});

describe("SalesCount", () => {
  it("sends the page's counts once, even when React runs its effects twice", () => {
    render(
      <StrictMode>
        <SalesCount beacons={[{ event: "view", subject: "for-venues" }, { event: "fit", subject: "swimming" }]} />
      </StrictMode>
    );
    expect(sent()).toEqual([
      [COUNT_URL, { event: "view", subject: "for-venues" }],
      [COUNT_URL, { event: "fit", subject: "swimming" }],
    ]);
  });

  it("sends a call to action on its click, by one listener, and nothing for other clicks", () => {
    render(
      <div>
        <SalesCount beacons={[]} />
        <a href="#x" data-count="cta:hero-setup">
          <span>Set up</span>
        </a>
        <button type="button">Other</button>
      </div>
    );
    act(() => screen.getByText("Set up").click());
    act(() => screen.getByText("Other").click());
    expect(sent()).toEqual([[COUNT_URL, { event: "cta", subject: "hero-setup" }]]);
  });

  it("sends nothing for a browser that asks not to be tracked", () => {
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true, configurable: true });
    render(
      <div>
        <SalesCount beacons={[{ event: "view", subject: "for-venues" }]} />
        <a href="#x" data-count="cta:hero-setup">
          Set up
        </a>
      </div>
    );
    act(() => screen.getByText("Set up").click());
    expect(beacon).not.toHaveBeenCalled();
  });
});

describe("the sales pages", () => {
  const dom = (markup: string) => new DOMParser().parseFromString(`<!doctype html><body>${markup}</body>`, "text/html");
  const marks = (d: Document) => [...d.querySelectorAll("[data-count]")].map((e) => e.getAttribute("data-count"));

  it("mark every call to action with a listed id, and set no attribute that names the visitor", async () => {
    process.env.MYSENAM_MARKETPLACE = "on";
    const bare = dom(renderToStaticMarkup((await ForVenuesPage({ searchParams: Promise.resolve({}) })) as never));
    const chosen = dom(renderToStaticMarkup((await ForVenuesPage({ searchParams: Promise.resolve({ types: "swimming" }) })) as never));
    const type = dom(renderToStaticMarkup((await ForVenueTypePage({ params: Promise.resolve({ type: "swimming" }), searchParams: Promise.resolve({}) })) as never));
    const all = new Set([...marks(bare), ...marks(chosen), ...marks(type)]);
    expect([...all].sort()).toEqual(SALES_CTAS.map((id) => `cta:${id}`).sort());
    expect(marks(bare)).toEqual(expect.arrayContaining(["cta:hero-setup", "cta:hero-fit", "cta:picker-submit", "cta:industry-guide", "cta:pricing-full", "cta:final-setup", "cta:final-pricing"]));
    expect(marks(chosen)).toEqual(expect.arrayContaining(["cta:result-apply", "cta:result-pricing"]));
    expect(marks(type)).toEqual(expect.arrayContaining(["cta:type-combine", "cta:type-all", "cta:result-apply"]));
  });
});

describe("the platform owner's table", () => {
  const json = (body: unknown, status = 200) => ({
    ok: status < 400,
    status,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  });

  it("shows the totals by event and subject, and by day", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json({
          from: "2026-11-07",
          to: "2026-12-06",
          daysShown: 30,
          totals: [
            { event: "view", subject: "for-venues", count: 9 },
            { event: "cta", subject: "hero-setup", count: 3 },
            { event: "register-done", subject: "fit", count: 1 },
          ],
          days: [{ day: "2026-12-06", counts: { view: 9, cta: 3, fit: 0, "register-start": 0, "register-done": 1 } }],
        })
      )
    );
    render(<VenueSalesCounts />);
    await act(async () => {});
    expect(screen.getByText(/13 counted in 30 days/)).toBeTruthy();
    expect(screen.getByTestId("vsc-view-for-venues").textContent).toBe("Page viewedfor-venues9");
    expect(screen.getByTestId("vsc-cta-hero-setup").textContent).toContain("3");
    expect(screen.getByTestId("vsc-register-done-fit").textContent).toBe("Application madewith a choice1");
    expect(screen.getByTestId("vsc-day-2026-12-06").textContent).toBe("2026-12-0693001");
  });

  it("says when nothing was counted, and is not shown where there are no sales pages", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ from: "2026-11-07", to: "2026-12-06", daysShown: 30, totals: [], days: [] })));
    render(<VenueSalesCounts />);
    await act(async () => {});
    expect(screen.getByText("Nothing counted in the last 30 days.")).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Not found." }, 404)));
    render(<VenueSalesCounts />);
    await act(async () => {});
    expect(screen.queryByTestId("venue-sales-counts")).toBeNull();
  });
});
