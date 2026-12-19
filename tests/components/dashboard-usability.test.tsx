// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";

import { CourtsTab } from "../../src/components/admin/CourtsTab";
import { VenuesTab } from "../../src/components/admin/VenuesTab";
import { OccupancyTab } from "../../src/components/admin/OccupancyTab";
import { VouchersPanel } from "../../src/components/admin/VouchersPanel";
import { CashUpPanel } from "../../src/components/admin/CashUpPanel";
import { GoLiveBanner } from "../../src/components/admin/GoLiveBanner";
import { SetupChecklist } from "../../src/components/admin/SetupChecklist";
import { FirstRun } from "../../src/components/admin/FirstRun";
import { TabNamesProvider } from "../../src/components/admin/TabNames";
import { OutcomeBanner, type Outcome } from "../../src/components/admin/Outcome";
import { guardLeave, hasUnsaved, LeaveGuard } from "../../src/components/admin/unsaved";
import { openAndReveal, useOpenWhenAsked } from "../../src/components/admin/reveal";
import { useDashboardVenue } from "../../src/components/admin/place";
import { CounterSalesPanel } from "../../src/components/admin/CounterSalesPanel";
import { EntryDesk } from "../../src/components/admin/EntryDesk";
import { ContactMySenam } from "../../src/components/admin/ContactMySenam";
import { WalkInSheet } from "../../src/components/admin/WalkInSheet";
import type { Admin } from "../../src/lib/admin-auth";

/**
 * Everyday usability on the venue dashboard (docs/features/venue-operations.md#the-staff-dashboard-its-place-keeping-up-its-fields;
 * the checklist and the go-live banner in docs/features/venue-guide.md#the-checklist-and-the-journey): one venue for every screen, what a save did said beside it, unsaved edits asked about before
 * they are lost, the go-live banner's and the checklist's steps landing on the form, the checklist folded rather than
 * hidden for good, the door's button named as an action, and the small dead ends (the first run's tab names, closed
 * days' dates and their re-open).
 */

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
let fetchMock: ReturnType<typeof vi.fn>;
const scrolled = vi.fn();

