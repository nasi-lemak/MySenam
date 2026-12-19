// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import BookingBoard from "../../src/components/BookingBoard";
import CoachBooking from "../../src/components/CoachBooking";
import ClassesPage from "../../src/app/classes/page";
import { LanguageProvider } from "../../src/components/Language";
import { rememberGuest } from "../../src/lib/guest-memory";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * *Booking as …* (components/BookingAs.tsx): signed in with an account that
 * gives a name and a phone, the customer forms show one line instead of the
 * name, phone and email fields, and *Change* opens them, filled in. What is
 * sent is the same either way: the account's details, or what was typed
 * after *Change*. Signed out (a remembered guest too), an account without a
 * phone, or staff at the counter: the fields, as before.
 */

const ME = { id: 3, name: "Aisyah Rahman", phone: "0123456789", email: "aisyah@example.my" };
const COURT = { id: 1, venueId: 1, name: "Court 1", sport: "badminton" as const, offPeakRate: 15, peakRate: 25, capacity: 1 };
const HOURLY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 240, lengths: null, defaultLength: 60, noticeMinutes: 0 };
const DAY = addDays(todayISO(), 2);
const slot = (hour: number, available: boolean) => ({ minute: hour * 60, hour, available, rate: 15, booked: available ? 0 : 1, capacity: 1, blocked: false, className: null });
// 10:00 free to book; 12:00 taken, to queue for.
const row = { court: COURT, grid: 60, unit: 1, policy: HOURLY, slots: [slot(10, true), slot(11, true), slot(12, false)], starts: [{ minute: 600, maxLength: 120 }, { minute: 660, maxLength: 60 }] };

const CLASS = { id: 77, venueId: 1, venueName: "Arena", venueArea: "Cheras", courtId: 3, name: "Morning Spin", instructor: "Ravi", sport: "gym", date: DAY, startHour: 9, endHour: 10, startMin: 540, endMin: 600, capacity: 10, enrolled: 4, price: 20, who: "anyone", seriesCode: null };

let user: unknown;
let atCounter: boolean;
let people: { id: number; displayName: string }[] = [];
let posts: { url: string; body: Record<string, unknown> }[];

