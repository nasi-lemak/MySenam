// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import ClassesPage from "../../src/app/classes/page";
import { DateWords } from "../../src/components/DateWords";
import { LanguageProvider } from "../../src/components/Language";
import MembershipFreeze from "../../src/components/MembershipFreeze";
import { VenueFacilities } from "../../src/components/VenueFacilities";
import { translator } from "../../src/lib/i18n";
import { longDate } from "../../src/lib/region";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * Date fields say their date in words, the facilities' price keeps its place, and a class card on a phone puts its price and
 * Enrol at its foot (docs/features/booking.md#on-the-venue-page, docs/features/programmes.md#finding-a-class).
 */

afterEach(() => vi.unstubAllGlobals());

describe("a date written beside its field", () => {
  it("names the day, month and year in each language, so 05/12 cannot be read two ways", () => {
    expect(longDate("2026-12-05", "en")).toBe("Sat, 5 Dec 2026");
    expect(longDate("2026-12-05", "en", false)).toBe("5 Dec 2026");
    expect(longDate("2026-12-05", "ms")).toMatch(/5 Dis 2026/);
    expect(longDate("2026-12-05", "zh")).toMatch(/2026年12月5日/);
    expect(longDate("2026-12-05", "ta")).toMatch(/^.+, 5 .+ 2026$/);
    expect(longDate("not a date", "en")).toBe("");
  });

  it("is drawn from an attribute inside the label, so the field's name stays as it was", () => {
    render(
      <LanguageProvider locale="en">
        <label>
          Last day
          <input type="date" value="2026-12-05" readOnly />
          <DateWords value="2026-12-05" />
        </label>
      </LanguageProvider>
    );
    expect(screen.getByLabelText("Last day")).toBeTruthy();
    const words = screen.getByTestId("date-words");
    expect(words.getAttribute("data-words")).toBe("Sat, 5 Dec 2026");
    expect(words.getAttribute("aria-hidden")).toBe("true");
    expect(words.className).toContain("after:content-[attr(data-words)]");
  });

  it("shows nothing for an empty field", () => {
    render(<LanguageProvider locale="en"><DateWords value="" /></LanguageProvider>);
    expect(screen.queryByTestId("date-words")).toBeNull();
  });

  it("goes with a real date field: asking to freeze a membership, its label unchanged", async () => {
    const tomorrow = addDays(todayISO(), 1);
    const body = { memberships: [{ membershipId: 4, code: "MB-AB12", venueName: "Freeze Gym", startsOn: "2026-01-01", expiresOn: "2027-06-30", forName: null, limits: { min: 7, max: 90 }, request: null }] };
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) })));
    await act(async () => void render(<LanguageProvider locale="en"><MembershipFreeze /></LanguageProvider>));
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    fireEvent.click(screen.getByText("Ask to freeze"));
    expect(screen.getByLabelText("First day")).toBeTruthy();
    expect(screen.getAllByTestId("date-words").map((w) => w.getAttribute("data-words"))).toContain(longDate(tomorrow, "en"));
  });
});

describe("a venue's facilities", () => {
  it("keep each price at the right, on one line from sm up and within half the row on a phone, whatever the length of the details", () => {
    const court = (id: number) => ({ id, venueId: 1, name: `Court ${id}`, sport: "tennis", activities: [], offPeakRate: 25, peakRate: 30, capacity: 1, setting: "outdoor", floodlit: true, surface: "hard", aircon: false });
    render(<VenueFacilities t={translator("en")} venue={{ id: 1, name: "Arena", amenities: [], courts: [court(1), court(2)] } as never} />);
    const from = screen.getByTestId("facility-from");
    // One line from `sm` up; on a phone a long price (Malay's is) wraps in at most half the row, never widening the page.
    expect(from.className.split(" ")).toContain("sm:whitespace-nowrap");
    expect(from.className.split(" ")).not.toContain("whitespace-nowrap");
    expect(from.className.split(" ")).toContain("max-w-[50%]");
    expect(from.className).toContain("text-right");
    expect(from.className).toContain("shrink-0");
    expect(from.parentElement!.className).not.toContain("flex-wrap");
  });
});

describe("a class card on a phone", () => {
  it("puts the price, the places left and Enrol at its foot, the button at the right", async () => {
    const day = addDays(todayISO(), 2);
    const CLASS = { id: 7, venueId: 1, courtId: 1, sport: "yoga", name: "Morning flow", instructor: "Aina", date: day, startHour: 8, endHour: 9, capacity: 10, enrolled: 4, price: 25, venueName: "Studio", venueArea: "Bangsar", who: "anyone" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => (String(url).includes("/api/classes") ? { classes: [CLASS] } : {}) }))
    );
    await act(async () => void render(<LanguageProvider locale="en"><ClassesPage /></LanguageProvider>));
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
    const card = screen.getByTestId("class-card");
    const enrol = within(card).getByRole("button", { name: "Enrol" });
    const foot = enrol.parentElement!;
    expect(foot.className).toContain("justify-between");
    expect(foot.textContent).toContain("RM25");
    expect(foot.textContent).toContain("6 of 10 left");
    expect(enrol.className).toContain("min-h-11");
  });
});