beforeEach(() => {
  window.history.replaceState(null, "", "/admin");
  scrolled.mockReset();
  Element.prototype.scrollIntoView = scrolled;
  fetchMock = vi.fn(async () => json({}, 404));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

const venueParam = () => new URLSearchParams(window.location.search).get("venue");
const court = { id: 1, venueId: 7, name: "Court 1", sport: "badminton", capacity: 1, offPeakRate: 20, peakRate: 30, memberOffPeakRate: null, memberPeakRate: null, deposit: 0, activities: [], unmanned: false };
const courtsVenues = [
  { id: 7, name: "Arena", courts: [court] },
  { id: 8, name: "Annexe", courts: [] },
] as never;

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

describe("one venue for every screen", () => {
  function Probe({ name }: { name: string }) {
    const [venueId, setVenueId] = useDashboardVenue([{ id: 1 }, { id: 2 }]);
    return (
      <button data-testid={name} onClick={() => setVenueId(venueId === 1 ? 2 : 1)}>
        {venueId}
      </button>
    );
  }

  it("opens on the venue in the address, and every panel open at once follows a change made in any", async () => {
    window.history.replaceState(null, "", "/admin?tab=credit&venue=2");
    render(
      <>
        <Probe name="a" />
        <Probe name="b" />
      </>
    );
    expect(screen.getByTestId("a").textContent).toBe("2");
    expect(screen.getByTestId("b").textContent).toBe("2");
    await act(async () => screen.getByTestId("a").click());
    expect(screen.getByTestId("a").textContent).toBe("1");
    expect(screen.getByTestId("b").textContent).toBe("1");
    expect(venueParam()).toBe("1");
  });

  it("a tab that kept its own venue (occupancy) opens on the addressed one and writes its choice back", async () => {
    window.history.replaceState(null, "", "/admin?tab=occupancy&venue=8");
    fetchMock.mockImplementation(async () => json({ days: [], courts: [] }));
    render(<OccupancyTab venues={courtsVenues} />);
    await settle();
    expect(fetchMock.mock.calls.map((c) => String(c[0])).some((u) => u.startsWith("/api/admin/occupancy?venueId=8&"))).toBe(true);
    fireEvent.change(screen.getByRole("combobox", { name: "Venue" }), { target: { value: "7" } });
    expect(venueParam()).toBe("7");
  });

  it("the cash-up keeps its own list, showing the venue chosen on another panel: never a branch nobody picked", async () => {
    window.history.replaceState(null, "", "/admin?tab=credit&venue=8");
    const venues = [
      { id: 7, name: "Arena", courts: [] },
      { id: 8, name: "Annexe", courts: [] },
    ] as never;
    const { container } = render(
      <>
        <VouchersPanel venues={venues} />
        <CashUpPanel venues={venues} />
      </>
    );
    await settle();
    const lists = () => [...container.querySelectorAll("select")].filter((s) => [...s.options].some((o) => o.text === "Annexe")) as HTMLSelectElement[];
    expect(lists()).toHaveLength(2);
    expect(lists().map((s) => s.value)).toEqual(["8", "8"]);
    fireEvent.change(lists()[0], { target: { value: "7" } });
    expect(lists().map((s) => s.value)).toEqual(["7", "7"]);
    await settle();
    expect(fetchMock.mock.calls.map((c) => String(c[0])).some((u) => u.startsWith("/api/admin/cash-up?venueId=7"))).toBe(true);
  });
});

describe("the counter sale, the entry desk, the walk-in sheet and the support form on the dashboard's venue (B260)", () => {
  const two = [
    { id: 7, name: "Arena", courts: [] },
    { id: 8, name: "Annexe", courts: [] },
  ] as never;
  const asked = (path: string) => fetchMock.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith(path));
  const venueLists = (container: HTMLElement) =>
    [...container.querySelectorAll("select")].filter((s) => [...s.options].some((o) => o.text === "Annexe")) as HTMLSelectElement[];

  it("open on the venue in the address, and every one follows a venue chosen in any of them", async () => {
    window.history.replaceState(null, "", "/admin?tab=bookings&venue=8");
    fetchMock.mockImplementation(async (url: string) => {
      // The entry desk shows only where a resource takes entries.
      if (url.startsWith("/api/admin/entries")) return json({ resources: [{ courtId: 5, venueId: 8, name: "Gym Floor", sport: "gym", capacity: 20, price: 15, maxStay: 240, selfCheckIn: false, count: { courtId: 5, capacity: 20, entries: 0, held: 0, free: 20, level: "quiet" } }], inNow: [] });
      if (url.startsWith("/api/availability")) return json({ courts: [], zone: "Asia/Kuala_Lumpur" });
      if (url.startsWith("/api/admin/counter-sales")) return json({});
      return json({}, 404);
    });
    const { container } = render(
      <>
        <CounterSalesPanel venues={two} />
        <EntryDesk venues={two} />
        <WalkInSheet venues={two} date="2026-12-19" onBooked={() => {}} onClose={() => {}} />
        <ContactMySenam venues={two} email="desk@example.com" />
      </>
    );
    await settle();
    expect(venueLists(container).map((s) => s.value)).toEqual(["8", "8", "8", "8"]);
    expect(asked("/api/admin/counter-sales?venueId=8").length).toBeGreaterThan(0);
    expect(asked("/api/admin/entries?venueId=8").length).toBeGreaterThan(0);
    expect(asked("/api/availability?venueId=8").length).toBeGreaterThan(0);
    // Chosen on the support form: the dashboard's venue, so the counter sale, the desk and the sheet move with it.
    await act(async () => fireEvent.change(venueLists(container)[3], { target: { value: "7" } }));
    await settle();
    expect(venueParam()).toBe("7");
    expect(venueLists(container).map((s) => s.value)).toEqual(["7", "7", "7", "7"]);
    expect(asked("/api/admin/counter-sales?venueId=7").length).toBeGreaterThan(0);
    expect(asked("/api/availability?venueId=7").length).toBeGreaterThan(0);
  });

  it("the counter sale's cart is emptied when the venue changes on another panel: one venue's items are never sold at another", async () => {
    window.history.replaceState(null, "", "/admin?tab=credit&venue=8");
    fetchMock.mockImplementation(async (url: string) =>
      url.startsWith("/api/admin/addons") ? json({ addons: [{ id: 3, name: "Shuttlecocks", price: 12, active: true }] }) : json({}, 404)
    );
    const { container } = render(
      <>
        <CounterSalesPanel venues={two} />
        <CashUpPanel venues={two} />
      </>
    );
    await settle();
    await act(async () => screen.getByRole("button", { name: /Shuttlecocks/ }).click());
    expect(screen.getByRole("button", { name: "One more Shuttlecocks" })).toBeTruthy();
    await act(async () => fireEvent.change(venueLists(container)[1], { target: { value: "7" } }));
    await settle();
    expect(venueLists(container)[0].value).toBe("7");
    expect(screen.queryByRole("button", { name: "One more Shuttlecocks" })).toBeNull();
  });
});

describe("what a save did, where the member of staff is looking", () => {
  it("a court's Save says it beside the row, not in a banner above the table", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/admin/courts/1" && init?.method === "PATCH") return json({ court: { ...court, offPeakRate: 25 } });
      if (url === "/api/admin/auth/me") return json({ venues: courtsVenues });
      return json({}, 404);
    });
    render(<CourtsTab venues={courtsVenues} onVenuesChange={() => {}} />);
    await settle();
    const row = screen.getByTestId("door-state").closest("tr")!;
    const offPeak = row.querySelectorAll('input[type="number"]')[0] as HTMLInputElement;
    fireEvent.change(offPeak, { target: { value: "25" } });
    expect(within(row).getByText("Unsaved changes")).toBeTruthy();
    await act(async () => within(row).getByRole("button", { name: "Save" }).click());
    await settle();
    expect(within(row).getByTestId("outcome-beside").textContent).toContain("Court 1");
    expect(screen.queryByTestId("outcome-banner")).toBeNull();
  });

  it("a banner that changes out of sight floats its message at the foot of the screen, and the page stays where it is", async () => {
    vi.useFakeTimers();
    try {
      const outcome: Outcome = { error: null, notice: null, at: null };
      const { rerender } = render(<OutcomeBanner outcome={outcome} />);
      rerender(<OutcomeBanner outcome={{ ...outcome, notice: "Saved Arena." }} />);
      // A save far down a long page used to throw it up to the banner (14,700 px on a phone, under the sticky header).
      expect(scrolled).not.toHaveBeenCalled();
      expect(screen.getByTestId("outcome-float").textContent).toContain("Saved Arena.");
      expect(screen.getByRole("status").textContent).toContain("Saved Arena.");
      // A notice goes by itself; an error stays until it is closed.
      act(() => void vi.advanceTimersByTime(6000));
      expect(screen.queryByTestId("outcome-float")).toBeNull();
      rerender(<OutcomeBanner outcome={{ ...outcome, error: "Could not save." }} />);
      act(() => void vi.advanceTimersByTime(60000));
      expect(screen.getByRole("alert").textContent).toContain("Could not save.");
      act(() => screen.getByRole("button", { name: "Close" }).click());
      expect(screen.queryByTestId("outcome-float")).toBeNull();
      // One with a place of its own is shown there, not here.
      rerender(<OutcomeBanner outcome={{ ...outcome, notice: "Saved Court 1.", at: "court-1" }} />);
      expect(screen.queryByTestId("outcome-banner")).toBeNull();
      expect(screen.queryByTestId("outcome-float")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("unsaved edits", () => {
  it("are asked about before a change of venue throws them away, and before the page is closed", async () => {
    window.history.replaceState(null, "", "/admin?tab=courts&venue=7");
    render(
      <>
        <LeaveGuard />
        <CourtsTab venues={courtsVenues} onVenuesChange={() => {}} />
      </>
    );
    await settle();
    const row = screen.getByTestId("door-state").closest("tr")!;
    fireEvent.change(row.querySelectorAll('input[type="number"]')[0], { target: { value: "25" } });
    expect(hasUnsaved()).toBe(true);

    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);

    const venue = screen.getAllByRole("combobox", { name: "Venue" })[0] as HTMLSelectElement;
    await act(async () => fireEvent.change(venue, { target: { value: "8" } }));
    expect(screen.getByText("Leave without saving?")).toBeTruthy();
    await act(async () => screen.getByRole("button", { name: "Stay here" }).click());
    expect(venueParam()).toBe("7");
    expect(screen.getByDisplayValue("25")).toBeTruthy();

    await act(async () => fireEvent.change(venue, { target: { value: "8" } }));
    await act(async () => screen.getByRole("button", { name: "Leave without saving" }).click());
    await settle();
    expect(venueParam()).toBe("8");
    // The row is gone with its venue, and with it what was unsaved.
    expect(hasUnsaved()).toBe(false);
    const after = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it("nothing unsaved, nothing asked: the change happens at once", () => {
    const go = vi.fn();
    render(<LeaveGuard />);
    guardLeave(go);
    expect(go).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Leave without saving?")).toBeNull();
  });
});

describe("the door's button", () => {
  it("is named as an action, with what the door is now beside it, and brings its panel into view with the code ready", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/admin/courts/1") return json({ court, access: { code: "4821", changedAt: null, stale: false } });
      return json({}, 404);
    });
    render(<CourtsTab venues={courtsVenues} onVenuesChange={() => {}} />);
    await settle();
    const row = screen.getByTestId("door-state").closest("tr")!;
    expect(within(row).getByTestId("door-state").textContent).toBe("staffed");
    expect(within(row).queryByRole("button", { name: "staffed" })).toBeNull();
    const landed: string[] = [];
    scrolled.mockImplementation(function (this: Element) {
      landed.push(this.id);
    });
    await act(async () => within(row).getByRole("button", { name: "Door code" }).click());
    await act(async () => void (await new Promise((r) => setTimeout(r, 120))));
    expect(landed).toContain("court-door");
    expect((document.activeElement as HTMLInputElement).value).toBe("4821");
  });
});

describe("the go-live banner's missing items", () => {
  function PinPickerProbe({ venueId }: { venueId: number }) {
    const [open, setOpen] = useState(false);
    useOpenWhenAsked(`venue-pin-${venueId}`, () => setOpen(true));
    return open ? <div id={`venue-pin-${venueId}`}><input aria-label="Find" /></div> : <p>closed</p>;
  }

  it("are each a button to where it is put right: the map opened on this venue, the form to add courts", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith("/api/admin/go-live"))
        return json({
          state: "draft",
          suspension: null,
          request: { status: "draft", reason: null },
          missing: ["Pin the venue on the map."],
          missingPhrases: [{ key: "srv.app.pin" }],
        });
      return json({ bookings: [] });
    });
    const onGo = vi.fn();
    render(<GoLiveBanner venueId={7} refreshKey="bookings:1" onChange={() => {}} onGo={onGo} />);
    await settle();
    await act(async () => screen.getByRole("button", { name: "Pin the venue on the map." }).click());
    expect(onGo).toHaveBeenCalledWith("venues");
    expect(venueParam()).toBe("7");
    // Venue details drawn after the click: its map opens itself, asked before it was there.
    render(<PinPickerProbe venueId={7} />);
    await settle();
    expect(screen.getByLabelText("Find")).toBeTruthy();
  });

  it("names courts as the way to add one", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.startsWith("/api/admin/go-live")
        ? json({ state: "draft", suspension: null, request: null, missing: ["Add at least one court, with its rates."], missingPhrases: [{ key: "srv.app.addCourt" }] })
        : json({ bookings: [] })
    );
    const onGo = vi.fn();
    render(<GoLiveBanner venueId={7} refreshKey="bookings:0" onChange={() => {}} onGo={onGo} />);
    await settle();
    await act(async () => screen.getByRole("button", { name: "Add at least one court, with its rates." }).click());
    expect(onGo).toHaveBeenCalledWith("courts");
  });

  it("the pin picker under Venue details opens when asked", async () => {
    render(<PinPickerProbe venueId={9} />);
    expect(screen.getByText("closed")).toBeTruthy();
    await act(async () => openAndReveal("venue-pin-9"));
    expect(screen.getByLabelText("Find")).toBeTruthy();
  });
});

