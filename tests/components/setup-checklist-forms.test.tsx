// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";

import { SetupChecklist } from "../../src/components/admin/SetupChecklist";
import { CourtsTab } from "../../src/components/admin/CourtsTab";
import { revealWhenReady } from "../../src/components/admin/reveal";
import { TabNamesProvider, useTabWords } from "../../src/components/admin/TabNames";
import { staffTranslator } from "../../src/lib/staff-i18n";

/**
 * The set-up checklist's steps land on the form they are about, not only on its tab (docs/features/venue-guide.md): the
 * tab opens on the checklist's venue, the form is scrolled to and its first field focused. A venue with no courts yet
 * is shown only the form to add them.
 */

const json = (body: unknown) => ({ ok: true, json: async () => body });
const setup = { venueId: 7, courts: 0, detailsChecked: false, testBooking: false, onlinePayment: false, photos: false, facilities: false, dismissed: false, complete: false };

const scrolled = vi.fn();
beforeEach(() => {
  scrolled.mockReset();
  Element.prototype.scrollIntoView = scrolled;
  window.history.replaceState(null, "", "/admin");
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

/** A tab drawn a moment after it is chosen, as the dashboard draws one, with a form of the given id in it. */
function drawLater(id: string) {
  setTimeout(() => {
    const form = document.createElement("div");
    form.id = id;
    form.innerHTML = `<label>Name <input name="first" /></label><button>Add</button>`;
    document.body.appendChild(form);
  }, 80);
}

describe("a set-up checklist step", () => {
  it("opens the courts tab on its venue, scrolled to the form to add courts, its first field focused", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(setup)));
    const onGo = vi.fn((tab: string) => tab === "courts" && drawLater("add-courts"));
    render(<SetupChecklist venueId={7} refreshKey="bookings:0" onGo={onGo} />);
    await act(async () => {});
    await act(async () => {
      screen.getByRole("button", { name: "Courts & rates" }).click();
    });
    expect(onGo).toHaveBeenCalledWith("courts");
    expect(new URLSearchParams(window.location.search).get("venue")).toBe("7");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 250));
    });
    expect(scrolled).toHaveBeenCalled();
    expect((document.activeElement as HTMLInputElement).name).toBe("first");
  });

  it("lands each Venue details step on its own form", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ ...setup, courts: 2 })));
    const landed: string[] = [];
    const onGo = vi.fn(() => {
      for (const id of ["venue-hours-7", "online-payments", "venue-photos-7"]) if (!document.getElementById(id)) drawLater(id);
    });
    render(<SetupChecklist venueId={7} refreshKey="bookings:0" onGo={onGo} />);
    await act(async () => {});
    scrolled.mockImplementation(function (this: Element) {
      landed.push(this.id);
    });
    for (const button of screen.getAllByRole("button", { name: "Venue details" })) {
      await act(async () => {
        button.click();
        await new Promise((r) => setTimeout(r, 200));
      });
    }
    expect(landed).toEqual(["venue-hours-7", "online-payments", "venue-photos-7"]);
  });
});

describe("revealWhenReady", () => {
  it("B92: names the venue's tab as the tab bar does: a business's manager is sent to Branches & staff, never a Venue details tab they do not have", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(setup)));
    render(
      <TabNamesProvider names={{ courts: "Courts & rates", venues: "Branches & staff" }}>
        <SetupChecklist venueId={7} refreshKey="bookings:0" onGo={() => {}} />
      </TabNamesProvider>
    );
    await act(async () => {});
    expect(screen.queryByText(/Venue details/)).toBeNull();
    expect(screen.getAllByRole("button", { name: "Branches & staff" })).toHaveLength(3);
    // The hours step also says the venue needs its pin to go live (its copy goes on after the tab's name).
    expect(screen.getByText(/how late customers may cancel under Branches & staff, and put your venue on the map/)).toBeTruthy();
    expect(screen.getByText(/connect your payment gateway account under Branches & staff\./)).toBeTruthy();
    expect(screen.getByText(/Under Branches & staff; what each court is like is under Courts & rates\./)).toBeTruthy();
  });

  it("B92: the playbook's and help's links, and the dashboard's other pointers to the tab, use the tab bar's name too", async () => {
    const t = staffTranslator("en", "MySenam");
    let said: string[] = [];
    function Links() {
      const say = useTabWords(t as (key: string, vars?: Record<string, string | number>) => string);
      said = [say("sh.tab.venueDetails"), say("sh.tab.courts"), say("gd.tab")];
      return null;
    }
    render(
      <TabNamesProvider names={{ venues: "Branches & staff" }}>
        <Links />
      </TabNamesProvider>
    );
    // The venue's tab by the tab bar's name; a tab it was given no name for, and any other phrase, as the dictionary says.
    expect(said).toEqual(["Branches & staff", "Courts & rates", t("gd.tab")]);
    const place = "Branches & staff";
    expect(t("cr.plansNotShowing", { place })).toBe("Not showing yet: set up Online payment under Branches & staff first.");
    expect(t("pos.extrasSection", { place })).toBe("Branches & staff → Extras for sale or hire");
    expect(t("bk.blocked", { phone: "012", venue: "SS2", place })).toBe("012 can no longer book SS2 online. Undo under Branches & staff.");
    expect(t("live.unlistedBody", { place })).toContain("Pay it under Branches & staff → Billing");
    for (const locale of ["ms", "zh"] as const)
      for (const key of ["cr.plansNotShowing", "pos.extrasSection", "bk.blocked", "live.unlistedBody"] as const) expect(staffTranslator(locale, "MySenam")(key, { place: "X", phone: "1", venue: "V" })).toContain("X");
  });

  it("focuses the part itself where it has no field, and gives up quietly on one never drawn", async () => {
    const part = document.createElement("section");
    part.id = "plain";
    document.body.appendChild(part);
    revealWhenReady("plain");
    expect(document.activeElement).toBe(part);
    expect(() => revealWhenReady("never", 2, 1)).not.toThrow();
    await new Promise((r) => setTimeout(r, 20));
  });
});

describe("the courts tab of a venue with no courts yet", () => {
  it("shows the form to add them, and none of the panels for courts it does not have", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({}) })));
    render(<CourtsTab venues={[{ id: 7, name: "Arena", courts: [] }] as never} onVenuesChange={() => {}} />);
    await act(async () => {});
    expect(screen.getByText(/Start by adding your courts/)).toBeTruthy();
    expect(document.getElementById("add-courts")).not.toBeNull();
    expect(screen.queryByText("Who has been let in")).toBeNull();
    expect(screen.queryByText("What each court is like")).toBeNull();
  });

  it("shows them all again once it has one", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({}) })));
    const court = { id: 1, venueId: 7, name: "Court 1", sport: "badminton", capacity: 1, offPeakRate: 20, peakRate: 30, memberOffPeakRate: null, memberPeakRate: null, deposit: 0, activities: [] };
    render(<CourtsTab venues={[{ id: 7, name: "Arena", courts: [court] }] as never} onVenuesChange={() => {}} />);
    await act(async () => {});
    expect(screen.queryByText(/Start by adding your courts/)).toBeNull();
    expect(screen.getByText("Who has been let in")).toBeTruthy();
    expect(document.getElementById("add-courts")).not.toBeNull();
  });
});
