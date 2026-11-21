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
    expect(screen.getByText("Junior Badminton, last session 2026-12-10")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Repeat for next term" }));
    });
    expect(posts).toHaveLength(0);
    expect(screen.getByText(/filled in for the next term of Junior Badminton, from 2026-12-15/)).toBeTruthy();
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