describe("the set-up checklist", () => {
  const setup = { venueId: 7, courts: 1, detailsChecked: false, testBooking: false, onlinePayment: false, photos: false, facilities: false, complete: false };

  it("'I know my way round' folds it to its one line, with Show again bringing it back in full", async () => {
    let dismissed = false;
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        const action = JSON.parse(String(init.body)).action;
        dismissed = action === "dismiss";
      }
      return json({ ...setup, dismissed });
    });
    render(<SetupChecklist venueId={7} refreshKey="bookings:1" onGo={() => {}} />);
    await settle();
    await act(async () => screen.getByRole("button", { name: "Hide this; I know my way round" }).click());
    expect(screen.getByTestId("setup-folded").textContent).toContain("2 steps to go");
    expect(screen.queryByText("Check your opening hours")).toBeNull();
    await act(async () => screen.getByRole("button", { name: "Show again" }).click());
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)![1].body))).toEqual({ venueId: 7, action: "restore" });
    expect(screen.getByText("Check your opening hours")).toBeTruthy();
  });

  it("reads itself again when the page is looked at again", async () => {
    let booked = false;
    fetchMock.mockImplementation(async () => json({ ...setup, detailsChecked: true, testBooking: booked, dismissed: false }));
    render(<SetupChecklist venueId={7} refreshKey="bookings:1" onGo={() => {}} />);
    await settle();
    expect(screen.getByText("1 step to go")).toBeTruthy();
    booked = true;
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    await settle();
    expect(screen.queryByTestId("setup-checklist")).toBeNull();
  });

  it("its hours step says the venue needs its pin to go live, and opens the map", async () => {
    fetchMock.mockImplementation(async () => json({ ...setup, dismissed: false }));
    const onGo = vi.fn();
    render(<SetupChecklist venueId={7} refreshKey="bookings:1" onGo={onGo} />);
    await settle();
    expect(screen.getByText(/put your venue on the map: it cannot go live without its pin/)).toBeTruthy();
    await act(async () => screen.getByRole("button", { name: "Put it on the map" }).click());
    expect(onGo).toHaveBeenCalledWith("venues");
    expect(venueParam()).toBe("7");
  });
});

