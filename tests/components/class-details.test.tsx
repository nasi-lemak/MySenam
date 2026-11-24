// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { ClassEditor } from "../../src/components/admin/ClassEditor";
import { ClassesTab } from "../../src/components/admin/ClassesTab";
import { WaitlistJoin } from "../../src/components/admin/WaitlistJoin";
import { ClassFacts } from "../../src/components/ClassFacts";
import { LanguageProvider } from "../../src/components/Language";
import ClassesPage from "../../src/app/classes/page";
import { translator } from "../../src/lib/i18n";
import { addDays, todayISO } from "../../src/lib/time";
import type { ClassSession } from "../../src/lib/types";

/**
 * What a class says about itself, on screen (docs/features/programmes.md#what-a-class-says-about-itself): the editor's and the
 * scheduling form's fields, "Repeat for next term" with current students first, the class card, and the classes page's level and
 * age choices and its questions about ages.
 */

const DAY = addDays(todayISO(), 3);
const SESSION = {
  id: 77,
  courtId: 3,
  courtName: "Studio 1",
  venueId: 1,
  venueName: "Dialog Hall",
  venueArea: "Cheras",
  name: "Junior Gym",
  instructor: "Ravi",
  sport: "gym",
  date: DAY,
  startHour: 9,
  endHour: 10,
  startMin: 540,
  endMin: 600,
  capacity: 10,
  enrolled: 2,
  price: 20,
  status: "scheduled",
  who: "anyone",
  seriesCode: null,
  level: null,
  ageMin: null,
  ageMax: null,
  description: null,
  equipment: null,
  equipmentNote: null,
  priorityEndsOn: null,
} as unknown as ClassSession;

const answer = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
const settle = (ms = 0) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

afterEach(() => vi.unstubAllGlobals());

describe("the class editor", () => {
  it("sets a level, ages, a description and equipment, sending them only when changed", async () => {
    const sent: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (String(url).startsWith("/api/admin/classes/77") && init?.method === "PATCH") {
          sent.push(JSON.parse(String(init.body)));
          return answer(200, { classes: [{}], offered: 0, told: 0 });
        }
        return answer(200, { coaches: [] });
      })
    );
    render(<ClassEditor session={SESSION} onDone={() => {}} onClose={() => {}} />);
    await settle();
    const fields = screen.getByTestId("class-details-fields");
    // Nothing changed: no details sent.
    fireEvent.change(screen.getByLabelText("Class name"), { target: { value: "Junior Gym Plus" } });
    await act(async () => void fireEvent.submit(fields.closest("form")!));
    expect(sent[0]).toEqual({ name: "Junior Gym Plus" });
    fireEvent.change(within(fields).getByLabelText("Level"), { target: { value: "beginner" } });
    fireEvent.change(within(fields).getByLabelText("Ages from"), { target: { value: "8" } });
    fireEvent.change(within(fields).getByLabelText("to"), { target: { value: "12" } });
    fireEvent.change(within(fields).getByLabelText(/^Description/), { target: { value: "Rolls and balance." } });
    // The note is asked only once there is equipment to say.
    expect(within(fields).queryByLabelText("Equipment note (optional)")).toBeNull();
    fireEvent.change(within(fields).getByLabelText("Equipment"), { target: { value: "bring" } });
    fireEvent.change(within(fields).getByLabelText("Equipment note (optional)"), { target: { value: "Wear socks" } });
    await act(async () => void fireEvent.submit(fields.closest("form")!));
    expect(sent[1].details).toEqual({ level: "beginner", ageMin: 8, ageMax: 12, description: "Rolls and balance.", equipment: "bring", equipmentNote: "Wear socks" });
  });
});