beforeEach(() => {
  window.localStorage.clear();
  user = null;
  atCounter = false;
  people = [];
  posts = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const u = String(url);
      const answer = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
      if (init?.method === "POST") {
        posts.push({ url: u, body: JSON.parse(init.body ?? "{}") });
        // Refused, so the form stays open with what it sent.
        return u.includes("/api/waitlist") ? answer(201, { position: 1, leaveToken: "0123abcd" }) : answer(409, { error: "stop here" });
      }
      if (u.includes("/api/availability")) return answer(200, { availability: [row], closure: null, memberRates: false, atCounter });
      if (u.includes("/api/quote")) return answer(200, { total: 15, court: 15, fees: 0, billedMinutes: 60, allowed: true, others: [] });
      if (u.includes("/api/auth/me")) return answer(200, { user });
      if (u.includes("/api/my/")) return answer(200, { people, accounts: [], passes: [], balance: 0 });
      if (u.includes("/api/classes")) return answer(200, { classes: [CLASS] });
      if (u.startsWith("/api/coaching/slots"))
        return answer(200, { starts: [{ minute: 600, maxLength: 120 }], policy: { lengths: [60], minLength: 60, maxLength: 120, step: 30, defaultLength: 60 } });
      return answer(404, {});
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const settle = (ms = 260) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

async function openForm() {
  render(
    <LanguageProvider locale="en">
      <BookingBoard venueId={1} venueName="Arena" sports={["badminton"]} dates={[DAY]} />
    </LanguageProvider>
  );
  await settle(0);
  await act(async () => within(screen.getByRole("table")).getAllByRole("button")[0].click());
  await settle();
  return screen.getByRole("form", { name: "Your booking" });
}
const book = (form: HTMLElement) => act(async () => void fireEvent.submit(form));
const value = (form: HTMLElement, label: string | RegExp) => (within(form).getByLabelText(label) as HTMLInputElement).value;

describe("the booking form, signed in", () => {
  it("says who it books as on one line, and sends the account's details", async () => {
    user = ME;
    const form = await openForm();
    const line = within(form).getByTestId("booking-as");
    expect(line.textContent).toContain("Booking as Aisyah Rahman · 0123456789 · aisyah@example.my");
    expect(within(line).getByText("Aisyah Rahman").tagName).toBe("STRONG");
    expect(within(form).queryByLabelText("Name")).toBeNull();
    expect(within(form).queryByLabelText("Phone")).toBeNull();
    await book(form);
    expect(posts[0].body).toMatchObject({ name: ME.name, phone: ME.phone, email: ME.email });
  });

  it("opens the fields with Change, filled in, the focus on the name, and sends what is typed", async () => {
    user = ME;
    const form = await openForm();
    await act(async () => fireEvent.click(within(form).getByRole("button", { name: "Change details" })));
    expect(within(form).queryByTestId("booking-as")).toBeNull();
    expect([value(form, "Name"), value(form, "Phone"), value(form, "Email (to get your booking link back if lost, and for your calendar)")]).toEqual([ME.name, ME.phone, ME.email]);
    expect(document.activeElement).toBe(within(form).getByLabelText("Name"));
    fireEvent.change(within(form).getByLabelText("Name"), { target: { value: "Aisyah's sister" } });
    fireEvent.change(within(form).getByLabelText("Phone"), { target: { value: "0198765432" } });
    await book(form);
    expect(posts[0].body).toMatchObject({ name: "Aisyah's sister", phone: "0198765432", email: ME.email });
  });

  it("shows the fields, filled in, for an account without a phone", async () => {
    user = { ...ME, phone: "" };
    const form = await openForm();
    expect(within(form).queryByTestId("booking-as")).toBeNull();
    expect([value(form, "Name"), value(form, "Phone")]).toEqual([ME.name, ""]);
  });

  it("shows the fields at the counter, where staff type the customer's own", async () => {
    user = ME;
    atCounter = true;
    const form = await openForm();
    expect(within(form).queryByTestId("booking-as")).toBeNull();
    expect(within(form).getByLabelText("Name")).toBeTruthy();
  });
});

describe("the booking form, signed out", () => {
  it("shows the fields, empty", async () => {
    const form = await openForm();
    expect(within(form).queryByTestId("booking-as")).toBeNull();
    expect([value(form, "Name"), value(form, "Phone")]).toEqual(["", ""]);
    // A phone's number pad and its own autofill for the customer's details.
    const phone = within(form).getByLabelText("Phone") as HTMLInputElement;
    expect([phone.type, phone.inputMode, phone.autocomplete]).toEqual(["tel", "tel", "tel"]);
    expect((within(form).getByLabelText("Name") as HTMLInputElement).autocomplete).toBe("name");
  });

  it("shows the fields for a guest this device remembers, filled in as before", async () => {
    rememberGuest({ name: "Mei Ling", phone: "0198765432", email: "" });
    const form = await openForm();
    expect(within(form).queryByTestId("booking-as")).toBeNull();
    expect([value(form, "Name"), value(form, "Phone")]).toEqual(["Mei Ling", "0198765432"]);
    expect(within(form).getByText("Not Mei Ling? Clear")).toBeTruthy();
  });

  it("at the counter offers nobody's details from the device, keeps none, and forgets what an earlier booking left", async () => {
    rememberGuest({ name: "Mei Ling", phone: "0198765432", email: "mei@example.my" });
    atCounter = true;
    const form = await openForm();
    expect([value(form, "Name"), value(form, "Phone"), value(form, "Email (to get your booking link back if lost, and for your calendar)")]).toEqual(["", "", ""]);
    expect(window.localStorage.getItem("mysenam.guest")).toBeNull();
    // Nor does the browser offer the staff member's own details: a number pad, and no autofill.
    const phone = within(form).getByLabelText("Phone") as HTMLInputElement;
    expect([phone.type, phone.inputMode, phone.autocomplete]).toEqual(["tel", "tel", "off"]);
    fireEvent.change(within(form).getByLabelText("Name"), { target: { value: "Walk In" } });
    fireEvent.change(within(form).getByLabelText("Phone"), { target: { value: "0123334444" } });
    await book(form);
    expect(posts[0].body).toMatchObject({ name: "Walk In", phone: "0123334444" });
    expect(window.localStorage.getItem("mysenam.guest")).toBeNull();
  });
});

describe("the waiting list's dialog", () => {
  it("joins as the account, and gives the focus to Change when the name field it was in folds away", async () => {
    user = ME;
    render(
      <LanguageProvider locale="en">
        <BookingBoard venueId={1} venueName="Arena" sports={["badminton"]} dates={[DAY]} />
      </LanguageProvider>
    );
    await settle(0);
    await act(async () => within(screen.getByRole("table")).getAllByRole("button")[2].click());
    await settle(0);
    const dialog = screen.getByRole("dialog");
    const change = within(dialog).getByRole("button", { name: "Change details" });
    expect(document.activeElement).toBe(change);
    await act(async () => void fireEvent.submit(dialog.querySelector("form")!));
    expect(posts.find((p) => p.url.includes("/api/waitlist"))?.body).toMatchObject({ name: ME.name, phone: ME.phone, email: ME.email });
  });
});

describe("a lesson", () => {
  const lesson = () => (
    <LanguageProvider locale="en">
      <CoachBooking venueId={3} venueName="Court House" coach={{ id: 7, name: "Ben Tan", sports: ["tennis"] }} dates={["2026-11-02"]} payOnline={false} timeZone="Asia/Kuala_Lumpur" />
    </LanguageProvider>
  );
  const choose = async () => {
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "10:00 AM" }));
  };
  const submit = () => act(async () => void fireEvent.submit(screen.getByRole("button", { name: /^Book/ }).closest("form")!));

  it("is booked as the account, or under other details after Change", async () => {
    user = ME;
    render(lesson());
    await choose();
    expect(screen.getByTestId("booking-as").textContent).toContain("Booking as Aisyah Rahman");
    await submit();
    expect(posts[0].body).toMatchObject({ name: ME.name, phone: ME.phone, email: ME.email });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Change details" })));
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "0198765432" } });
    await submit();
    expect(posts[1].body).toMatchObject({ name: ME.name, phone: "0198765432" });
  });

  it("asks a guest for their details", async () => {
    render(lesson());
    await choose();
    expect(screen.queryByTestId("booking-as")).toBeNull();
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("");
  });
});

