// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";

import { guardLeave, hasUnsaved, LeaveGuard, sameDraft, useDraft, useUnsaved } from "../../src/components/admin/unsaved";
import { useTabInAddress } from "../../src/components/admin/place";
import { FacilitiesEditor } from "../../src/components/admin/FacilitiesEditor";
import { CancelPolicyEditor } from "../../src/components/admin/CancelPolicyEditor";
import { HouseRulesEditor } from "../../src/components/admin/HouseRulesEditor";
import { WaiverEditor } from "../../src/components/admin/WaiverEditor";
import { NoticesEditor } from "../../src/components/admin/NoticesEditor";
import { TournamentDetailsEditor } from "../../src/components/admin/TournamentDetailsEditor";
import { ClassEditor } from "../../src/components/admin/ClassEditor";

/**
 * Unsaved edits on the dashboard (docs/features/venue-operations.md#the-staff-dashboard-its-place-keeping-up-its-fields,
 * B261): the browser's Back between the dashboard's own addresses asks first, in the site's own dialog, and never traps
 * anybody; `useDraft` counts a form as unsaved only while what is typed differs from what was read or saved.
 */

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
/** Until jsdom has run a history traversal (it fires `popstate` on a later task). */
const traversed = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));
const tabParam = () => new URLSearchParams(window.location.search).get("tab");