describe("repeating a term", () => {
  it("fills in its details and current students first for 7 days, sent with the series it repeats", async () => {
    const posts: Record<string, unknown>[] = [];
    const term = {
      seriesCode: "CL-OLD",
      name: "Junior Gym",
      lastDate: "2026-12-10",
      next: {
        courtId: 9, name: "Junior Gym", instructor: "Coach Lim", coachId: null, date: "2026-12-15", start: 17 * 60, end: 18 * 60, capacity: 12, price: 40,
        who: "anyone", termOffPercent: null, weeks: 2, weekdays: [2],
        details: { level: "all", ageMin: 6, ageMax: 9, description: "Fun first.", equipment: "provided", equipmentNote: null },
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/admin/classes" && init?.method === "POST") {
          posts.push(JSON.parse(String(init.body)));
          return answer(201, { classes: [{}, {}], seriesCode: "CL-NEW" });
        }
        if (url.startsWith("/api/admin/classes?")) return answer(200, { classes: [], waiting: {}, coachMatches: {}, coachConflicts: [], terms: [term] });
        return answer(200, { coaches: [] });
      })
    );
    render(<ClassesTab venues={[{ id: 3, name: "Studio Hari", courts: [{ id: 9, name: "Studio 1", capacity: 12, sport: "gym", activities: [] }] }] as never} />);
    await settle();
    // Before repeating, no window is offered.
    expect(screen.queryByTestId("priority-days")).toBeNull();
    await act(async () => screen.getByRole("button", { name: "Repeat for next term" }).click());
    const fields = screen.getAllByTestId("class-details-fields").at(-1)!;
    expect((within(fields).getByLabelText("Level") as HTMLSelectElement).value).toBe("all");
    expect((within(fields).getByLabelText("Ages from") as HTMLInputElement).value).toBe("6");
    expect((screen.getByTestId("priority-days") as HTMLInputElement).value).toBe("7");
    fireEvent.change(screen.getByTestId("priority-days"), { target: { value: "5" } });
    await act(async () => void fireEvent.submit(document.getElementById("schedule-class")!));
    expect(posts[0]).toMatchObject({
      repeatOf: "CL-OLD",
      priorityDays: 5,
      details: { level: "all", ageMin: 6, ageMax: 9, description: "Fun first.", equipment: "provided", equipmentNote: null },
    });
  });
});

describe("the class card", () => {
  const t = translator("en");
  it("says its level, ages and equipment, its description clamped, and current students first while that lasts", () => {
    render(
      <ClassFacts
        t={t}
        today="2026-11-24"
        session={{ level: "beginner", ageMin: 8, ageMax: 12, description: "Rolls and balance.", equipment: "some", equipmentNote: "Mats lent", priorityEndsOn: "2026-11-30" }}
      />
    );
    expect(screen.getByTestId("class-level").textContent).toBe("Beginner");
    expect(screen.getByTestId("class-ages").textContent).toBe("Ages 8 to 12");
    expect(screen.getByTestId("class-equipment").textContent).toBe("Some equipment provided");
    expect(screen.getByTestId("class-description").className).toContain("line-clamp-2");
    expect(screen.queryByTestId("class-equipment-note")).toBeNull();
    expect(screen.getByTestId("class-priority").textContent).toMatch(/^Current students first until/);
  });

  it("in full shows the equipment note; the window passed, and a class that says nothing, show nothing of it", () => {
    const { container } = render(<ClassFacts t={t} today="2026-12-01" full session={{ level: "all", ageMin: 50, ageMax: null, equipment: "bring", equipmentNote: "Own mat", priorityEndsOn: "2026-11-30" }} />);
    expect(screen.getByTestId("class-level").textContent).toBe("All levels");
    expect(screen.getByTestId("class-ages").textContent).toBe("Ages 50 and over");
    expect(screen.getByTestId("class-equipment-note").textContent).toBe("Own mat");
    expect(screen.queryByTestId("class-priority")).toBeNull();
    render(<ClassFacts t={t} today="2026-12-01" session={{}} />);
    expect(container.parentElement!.querySelectorAll("[data-testid=class-facts]")).toHaveLength(1);
  });
});