describe("small dead ends", () => {
  it("the first run's steps name each tab as the tab bar does, as a button to it", async () => {
    fetchMock.mockImplementation(async () => json({ empty: true, seededOn: null, runsTo: null, stale: false, refreshable: false }));
    const onGo = vi.fn();
    render(
      <TabNamesProvider names={{ venues: "Branches & staff", courts: "Courts & rates" }}>
        <FirstRun onSeeded={() => {}} onGo={onGo} />
      </TabNamesProvider>
    );
    await settle();
    expect(screen.getAllByRole("button", { name: "Branches & staff" })).toHaveLength(2);
    await act(async () => screen.getByRole("button", { name: "Courts & rates" }).click());
    expect(onGo).toHaveBeenCalledWith("courts");
  });

  it("a closed day reads as a date, with Re-open named for it", async () => {
    const MANAGER = { id: 3, name: "Mira", email: "mira@x.test", venueId: 7, businessId: null, businessName: null, venueIds: [7], role: "manager" } as Admin;
    const venue = {
      id: 7, name: "Arena", area: "Klang", address: "Jalan 1", phone: "0300000000", cancelCutoffHours: 24, openMin: 480, closeMin: 1380, weekHours: null,
      staffedFromMin: null, staffedToMin: null, partlyUnstaffed: "code", emergencyPhone: "", emergencyInfo: "", phoneWhatsapp: false,
      lat: null, lng: null, publishedAt: null, suspendedAt: null, amenities: [], arrival: null, courts: [],
    } as never;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/admin/venues/7/closures" && !init?.method) return json({ closures: [{ date: "2030-01-08", reason: "Floor repair" }] });
      if (url.startsWith("/api/admin/venues/7/closures?date=2030-01-08") && init?.method === "DELETE") return json({ ok: true });
      return json({}, 404);
    });
    render(<VenuesTab admin={MANAGER} venues={[venue]} onChange={async () => MANAGER} />);
    await settle();
    expect(screen.queryByText(/2030-01-08/)).toBeNull();
    const reopen = screen.getByRole("button", { name: "Re-open Tue, 8 Jan 2030" });
    expect(reopen.textContent).toBe("Re-open");
    await act(async () => reopen.click());
    await settle();
    expect(screen.getByText("Re-opened Tue, 8 Jan 2030.")).toBeTruthy();
  });

  it("the venue details form says Unsaved changes by its Save while edited", async () => {
    const MANAGER = { id: 3, name: "Mira", email: "mira@x.test", venueId: 7, businessId: null, businessName: null, venueIds: [7], role: "manager" } as Admin;
    const venue = {
      id: 7, name: "Arena", area: "Klang", address: "Jalan 1", phone: "0300000000", cancelCutoffHours: 24, openMin: 480, closeMin: 1380, weekHours: null,
      staffedFromMin: null, staffedToMin: null, partlyUnstaffed: "code", emergencyPhone: "", emergencyInfo: "", phoneWhatsapp: false,
      lat: null, lng: null, publishedAt: null, suspendedAt: null, amenities: [], arrival: null, courts: [],
    } as never;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      url === "/api/admin/venues/7" && init?.method === "PATCH" ? json({ ok: true }) : json({}, 404)
    );
    render(<VenuesTab admin={MANAGER} venues={[venue]} onChange={async () => MANAGER} />);
    await settle();
    const details = document.getElementById("venue-details-7")!;
    expect(within(details).queryByText("Unsaved changes")).toBeNull();
    fireEvent.change(within(details).getByDisplayValue("Klang"), { target: { value: "Shah Alam" } });
    expect(within(details).getByText("Unsaved changes")).toBeTruthy();
    expect(hasUnsaved()).toBe(true);
    await act(async () => within(details).getAllByRole("button", { name: "Save" })[0].click());
    await settle();
    // Said beside the button that saved, not only in the banner at the top of the tab.
    expect(within(details).getByTestId("outcome-beside").textContent).toContain("Arena");
  });
});