beforeEach(() => {
  window.history.replaceState(null, "", "/admin");
  vi.stubGlobal("fetch", vi.fn(async () => json({}, 404)));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

const TABS = ["bookings", "venues", "courts"] as const;

/** A dashboard in small: its tabs in the address, and a form that is dirty while its field holds anything. */
function Dashboard() {
  const [tab, setTabNow] = useTabInAddress(TABS, "bookings");
  const setTab = (next: (typeof TABS)[number]) => guardLeave(() => setTabNow(next));
  return (
    <>
      <LeaveGuard />
      <p data-testid="tab">{tab}</p>
      <button onClick={() => setTab("venues")}>Venues</button>
      <button onClick={() => setTab("courts")}>Courts</button>
      {tab === "venues" && <Form />}
    </>
  );
}
function Form() {
  const [text, setText] = useState("");
  useUnsaved(text !== "");
  return <input aria-label="Name" value={text} onChange={(e) => setText(e.target.value)} />;
}

describe("the browser's Back with unsaved edits", () => {
  it("asks in the site's own dialog, keeps the edits on Stay, and goes back on Leave", async () => {
    render(<Dashboard />);
    await settle();
    await act(async () => screen.getByRole("button", { name: "Venues" }).click());
    expect(tabParam()).toBe("venues");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Arena" } });
    expect(hasUnsaved()).toBe(true);

    await act(async () => window.history.back());
    await traversed();
    // The address is put back to the screen's, and the question asked.
    expect(screen.getByText("Leave without saving?")).toBeTruthy();
    expect(tabParam()).toBe("venues");
    expect(screen.getByTestId("tab").textContent).toBe("venues");

    // A second Back while it is open does not ask twice, and leaves the edits where they are.
    await act(async () => window.history.back());
    await traversed();
    expect(screen.getAllByText("Leave without saving?")).toHaveLength(1);
    expect(tabParam()).toBe("venues");

    await act(async () => screen.getByRole("button", { name: "Stay here" }).click());
    await settle();
    expect(screen.queryByText("Leave without saving?")).toBeNull();
    expect(screen.getByTestId("tab").textContent).toBe("venues");
    expect(screen.getByDisplayValue("Arena")).toBeTruthy();

    // Back again, and this time leave: the move is made, the edits go with the form.
    await act(async () => window.history.back());
    await traversed();
    await act(async () => screen.getByRole("button", { name: "Leave without saving" }).click());
    await traversed();
    await traversed();
    expect(tabParam()).toBeNull();
    expect(screen.getByTestId("tab").textContent).toBe("bookings");
    expect(hasUnsaved()).toBe(false);

    // Nothing unsaved now: Forward moves at once, with nothing asked.
    await act(async () => window.history.forward());
    await traversed();
    expect(screen.queryByText("Leave without saving?")).toBeNull();
    expect(screen.getByTestId("tab").textContent).toBe("venues");
  });

  it("moves at once with nothing unsaved", async () => {
    render(<Dashboard />);
    await settle();
    await act(async () => screen.getByRole("button", { name: "Courts" }).click());
    expect(tabParam()).toBe("courts");
    await act(async () => window.history.back());
    await traversed();
    expect(screen.queryByText("Leave without saving?")).toBeNull();
    expect(screen.getByTestId("tab").textContent).toBe("bookings");
  });
});

describe("a draft beside what was saved", () => {
  function Draft() {
    const [value, setValue, take, dirty] = useDraft({ name: "Arena", hours: [8, 22] });
    return (
      <>
        <input aria-label="Name" value={value.name} onChange={(e) => setValue({ ...value, name: e.target.value })} />
        <button onClick={() => take(value)}>Saved</button>
        <span data-testid="dirty">{String(dirty)}</span>
      </>
    );
  }

  it("is unsaved while it differs, not once the same value is typed back, and not once saved", async () => {
    render(<Draft />);
    expect(hasUnsaved()).toBe(false);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Annexe" } });
    expect(hasUnsaved()).toBe(true);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Arena" } });
    expect(hasUnsaved()).toBe(false);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Annexe" } });
    await act(async () => screen.getByRole("button", { name: "Saved" }).click());
    expect(screen.getByTestId("dirty").textContent).toBe("false");
    expect(hasUnsaved()).toBe(false);
  });

  it("compares plain data whatever the order of its keys", () => {
    expect(sameDraft({ a: 1, b: [1, { c: "x" }] }, { b: [1, { c: "x" }], a: 1 })).toBe(true);
    expect(sameDraft({ a: 1 }, { a: 1, b: undefined })).toBe(true);
    expect(sameDraft({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameDraft([1, 2], [2, 1])).toBe(false);
    expect(sameDraft(null, {})).toBe(false);
  });
});

describe("the staff editors that hold typed text", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    fetchMock = vi.fn(async () => json({}, 404));
    vi.stubGlobal("fetch", fetchMock);
  });
  const venue = { id: 7, name: "Arena", amenities: ["parking"], courts: [] } as never;
  const POLICY = { lateKeep: null, giveBack: false, strikeLimit: null, strikeDays: 30, onlineRefunds: "staff", refundWithinDays: 7 };

  it("facilities: a box ticked and not saved is unsaved", async () => {
    render(<FacilitiesEditor venue={venue} onSave={async () => {}} />);
    await act(async () => screen.getByRole("button", { name: /Facilities/i }).click());
    const boxes = screen.getAllByRole("checkbox");
    expect(hasUnsaved()).toBe(false);
    fireEvent.click(boxes.find((b) => !(b as HTMLInputElement).checked)!);
    expect(hasUnsaved()).toBe(true);
  });

  it("the cancellation policy: unsaved once changed, and saved again once the save is read back", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      String(url).startsWith("/api/admin/cancel-policy")
        ? json({ policy: init?.method === "POST" ? { ...POLICY, ...JSON.parse(String(init.body)), venueId: undefined } : POLICY })
        : json({}, 404)
    );
    render(<CancelPolicyEditor venueId={7} />);
    await settle();
    expect(hasUnsaved()).toBe(false);
    fireEvent.change(screen.getByLabelText("Refund days"), { target: { value: "10" } });
    expect(hasUnsaved()).toBe(true);
    await act(async () => screen.getAllByRole("button", { name: "Save" })[0].click());
    await settle();
    expect(hasUnsaved()).toBe(false);
  });

  it("house rules and the waiver: what is typed counts, what was read does not", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      String(url).startsWith("/api/admin/house-rules")
        ? json({ rules: { upcoming: 3, perWeek: null, perDay: null, aheadDays: 14, memberAheadDays: null, seriesWeeks: null } })
        : String(url).startsWith("/api/admin/waiver")
          ? json({ waiver: { text: "Play safe.", createdAt: "2026-12-01T00:00:00Z" }, signed: 4 })
          : json({}, 404)
    );
    render(
      <>
        <HouseRulesEditor venueId={7} />
        <WaiverEditor venueId={7} />
      </>
    );
    for (const b of screen.getAllByRole("button")) await act(async () => b.click());
    await settle();
    expect(screen.getByDisplayValue("Play safe.")).toBeTruthy();
    expect(hasUnsaved()).toBe(false);
    fireEvent.change(screen.getByDisplayValue("Play safe."), { target: { value: "Play safe, and wear shoes." } });
    expect(hasUnsaved()).toBe(true);
    fireEvent.change(screen.getByDisplayValue("Play safe, and wear shoes."), { target: { value: "Play safe." } });
    expect(hasUnsaved()).toBe(false);
    fireEvent.change(screen.getByDisplayValue("3"), { target: { value: "4" } });
    expect(hasUnsaved()).toBe(true);
  });

  it("a notice typed and not put up", async () => {
    render(<NoticesEditor venueId="site" intro="" />);
    await settle();
    expect(hasUnsaved()).toBe(false);
    fireEvent.change(screen.getByPlaceholderText(/Raya Open/), { target: { value: "Closed for the holiday" } });
    expect(hasUnsaved()).toBe(true);
  });

  it("a tournament's and a class's details opened for editing", async () => {
    const tn = { id: 4, name: "Open", description: null, entriesCloseOn: null, maxEntries: 16, entryFee: 20, startsOn: "2027-01-10" } as never;
    const session = { id: 9, venueId: 7, name: "Kids", instructor: "Ana", capacity: 12, price: 25, coachId: null, sport: "badminton" } as never;
    render(
      <>
        <TournamentDetailsEditor tn={tn} onSaved={() => {}} onClose={() => {}} />
        <ClassEditor session={session} onDone={() => {}} onClose={() => {}} />
      </>
    );
    await settle();
    expect(hasUnsaved()).toBe(false);
    fireEvent.change(screen.getByDisplayValue("Open"), { target: { value: "Open 2027" } });
    expect(hasUnsaved()).toBe(true);
    fireEvent.change(screen.getByDisplayValue("Open 2027"), { target: { value: "Open" } });
    expect(hasUnsaved()).toBe(false);
    fireEvent.change(screen.getByDisplayValue("Kids"), { target: { value: "Kids' squad" } });
    expect(hasUnsaved()).toBe(true);
  });

  it("every editor of the dashboard that holds typed text is registered", async () => {
    const fs = await import("node:fs");
    // Venues & staff, Courts & rates, classes, tournaments and leagues (B261). The walk-in sheet is not yet (it is
    // another change's to make).
    const registered = [
      "VenuesTab", "FacilitiesEditor", "VenueArrivalEditor", "AddonsEditor", "WhatsAppEditor", "AccessEditor", "CustomerImport",
      "HouseRulesEditor", "WaiverEditor", "CancelPolicyEditor", "ReschedulePolicyEditor", "GamePaymentPolicyEditor",
      "GamePaymentWindowEditor", "GameWithdrawalCutoffEditor", "BookingAlertsEditor", "TaxEditor", "NoticesEditor", "DateHoursRow",
      "DatedChanges", "OnlinePaymentsPanel", "StaffAccounts", "BlockedPhonesPanel", "CourtsTab", "PeakHoursEditor",
      "BookingPolicyEditor", "ConcessionsEditor", "HoldPolicyEditor", "LaunchWindowsPanel", "OutagesPanel", "ResourcesEditor",
      "CashUpPanel", "ClassesTab", "ClassEditor", "TournamentsTab", "TournamentDetailsEditor", "LeaguesTab", "TeamLeaguesPanel",
      "LaddersPanel",
    ];
    for (const name of registered) {
      const source = fs.readFileSync(`src/components/admin/${name}.tsx`, "utf8");
      expect(/\buse(Unsaved|Draft)[(<]/.test(source), name).toBe(true);
    }
  });
});
