// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";

import { GoLiveBanner } from "../../src/components/admin/GoLiveBanner";
import { SetupChecklist } from "../../src/components/admin/SetupChecklist";
import { setupComplete, setupSteps } from "../../src/lib/setup-steps";

/**
 * A draft venue's checklist and go-live banner tick off what was saved under
 * Venue details at once. Saving there changes no tab and no court count, so
 * before the "setup:refresh" event they kept saying the hours still needed
 * checking (found by the Venue 1 acceptance scenario).
 */

let fetchMock: ReturnType<typeof vi.fn>;
const json = (body: unknown) => ({ ok: true, json: async () => body });

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const setup = (detailsChecked: boolean) => ({
  venueId: 7,
  courts: 1,
  detailsChecked,
  testBooking: false,
  onlinePayment: false,
  photos: false,
  facilities: false,
  dismissed: false,
  complete: false,
});

describe("after something is saved under Venue details", () => {
  it("the set-up checklist reads itself again and ticks the hours off", async () => {
    let checked = false;
    fetchMock.mockImplementation(async () => json(setup(checked)));
    render(<SetupChecklist venueId={7} refreshKey="venues:1" onGo={() => {}} />);
    await act(async () => {});
    expect(screen.getByText("2 steps to go")).toBeTruthy();

    checked = true;
    await act(async () => {
      window.dispatchEvent(new Event("setup:refresh"));
    });
    expect(screen.getByText("1 step to go")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("the go-live banner reads itself again: a pin put down is no longer missing", async () => {
    let missing = ["Pin the venue on the map."];
    fetchMock.mockImplementation(async () => json({ state: "draft", suspension: null, request: { status: "draft", reason: null }, missing }));
    render(<GoLiveBanner venueId={7} refreshKey="venues:1" onChange={() => {}} />);
    await act(async () => {});
    expect(screen.getByText("Pin the venue on the map.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Ask to go live" }) as HTMLButtonElement).disabled).toBe(true);

    missing = [];
    await act(async () => {
      window.dispatchEvent(new Event("setup:refresh"));
    });
    expect(screen.queryByText("Pin the venue on the map.")).toBeNull();
    expect((screen.getByRole("button", { name: "Ask to go live" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("stops listening once it is gone", async () => {
    fetchMock.mockImplementation(async () => json(setup(false)));
    const { unmount } = render(<SetupChecklist venueId={7} refreshKey="venues:1" onGo={() => {}} />);
    await act(async () => {});
    unmount();
    window.dispatchEvent(new Event("setup:refresh"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("the checklist's steps are the guide plan's (COM-04)", () => {
  const facts = { courts: 1, detailsChecked: true, testBooking: true, onlinePayment: true, photos: false, facilities: false, counterSells: false, onlineMoney: true, holidays: false };

  it("lists the cancellation review where money is taken online, counts it, and opens it in the guide", async () => {
    const steps = setupSteps({ ...facts, cancellationReviewed: false });
    fetchMock.mockImplementation(async () => json({ venueId: 7, ...facts, cancellationReviewed: false, dismissed: false, steps, complete: setupComplete(steps) }));
    const onGo = vi.fn();
    render(<SetupChecklist venueId={7} refreshKey="venues:1" onGo={onGo} />);
    await act(async () => {});
    expect(screen.getByText("1 step to go")).toBeTruthy();
    expect(screen.getByText("Review your cancellation and refund terms")).toBeTruthy();
    act(() => screen.getAllByRole("button", { name: /Guide/ }).at(-1)!.click());
    expect(onGo).toHaveBeenCalledWith("guide");
    expect(new URLSearchParams(window.location.search).get("step")).toBe("cancellation-terms");
  });

  it("goes once the review is recorded, as the plan counts the venue set up", async () => {
    const steps = setupSteps({ ...facts, cancellationReviewed: true });
    fetchMock.mockImplementation(async () => json({ venueId: 7, ...facts, cancellationReviewed: true, dismissed: false, steps, complete: setupComplete(steps) }));
    const { container } = render(<SetupChecklist venueId={7} refreshKey="venues:1" onGo={() => {}} />);
    await act(async () => {});
    expect(container.textContent).toBe("");
  });

  it("does not list the review for a venue taking no money online", async () => {
    const counter = { ...facts, onlinePayment: false, onlineMoney: false, testBooking: false, cancellationReviewed: false };
    const steps = setupSteps(counter);
    fetchMock.mockImplementation(async () => json({ venueId: 7, ...counter, dismissed: false, steps, complete: setupComplete(steps) }));
    render(<SetupChecklist venueId={7} refreshKey="venues:1" onGo={() => {}} />);
    await act(async () => {});
    expect(screen.getByText("1 step to go")).toBeTruthy();
    expect(screen.queryByText("Review your cancellation and refund terms")).toBeNull();
  });
});

// B315: the test-booking step said booking on the venue's own page shows what customers see, but a signed-in owner gets the
// counter's form there (docs/product/marketplace.md#test-bookings-before-going-live), as does the guide's try-it step.
describe("the test booking step", () => {
  it("says the page gives staff the counter's form, not what customers see", async () => {
    fetchMock.mockImplementation(async () => json(setup(true)));
    render(<SetupChecklist venueId={7} refreshKey="venues:1" onGo={() => {}} />);
    await act(async () => {});
    const step = screen.getByText("Make a test booking").closest("li") ?? document.body;
    expect(step.textContent).toMatch(/counter's booking form/);
    expect(step.textContent).not.toMatch(/see what customers see/);
  });

  it("is worded the same in the guide's try-it step", async () => {
    const { staffTranslator } = await import("../../src/lib/staff-i18n");
    const t = staffTranslator("en");
    expect(t("gs.try.customer.title")).not.toMatch(/as a customer/);
    expect(t("gs.try.customer.body")).toMatch(/counter's form/);
    expect(t("gs.try.customer.body")).not.toMatch(/as a customer would/);
  });
});

// B318: nothing in setting up said to fill in the public holidays, priced like the weekend once listed, and the holidays'
// *Fill in* started on "every state" whatever the address said. The checklist offers it as an optional step, filled in for
// the state the address names.
describe("the public holidays step", () => {
  const base = { venueId: 7, courts: 1, detailsChecked: true, testBooking: false, onlinePayment: false, photos: false, facilities: false, counterSells: false, onlineMoney: false, cancellationReviewed: false, dismissed: false };
  const answer = (over: Record<string, unknown>) => {
    const facts = { ...base, holidays: false, ...over } as typeof base & { holidays: boolean };
    const steps = setupSteps(facts);
    return { ...facts, steps, complete: setupComplete(steps) };
  };

  it("is offered, optional, and fills in the holidays for the state the address names", async () => {
    let holidays = false;
    const posted: unknown[] = [];
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).startsWith("/api/admin/holidays")) {
        posted.push(JSON.parse(String(init?.body)));
        holidays = true;
        return json({ added: 14, holidays: [] });
      }
      return json(answer({ holidays, holidayState: "Selangor" }));
    });
    render(<SetupChecklist venueId={7} refreshKey="venues:1" onGo={() => {}} />);
    await act(async () => {});
    const step = screen.getByText("Fill in the public holidays").closest("li")!;
    expect(step.textContent).toMatch(/Optional/);
    expect(step.textContent).toMatch(/for Selangor/);
    // Optional: it is not one of the steps counted as left.
    expect(screen.getByText("1 step to go")).toBeTruthy();
    await act(async () => screen.getByRole("button", { name: "Fill in for Selangor" }).click());
    expect(posted).toEqual([{ venueId: 7, fill: true, state: "Selangor" }]);
    // Read again: ticked off.
    expect(screen.getByText("Fill in the public holidays").closest("li")!.textContent).toMatch(/done/);
  });

  it("sends staff to choose the state where the address names none", async () => {
    fetchMock.mockImplementation(async () => json(answer({ holidayState: null })));
    const onGo = vi.fn();
    render(<SetupChecklist venueId={7} refreshKey="venues:1" onGo={onGo} />);
    await act(async () => {});
    const step = screen.getByText("Fill in the public holidays").closest("li")!;
    expect(step.querySelector("button")?.textContent).not.toMatch(/Fill in for/);
    expect(step.textContent).toMatch(/choosing your state where it asks/);
  });
});
