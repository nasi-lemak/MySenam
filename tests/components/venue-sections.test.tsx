// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";

import { VenuesTab } from "../../src/components/admin/VenuesTab";
import { StaffMayProvider } from "../../src/components/admin/StaffMay";
import type { Admin } from "../../src/lib/admin-auth";
import { staffMay } from "../../src/lib/roles";

/**
 * The venue page's jump list (EO2; docs/features/venue-operations.md#the-staff-dashboard-its-place-keeping-up-its-fields): a long page of a
 * venue's settings in headed parts, each one tap from the list at the top of the tab, the focus taken to the part's
 * heading and the address left as it was, and from each part a way back to the list.
 */

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
const scrolled = vi.fn();

beforeEach(() => {
  window.history.replaceState(null, "", "/admin?tab=venues");
  scrolled.mockReset();
  Element.prototype.scrollIntoView = scrolled;
  vi.stubGlobal("fetch", vi.fn(async () => json({}, 404)));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const venue = (id: number, name: string) =>
  ({
    id, name, area: "Klang", address: "Jalan 1", phone: "0300000000", cancelCutoffHours: 24, openMin: 480, closeMin: 1380, weekHours: null,
    staffedFromMin: null, staffedToMin: null, partlyUnstaffed: "code", emergencyPhone: "", emergencyInfo: "", phoneWhatsapp: false,
    lat: null, lng: null, publishedAt: null, suspendedAt: null, amenities: [], arrival: null, courts: [],
  }) as never;
const MANAGER = { id: 3, name: "Mira", email: "mira@x.test", venueId: 7, businessId: null, businessName: null, venueIds: [7], role: "manager" } as Admin;
const DESK = { ...MANAGER, id: 4, role: "desk" } as Admin;
const BUSINESS = { ...MANAGER, venueId: null, businessId: 9, businessName: "Arena Group", venueIds: [7, 8] } as Admin;
const OWNER = { ...MANAGER, venueId: null, businessId: null, venueIds: null } as unknown as Admin;

const PARTS = ["Details and hours", "Listing and location", "Facilities, photos and extras", "Messages to customers", "Who may book", "Rules and cancellation", "Alerts, tax and notices"];

describe("the venue page's jump list", () => {
  it("takes each part of a venue's page one tap from the top, focusing its heading without changing the address, with a way back", async () => {
    render(<VenuesTab admin={MANAGER} venues={[venue(7, "Arena")]} onChange={async () => MANAGER} />);
    await settle();
    const list = screen.getByTestId("venues-jump-list");
    expect(list.tagName).toBe("NAV");
    const address = window.location.href;
    for (const name of [...PARTS, "Closed days and special hours", "Online payments", "Staff accounts"]) {
      scrolled.mockClear();
      await act(async () => within(list).getByRole("button", { name }).click());
      const at = document.activeElement as HTMLElement;
      expect(scrolled, name).toHaveBeenCalledTimes(1);
      expect(window.location.href).toBe(address);
      // A panel of the tab for every venue is focused as a whole; a part of the venue's page, on its heading.
      if (name === "Online payments" || name === "Staff accounts") {
        expect(at.id).toBe(name === "Online payments" ? "online-payments" : "staff-accounts");
        continue;
      }
      expect(at.tagName, name).toMatch(/^H[24]$/);
      expect(at.textContent, name).toBe(name);
      // Back to the list from the part.
      const back = within(at.parentElement as HTMLElement).getByRole("button", { name: "Back to sections" });
      await act(async () => back.click());
      expect(document.activeElement).toBe(list);
    }
  });

  it("draws every part of a venue under its heading, in the order the list gives", async () => {
    render(<VenuesTab admin={MANAGER} venues={[venue(7, "Arena")]} onChange={async () => MANAGER} />);
    await settle();
    const row = document.getElementById("venue-details-7")!;
    expect([...row.querySelectorAll("h4")].map((h) => h.textContent)).toEqual(PARTS);
    // The guide's places are where they were, inside their parts.
    for (const id of ["venue-hours-7", "venue-counter-7", "venue-messages-7", "venue-import-7", "venue-cancel-policy-7"]) expect(document.getElementById(id), id).toBeTruthy();
  });

  it("gives a business's manager a group for each branch, and the owner the venues by name", async () => {
    render(<VenuesTab admin={BUSINESS} venues={[venue(7, "Arena"), venue(8, "Annexe")]} onChange={async () => BUSINESS} />);
    await settle();
    let list = screen.getByTestId("venues-jump-list");
    expect([...list.querySelectorAll("h3")].map((h) => h.textContent)).toEqual(["Arena", "Annexe"]);
    const annexe = list.querySelectorAll("h3")[1].parentElement as HTMLElement;
    await act(async () => within(annexe).getByRole("button", { name: "Who may book" }).click());
    expect(document.activeElement?.id).toBe("venue-part-access-8");
    cleanup();

    render(<VenuesTab admin={OWNER} venues={[venue(7, "Arena"), venue(8, "Annexe")]} onChange={async () => OWNER} />);
    await settle();
    list = screen.getByTestId("venues-jump-list");
    expect(within(list).queryByRole("button", { name: "Who may book" })).toBeNull();
    await act(async () => within(list).getByRole("button", { name: "Annexe" }).click());
    expect(document.activeElement?.id).toBe("venue-part-top-8");
  });

  it("gives front desk, who reads the settings, the same list and its ways back, outside what a manager changes", async () => {
    render(
      <StaffMayProvider may={staffMay("desk")}>
        <VenuesTab admin={DESK} venues={[venue(7, "Arena")]} onChange={async () => DESK} />
      </StaffMayProvider>
    );
    await settle();
    const list = screen.getByTestId("venues-jump-list");
    for (const name of PARTS) expect(within(list).getByRole("button", { name })).toBeTruthy();
    expect(within(list).queryByRole("button", { name: "Staff accounts" })).toBeNull();
    const backs = screen.getAllByRole("button", { name: "Back to sections" });
    expect(backs.length).toBeGreaterThanOrEqual(PARTS.length);
    // Not inside a manager's settings shown read-only, whose buttons are hidden.
    for (const back of backs) expect(back.closest("fieldset")).toBeNull();
  });
});