describe("the classes page", () => {
  let asked: string[];
  let enrolBodies: Record<string, unknown>[];
  let enrolAnswer: { status: number; body: unknown };
  const AGED = { ...SESSION, level: "beginner", ageMin: 8, ageMax: 12, description: "Rolls and balance." };

  beforeEach(() => {
    asked = [];
    enrolBodies = [];
    enrolAnswer = { status: 409, body: { error: "You are 7…", code: "CLASS_AGE_YOU_OUTSIDE", vars: { age: 7, date: DAY, ages: "8–12" }, ageOverridable: true } };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const u = String(url);
        if (u.includes("/api/auth/me")) return answer(200, { user: null });
        if (u.includes("/api/classes/enrol") && init?.method === "POST") {
          enrolBodies.push(JSON.parse(String(init.body)));
          return answer(enrolAnswer.status, enrolAnswer.body);
        }
        if (u.startsWith("/api/classes")) {
          asked.push(u);
          return answer(200, { classes: [AGED], sports: [], areas: [], days: {}, levels: [{ level: "beginner", count: 1 }], ageRanged: true });
        }
        return answer(404, {});
      })
    );
  });

  async function page() {
    render(
      <LanguageProvider locale="en">
        <ClassesPage />
      </LanguageProvider>
    );
    await settle();
  }

  it("offers the levels classes say and an age, and asks for them", async () => {
    await page();
    expect(screen.getByTestId("class-level").textContent).toBe("Beginner");
    await act(async () => screen.getByTestId("class-level-beginner").click());
    await settle();
    expect(asked.at(-1)).toContain("level=beginner");
    fireEvent.change(screen.getByTestId("class-age"), { target: { value: "9" } });
    await settle();
    expect(asked.at(-1)).toContain("age=9");
  });

  it("asks an adult for their date of birth or their word, and offers staff a reason when the server says they may", async () => {
    await page();
    await act(async () => screen.getByRole("button", { name: /Enrol/ }).click());
    const dialog = screen.getByRole("dialog", { name: "Junior Gym" });
    expect(within(dialog).getByTestId("class-ages-asked")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Siti Test" } });
    fireEvent.change(within(dialog).getByLabelText("Phone"), { target: { value: "0123456789" } });
    fireEvent.click(within(dialog).getByLabelText(/I am within these ages on/));
    await act(async () => void fireEvent.submit(dialog.querySelector("form")!));
    await settle();
    expect(enrolBodies[0]).toMatchObject({ ageInRange: true, birthDates: {} });
    expect(enrolBodies[0]).not.toHaveProperty("ageOverrideReason");
    // The counter's refusal: a reason may be given, and is sent.
    const reason = within(dialog).getByTestId("age-override").querySelector("input")!;
    fireEvent.change(reason, { target: { value: "Coach agreed" } });
    enrolAnswer = { status: 201, body: { booking: { id: 1, code: "MS-AGE001", totalPrice: 20, paymentStatus: "unpaid" }, bookings: [], session: AGED } };
    await act(async () => void fireEvent.submit(dialog.querySelector("form")!));
    await settle();
    expect(enrolBodies[1]).toMatchObject({ ageOverrideReason: "Coach agreed" });
  });
});

describe("the counter's waiting list for a class with ages", () => {
  it("asks the age the customer declares and sends it", async () => {
    const sent: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/admin/waitlist" && init?.method === "POST") {
          sent.push(JSON.parse(String(init.body)));
          return answer(201, { entry: { id: 1 }, position: 1 });
        }
        return answer(200, { participants: [] });
      })
    );
    render(<WaitlistJoin venueId={1} target={{ classId: 77, ageMin: 8, ageMax: 12 }} label="Junior Gym" onClose={() => {}} />);
    await settle();
    const asked = screen.getByTestId("waitlist-ages");
    expect(asked.textContent).toContain("8–12");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Caller Chong" } });
    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "0123456789" } });
    fireEvent.change(within(asked).getByLabelText(/Their age on the class's day/), { target: { value: "9" } });
    await act(async () => void fireEvent.submit(asked.closest("form")!));
    expect(sent[0]).toMatchObject({ classId: 77, declaredAge: 9, birthDates: {} });
  });

  it("asks nothing of ages for a class without them", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => answer(200, { participants: [] })));
    render(<WaitlistJoin venueId={1} target={{ classId: 78 }} label="Open Gym" onClose={() => {}} />);
    await settle();
    expect(screen.queryByTestId("waitlist-ages")).toBeNull();
  });
});
