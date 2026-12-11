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
  const facts = { courts: 1, detailsChecked: true, testBooking: true, onlinePayment: true, photos: false, facilities: false, counterSells: false, onlineMoney: true };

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
