// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";

import { AttentionPanel } from "../../src/components/admin/AttentionPanel";
import { StaffMayProvider } from "../../src/components/admin/StaffMay";
import { TodayOverview } from "../../src/components/admin/TodayOverview";
import { clearToday, reportToday } from "../../src/components/admin/today-signals";
import { staffMay, type StaffRole } from "../../src/lib/roles";

/**
 * *Today*'s queues (EO12) and the day's cash-up (ES11; docs/features/venue-operations.md#today): a queue worked on
 * another tab has a line on *Today* when something waits in it, and the line opens that tab on its venue with its rows
 * in view and the focus in them; a queue with nothing waiting has no line; a queue only a manager works is not told to
 * front desk; and the day's cash-up is one button away.
 */

let attention: Record<string, unknown>;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  clearToday();
  window.history.replaceState(null, "", "/admin?tab=bookings&venue=1");
  attention = { open: [], recent: [] };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const body = url.startsWith("/api/admin/attention") ? attention : {};
      return { ok: true, status: 200, clone() { return this; }, json: async () => body };
    })
  );
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  document.querySelectorAll("[data-test-part]").forEach((el) => el.remove());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const today = () => (
  <TodayOverview date="2026-12-19" bookings={[]} kitOut={[]} owedCount={0} now={Date.now()} revenue={0} collected={0} outstanding={0} onOpen={() => undefined} />
);

async function show(role: StaffRole) {
  render(
    <StaffMayProvider may={staffMay(role)}>
      {today()}
      <AttentionPanel />
    </StaffMayProvider>
  );
  await act(async () => {});
}

/** A part another tab draws once it is open, put on the page as that tab would, with a button to act on its rows. */
function drawn(id: string): HTMLElement {
  const part = document.createElement("div");
  part.id = id;
  part.dataset.testPart = "";
  part.innerHTML = "<button>Mark checked</button>";
  document.body.appendChild(part);
  return part;
}

const waiting = {
  paymentChecks: [{ venueId: 2, venueName: "Arena Dua", count: 2, owed: 10, oldest: "2026-12-18" }],
  refundsOverdue: [{ venueId: 2, venueName: "Arena Dua", count: 1, amount: 20, oldestDays: 9 }],
  people: { noShow: { answersWaiting: 1, oldestWaitingDays: 2, legacyPlatform: 0, hosts: [] }, expiring: [], low: [], strikes: [], coaches: [] },
};

describe("Today's queues on other tabs", () => {
  it("gives a manager a line for each queue with something waiting, which opens its tab on its venue with its rows in view and the focus in them", async () => {
    Object.assign(attention, waiting);
    await show("manager");
    const decide = screen.getByTestId("today-decide");
    expect(decide.textContent).toContain("2 payments to check");
    expect(decide.textContent).toContain("1 refund overdue");
    expect(decide.textContent).toContain("1 answer to a no-show mark to decide");

    await act(async () => within(decide).getByText("2 payments to check").click());
    const address = new URLSearchParams(window.location.search);
    expect(address.get("tab")).toBe("venues");
    expect(address.get("venue")).toBe("2");
    // The tab's panel arrives after the move: its rows are looked for until they are there.
    const part = drawn("payments-to-check");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(part.scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement).toBe(part.querySelector("button"));
  });

  it("unfolds the panel a queue is folded in when its line is chosen", async () => {
    Object.assign(attention, waiting);
    await show("manager");
    const fold = document.createElement("details");
    fold.id = "no-show-marks";
    fold.dataset.testPart = "";
    fold.innerHTML = "<summary>No-show marks</summary>";
    document.body.appendChild(fold);
    await act(async () => within(screen.getByTestId("today-decide")).getByText("1 answer to a no-show mark to decide").click());
    expect(fold.open).toBe(true);
    expect(document.activeElement).toBe(fold);
  });

  it("does not tell front desk of queues only a manager works", async () => {
    Object.assign(attention, waiting);
    await show("desk");
    expect(screen.getByTestId("today-overview").textContent).not.toMatch(/payments? to check|refunds? overdue|no-show mark/);
  });

  it("has no line for a queue with nothing waiting, and says nothing needs you when nothing does", async () => {
    Object.assign(attention, { paymentChecks: [], refundsOverdue: [] });
    await show("manager");
    expect(screen.queryByTestId("today-decide")).toBeNull();
    expect(screen.getByTestId("today-nothing")).toBeTruthy();
  });

  // B314: the platform owner's Today said "Nothing needs you right now" while a venue waited to go live.
  it("gives the platform owner a line for venues waiting to go live, which opens Going live", async () => {
    Object.assign(attention, { applicationsWaiting: 1 });
    await show("manager");
    expect(screen.queryByTestId("today-nothing")).toBeNull();
    const decide = screen.getByTestId("today-decide");
    expect(decide.textContent).toContain("1 venue waiting to go live");
    await act(async () => within(decide).getByText("1 venue waiting to go live").click());
    expect(new URLSearchParams(window.location.search).get("tab")).toBe("venues");
    const part = drawn("venue-applications");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(part.scrollIntoView).toHaveBeenCalled();
  });

  it("has no going-live line where none waits, or for anybody but the owner (null)", async () => {
    for (const applicationsWaiting of [0, null]) {
      cleanup();
      clearToday();
      Object.assign(attention, { applicationsWaiting });
      await show("manager");
      expect(screen.getByTestId("today-nothing")).toBeTruthy();
    }
  });

  it("names the venue on each line where queues wait at more than one", async () => {
    Object.assign(attention, {
      paymentChecks: [
        { venueId: 1, venueName: "Arena Satu", count: 1, owed: 0, oldest: "2026-12-18" },
        { venueId: 2, venueName: "Arena Dua", count: 3, owed: 0, oldest: "2026-12-18" },
      ],
    });
    await show("manager");
    const decide = screen.getByTestId("today-decide");
    await act(async () => within(decide).getByText("1 payment to check · Arena Satu").click());
    expect(new URLSearchParams(window.location.search).get("venue")).toBe("1");
    expect(decide.textContent).toContain("3 payments to check · Arena Dua");
  });
});

describe("the day's cash-up from Today", () => {
  it("opens Customers & sales at the cash-up, for either role", async () => {
    for (const role of ["manager", "desk"] as const) {
      clearToday();
      window.history.replaceState(null, "", "/admin?tab=bookings");
      await show(role);
      await act(async () => screen.getByTestId("today-cash-up").click());
      expect(new URLSearchParams(window.location.search).get("tab")).toBe("credit");
      const part = drawn("cash-up");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(document.activeElement).toBe(part.querySelector("button"));
      part.remove();
      cleanup();
    }
  });

  it("opens whatever tab a panel's line names, as a step in history", async () => {
    reportToday({ key: "x", label: "1 thing", count: 1, target: "elsewhere", tab: "reports" });
    render(today());
    await act(async () => screen.getByText("1 thing").click());
    expect(new URLSearchParams(window.location.search).get("tab")).toBe("reports");
    window.history.back();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(new URLSearchParams(window.location.search).get("tab")).toBe("bookings");
  });
});