describe("the guide's steps open on their form", () => {
  it("every anchor a step names is an element id the dashboard draws, for the venue where it says {venue}", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const { SETUP_STEPS } = await import("../../src/lib/guide/steps");
    const { anchorFor } = await import("../../src/lib/guide/shell");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (full.endsWith(".tsx")) files.push(fs.readFileSync(full, "utf8"));
      }
    };
    walk("src/components/admin");
    const source = files.join("\n");
    const anchors = SETUP_STEPS.flatMap((s) => (s.configure?.anchor ? [s.configure.anchor] : []));
    expect(anchors.length).toBeGreaterThan(20);
    for (const anchor of anchors) {
      const [before] = anchor.split("{venue}");
      const drawn = anchor.includes("{venue}") ? source.includes(`id={\`${before}\${venue.id}\`}`) : source.includes(`id="${anchor}"`);
      expect(drawn, anchor).toBe(true);
    }
    expect(anchorFor({ tab: "venues", anchor: "venue-hours-{venue}" }, 12)).toBe("venue-hours-12");
    expect(anchorFor({ tab: "venues" }, 12)).toBeNull();
  });
});

describe("the dashboard with no venues yet", () => {
  it("names the venue's tab as its own tab bar does: Branches & staff to a business's manager", async () => {
    const { default: AdminPage } = await import("../../src/app/admin/page");
    const admin = { id: 3, name: "Mira", email: "mira@x.test", venueId: null, businessId: 9, businessName: "Arena Group", venueIds: [], role: "manager" };
    fetchMock.mockImplementation(async (url: string) =>
      url === "/api/admin/auth/me" ? json({ admin, venues: [], may: null, branches: [], branchRequired: false }) : json({}, 404)
    );
    render(<AdminPage />);
    await settle();
    await settle();
    const notice = screen.getByText(/No venues yet/);
    expect(within(notice).getByRole("button", { name: "Branches & staff" })).toBeTruthy();
    expect(within(notice).queryByRole("button", { name: "Venues & staff" })).toBeNull();
  });
});

