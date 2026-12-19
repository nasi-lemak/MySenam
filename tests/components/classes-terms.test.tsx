// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import { ClassesTab } from "../../src/components/admin/ClassesTab";

/**
 * Scheduling a class on several weekdays, and "Repeat for next term" (docs/features/programmes.md#classes): the form
 * says how many sessions it makes and sends the weekdays; repeating a term fills the form in and schedules nothing
 * until the manager does.
 */

const VENUES = [{ id: 3, name: "Studio Hari", courts: [{ id: 9, name: "Studio 1", capacity: 10, sport: "gym", activities: [] }] }] as never;

const TERM = {
  seriesCode: "CL-ABC",
  name: "Junior Badminton",
  lastDate: "2026-12-10",
  next: {
    courtId: 9,
    name: "Junior Badminton",
    instructor: "Coach Lim",
    coachId: null,
    date: "2026-12-15",
    start: 17 * 60,
    end: 18 * 60,
    capacity: 12,
    price: 40,
    who: "anyone",
    termOffPercent: 10,
    weeks: 2,
    weekdays: [2, 4],
  },
};

let posts: Record<string, unknown>[] = [];
beforeEach(() => {
  posts = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/admin/classes" && init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return { ok: true, json: async () => ({ classes: [{}, {}, {}, {}], seriesCode: "CL-NEW" }) };
      }
      if (url.startsWith("/api/admin/classes?")) return { ok: true, json: async () => ({ classes: [], waiting: {}, coachMatches: {}, coachConflicts: [], terms: [TERM] }) };
      if (url.startsWith("/api/admin/coaches")) return { ok: true, json: async () => ({ coaches: [] }) };
      return { ok: false, json: async () => ({}) };
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

async function show() {
  render(<ClassesTab venues={VENUES} />);
  await act(async () => {});
}

describe("a class on several weekdays", () => {
  it("counts the sessions and sends the weekdays ticked, the first date's among them", async () => {
    await show();
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-11-23" } });
    fireEvent.change(screen.getByLabelText("Repeat weekly"), { target: { value: "3" } });
    // Monday the 23rd is the first date: its box is ticked and stays ticked.
    const monday = screen.getByRole("checkbox", { name: "Mon" }) as HTMLInputElement;
    expect(monday.checked).toBe(true);
    expect(monday.disabled).toBe(true);
    expect(screen.getByText("3 sessions")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Wed" }));
    expect(screen.getByText("6 sessions")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Class name"), { target: { value: "Pilates" } });
    fireEvent.change(screen.getByLabelText("Instructor"), { target: { value: "Aisyah" } });
    fireEvent.change(screen.getByLabelText("Where"), { target: { value: "9" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
    });
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ date: "2026-11-23", weeks: 3, weekdays: [1, 3] });
  });

  it("sends no weekdays for a series on its first date's weekday alone", async () => {
    await show();
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-11-23" } });
    fireEvent.change(screen.getByLabelText("Repeat weekly"), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("Class name"), { target: { value: "Pilates" } });
    fireEvent.change(screen.getByLabelText("Instructor"), { target: { value: "Aisyah" } });
    fireEvent.change(screen.getByLabelText("Where"), { target: { value: "9" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
    });
    expect(posts[0]).toMatchObject({ weeks: 4 });
    expect(posts[0].weekdays).toBeUndefined();
  });
});

describe("repeat for next term", () => {
  it("fills the form in with the term after, and schedules nothing until confirmed", async () => {
    await show();
    // The dates in words (B331).
    expect(screen.getByText("Junior Badminton, last session Thu, 10 Dec 2026")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Repeat for next term" }));
    });
    expect(posts).toHaveLength(0);
    // Said on the form it filled in (B324), the date in words (B331).
    expect(screen.getByTestId("outcome-beside").textContent).toMatch(/filled in for the next term of Junior Badminton, from Tue, 15 Dec 2026/);
    expect(screen.getByTestId("outcome-beside").closest("form")).toBe(document.getElementById("schedule-class"));
    expect((screen.getByLabelText("Class name") as HTMLInputElement).value).toBe("Junior Badminton");
    expect((screen.getByLabelText("Instructor") as HTMLInputElement).value).toBe("Coach Lim");
    expect((screen.getByLabelText("Date") as HTMLInputElement).value).toBe("2026-12-15");
    expect((screen.getByLabelText("Seats") as HTMLInputElement).value).toBe("12");
    expect((screen.getByRole("checkbox", { name: "Thu" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("4 sessions")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
    });
    expect(posts[0]).toMatchObject({ courtId: 9, date: "2026-12-15", start: 1020, end: 1080, capacity: 12, price: 40, weeks: 2, weekdays: [2, 4], termOffPercent: 10 });
  });
});

describe("the classes listed and the schedule form", () => {
  const session = {
    id: 41, courtId: 9, venueId: 3, venueName: "Studio Hari", courtName: "Studio 1", sport: "gym", name: "Morning Yoga", instructor: "Coach Lim",
    coachId: null, date: "2026-12-22", startHour: 9, endHour: 10, startMin: 540, endMin: 600, capacity: 10, enrolled: 4, price: 25,
    status: "scheduled", seriesCode: null, who: "anyone", priorityEndsOn: null,
  };
  const listing = (over: Record<string, unknown> = {}) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/admin/classes" && init?.method === "POST")
          return { ok: false, status: 409, json: async () => ({ error: "Coach Lim does not coach gym. Add gym to what they coach under Coaches, or choose another coach." }) };
        if (url.startsWith("/api/admin/classes?")) return { ok: true, json: async () => ({ classes: [session], waiting: { 41: 2 }, coachMatches: {}, coachConflicts: [], terms: [], ...over }) };
        if (url.startsWith("/api/admin/coaches")) return { ok: true, json: async () => ({ coaches: [] }) };
        return { ok: false, json: async () => ({}) };
      })
    );

  it("writes each class's day in words (B331), names its places and waiting on a phone's card (B332), and shares its page (B333)", async () => {
    listing();
    await show();
    const row = screen.getByTestId("class-row-41");
    expect(row.textContent).toContain("Tue, 22 Dec 2026");
    expect(row.textContent).not.toContain("2026-12-22");
    // A card below sm: the row is a block, each column named where the table's heading is hidden.
    expect(screen.getByTestId("classes-table").className).toContain("max-sm:block");
    expect(row.className).toContain("max-sm:flex");
    expect(row.textContent).toMatch(/Enrolled\s*4\/10/);
    expect(row.textContent).toMatch(/Waiting\s*2/);
    const text = new URL(screen.getByTestId("class-share-41-whatsapp").getAttribute("href")!).searchParams.get("text");
    expect(text).toBe(`Morning Yoga at Studio Hari: ${window.location.origin}/classes?class=41`);
  });

  it("says a refusal beside the Schedule button, not above the list (B324)", async () => {
    listing();
    await show();
    fireEvent.change(screen.getByLabelText("Class name"), { target: { value: "Morning Yoga" } });
    fireEvent.change(screen.getByLabelText("Instructor"), { target: { value: "Coach Lim" } });
    await act(async () => void fireEvent.submit(document.getElementById("schedule-class")!));
    const said = screen.getByTestId("outcome-beside");
    expect(said.textContent).toBe("Coach Lim does not coach gym. Add gym to what they coach under Coaches, or choose another coach.");
    expect(said.closest("form")).toBe(document.getElementById("schedule-class"));
    expect(screen.queryByTestId("outcome-banner")?.textContent ?? "").toBe("");
  });

  it("names the courts it does not offer for a class, and what to do (B333)", async () => {
    listing({ classes: [] });
    render(
      <ClassesTab
        venues={[{ id: 3, name: "Studio Hari", courts: [{ id: 9, name: "Studio 1", capacity: 10, sport: "gym", activities: [] }, { id: 10, name: "Court 1", capacity: 1, sport: "badminton", activities: [] }] }] as never}
      />
    );
    await act(async () => {});
    expect(screen.getByTestId("class-courts-left-out").textContent).toBe(
      "Court 1 is not offered: it takes one booking at a time, and a class needs room for several. To run classes there, give it a capacity above 1 under Courts & rates."
    );
  });
});