describe("enrolling in a class", () => {
  const enrol = async () => {
    render(
      <LanguageProvider locale="en">
        <ClassesPage />
      </LanguageProvider>
    );
    await settle(0);
    await act(async () => screen.getByRole("button", { name: /Enrol/ }).click());
    await settle(0);
    return screen.getByRole("dialog", { name: "Morning Spin" });
  };

  it("for a parent: starts with nobody ticked and no price, asks to tick somebody only once tried, and prices every place the enrolment takes", async () => {
    user = ME;
    people = [{ id: 11, displayName: "Aina" }, { id: 12, displayName: "Badrul" }];
    const dialog = await enrol();
    expect((within(dialog).getByLabelText("Me") as HTMLInputElement).checked).toBe(false);
    // Nobody ticked: no price, and "tick at least one" only once enrolling is tried, which sends nothing.
    expect(within(dialog).queryByTestId("who-nobody")).toBeNull();
    expect(within(dialog).getByRole("button", { name: "Enrol" })).toBeTruthy();
    await act(async () => void fireEvent.submit(dialog.querySelector("form")!));
    expect(within(dialog).getByTestId("who-nobody").getAttribute("role")).toBe("alert");
    expect(posts.filter((p) => p.url.includes("/api/classes/enrol"))).toEqual([]);
    fireEvent.click(within(dialog).getByLabelText("Aina (booked by you)"));
    fireEvent.click(within(dialog).getByLabelText("Badrul (booked by you)"));
    expect(within(dialog).getByTestId("class-places-total").textContent).toBe(`2 places × RM${CLASS.price.toFixed(2)} = RM${(CLASS.price * 2).toFixed(2)}`);
    expect(within(dialog).getByRole("button", { name: `Enrol · RM${CLASS.price * 2}` })).toBeTruthy();
    fireEvent.click(within(dialog).getByLabelText("Me"));
    expect(within(dialog).getByTestId("class-places-total").textContent).toContain("3 places");
  });

  it("enrols as the account, the focus on Change", async () => {
    user = ME;
    const dialog = await enrol();
    expect(within(dialog).getByTestId("booking-as").textContent).toContain("Booking as Aisyah Rahman · 0123456789");
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Change details" }));
    await act(async () => void fireEvent.submit(dialog.querySelector("form")!));
    expect(posts.find((p) => p.url.includes("/api/classes/enrol"))?.body).toMatchObject({ name: ME.name, phone: ME.phone, email: ME.email });
  });

  it("asks a guest, the focus on the name", async () => {
    const dialog = await enrol();
    expect(within(dialog).queryByTestId("booking-as")).toBeNull();
    expect(document.activeElement).toBe(within(dialog).getByLabelText("Name"));
  });
});