describe("choosing a tab on a phone (B273)", () => {
  /** The dashboard for a manager of one venue, its tab bar ending `barBottom` pixels down a 664-pixel screen. */
  async function dashboard(barBottom: number) {
    const { default: AdminPage } = await import("../../src/app/admin/page");
    const admin = { id: 3, name: "Mira", email: "mira@x.test", venueId: 7, businessId: null, businessName: null, venueIds: [7], role: "manager" };
    const venue = { id: 7, name: "Arena", area: "PJ", courts: [court], publishedAt: "2026-01-01", suspendedAt: null };
    fetchMock.mockImplementation(async (url: string) =>
      url === "/api/admin/auth/me" ? json({ admin, venues: [venue], may: null, branches: [], branchRequired: false }) : json({}, 404)
    );
    vi.stubGlobal("innerHeight", 664);
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    const real = Element.prototype.getBoundingClientRect;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return this.getAttribute("data-testid") === "dashboard-areas" ? ({ top: 300, bottom: barBottom } as DOMRect) : real.call(this);
    });
    render(<AdminPage />);
    await settle();
    await settle();
    return scrollTo;
  }
  afterEach(() => vi.restoreAllMocks());

  it("brings what the tab shows up under the bar when the bar fills the screen", async () => {
    const scrollTo = await dashboard(648);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Credit & passes" })));
    await act(async () => void (await new Promise((r) => requestAnimationFrame(() => r(null)))));
    expect(scrollTo).toHaveBeenCalledWith({ top: 640 });
  });

  it("leaves the page where it is when what the tab shows is already on the screen", async () => {
    const scrollTo = await dashboard(300);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Credit & passes" })));
    await act(async () => void (await new Promise((r) => requestAnimationFrame(() => r(null)))));
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
