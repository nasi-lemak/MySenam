// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { BookingsTab } from "../../src/components/admin/BookingsTab";
import { CancelPolicyEditor } from "../../src/components/admin/CancelPolicyEditor";
import { CourtPeakLights } from "../../src/components/admin/CourtPeakLights";
import { ErrorsPanel } from "../../src/components/admin/ErrorsPanel";
import { SetupChecklist } from "../../src/components/admin/SetupChecklist";
import { SystemHealth } from "../../src/components/admin/SystemHealth";
import { ResourceHeadings } from "../../src/components/admin/ResourceHeadings";
import { TimeZoneEditor } from "../../src/components/admin/TimeZoneEditor";
import { useAnnounce } from "../../src/components/admin/useAnnounce";
import { Announcer, ANNOUNCER_ID } from "../../src/components/ui/Announcer";
import type { Court } from "../../src/lib/types";

/**
 * Staff screens say what an action did (docs/development/design-system.md#announcing; audit SYS-A2): a setting saved,
 * a court changed, a booking cancelled, each said through the site's one live region as well as shown, and a refusal
 * said once, in the words shown. Nothing is shown that was not shown before: what only a screen reader needs is in the
 * announcer alone.
 */

type Answer = { ok: boolean; body: unknown };
let answers: Record<string, Answer>;
let sent: { method: string; url: string; body: unknown }[];

beforeEach(() => {
  answers = {};
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(init.body) : null;
      if (method !== "GET") sent.push({ method, url, body });
      const key = `${method} ${String(url).split("?")[0]}${body?.preview ? " preview" : ""}`;
      const a = answers[key] ?? { ok: true, body: {} };
      return { ok: a.ok, status: a.ok ? 200 : 409, json: async () => a.body };
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const said = () => document.getElementById(ANNOUNCER_ID)!.textContent;
/** On the page for a sighted person: anywhere but the announcer. */
const shown = (text: string) => screen.queryAllByText(text).some((el) => el.id !== ANNOUNCER_ID);
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

function withAnnouncer(ui: React.ReactNode) {
  return render(
    <>
      <Announcer />
      {ui}
    </>
  );
}

describe("useAnnounce", () => {
  function Shown() {
    const [notice, setNotice] = useState<string | null>(null);
    useAnnounce(notice);
    return (
      <>
        <button onClick={() => setNotice("Court 1 saved.")}>one</button>
        <button onClick={() => setNotice("Court 2 saved.")}>two</button>
        <button onClick={() => setNotice(null)}>clear</button>
      </>
    );
  }

  it("says each new outcome, and nothing when there is none", async () => {
    withAnnouncer(<Shown />);
    expect(said()).toBe("");
    fireEvent.click(screen.getByText("one"));
    await waitFor(() => expect(said()).toBe("Court 1 saved."));
    fireEvent.click(screen.getByText("two"));
    await waitFor(() => expect(said()).toBe("Court 2 saved."));
    fireEvent.click(screen.getByText("clear"));
    await settle();
    expect(said()).toBe("Court 2 saved.");
  });
});

describe("a setting saved", () => {
  const policy = { lateKeep: 50, giveBack: false, strikeLimit: null, strikeDays: 90, onlineRefunds: "automatic", refundWithinDays: 7 };

  it("says Saved. as it shows it, and a refusal in the words shown", async () => {
    answers["GET /api/admin/cancel-policy"] = { ok: true, body: { policy } };
    answers["POST /api/admin/cancel-policy"] = { ok: true, body: { policy } };
    withAnnouncer(<CancelPolicyEditor venueId={1} />);
    await settle();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(sent.at(-1)).toMatchObject({ method: "POST", url: "/api/admin/cancel-policy" });
    expect(shown("Saved.")).toBe(true);
    await waitFor(() => expect(said()).toBe("Saved."));

    answers["POST /api/admin/cancel-policy"] = { ok: false, body: { error: "Strikes must be between 1 and 10." } };
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(shown("Strikes must be between 1 and 10.")).toBe(true);
    await waitFor(() => expect(said()).toBe("Strikes must be between 1 and 10."));
  });

  it("says a time zone chosen, though only the choice itself shows it", async () => {
    const settings = { zone: "Asia/Kuala_Lumpur", chosen: false, fromPin: "Asia/Kuala_Lumpur", options: ["Asia/Kuala_Lumpur", "Asia/Kuching"] };
    answers["GET /api/admin/venue-time-zone"] = { ok: true, body: { settings } };
    answers["POST /api/admin/venue-time-zone"] = { ok: true, body: { settings: { ...settings, zone: "Asia/Kuching", chosen: true } } };
    withAnnouncer(<TimeZoneEditor venueId={1} />);
    await settle();
    await act(async () => fireEvent.change(screen.getByLabelText("Time zone"), { target: { value: "Asia/Kuching" } }));
    expect(sent.at(-1)).toEqual({ method: "POST", url: "/api/admin/venue-time-zone", body: { venueId: 1, zone: "Asia/Kuching" } });
    await waitFor(() => expect(said()).toBe("Saved."));
    // Said, not shown: the page looks as it did.
    expect(shown("Saved.")).toBe(false);

    answers["POST /api/admin/venue-time-zone"] = { ok: false, body: {} };
    await act(async () => fireEvent.change(screen.getByLabelText("Time zone"), { target: { value: "" } }));
    expect(shown("Could not save")).toBe(true);
    await waitFor(() => expect(said()).toBe("Could not save"));
  });
});

describe("a court changed", () => {
  const court = (id: number, name: string) => ({ id, venueId: 1, name, sport: "badminton", offPeakRate: 20, peakRate: 40, capacity: 1, heading: null }) as unknown as Court;

  it("says a court's heading saved, and a refusal", async () => {
    answers["PATCH /api/admin/courts/2"] = { ok: true, body: { court: { ...court(2, "Court B"), heading: "Hall 2" } } };
    withAnnouncer(<ResourceHeadings courts={[court(1, "Court A"), court(2, "Court B")]} onSaved={vi.fn()} />);
    const field = screen.getByLabelText("Heading for Court B");
    fireEvent.change(field, { target: { value: "Hall 2" } });
    await act(async () => fireEvent.blur(field));
    expect(sent.at(-1)).toEqual({ method: "PATCH", url: "/api/admin/courts/2", body: { heading: "Hall 2" } });
    expect(shown("Court B saved.")).toBe(true);
    await waitFor(() => expect(said()).toBe("Court B saved."));

    answers["PATCH /api/admin/courts/1"] = { ok: false, body: { error: "A heading is at most 40 characters." } };
    const other = screen.getByLabelText("Heading for Court A");
    fireEvent.change(other, { target: { value: "Hall 1" } });
    await act(async () => fireEvent.blur(other));
    await waitFor(() => expect(said()).toBe("A heading is at most 40 characters."));
  });

  it("says why a court's peak hours and lights fee were refused, as it shows it", async () => {
    answers["PATCH /api/admin/courts/2"] = { ok: false, body: { error: "Peak hours must end after they start." } };
    const saved = vi.fn();
    withAnnouncer(<CourtPeakLights courts={[court(2, "Court A")]} onSaved={saved} />);
    fireEvent.change(screen.getByLabelText("Court A: weekday peak from"), { target: { value: "17:00" } });
    fireEvent.change(screen.getByLabelText("Court A: weekday peak until"), { target: { value: "22:00" } });
    await act(async () => fireEvent.click(screen.getByText("Save")));
    await settle();
    expect(saved).not.toHaveBeenCalled();
    expect(shown("Peak hours must end after they start.")).toBe(true);
    await waitFor(() => expect(said()).toBe("Peak hours must end after they start."));
  });
});

describe("a booking cancelled at the counter", () => {
  const paidIn = {
    seriesCode: null,
    groupCode: null,
    venueId: 1,
    venueName: "Arena MySenam",
    courtDeposit: 0,
    sport: "badminton",
    date: "2026-10-30",
    endHour: 19,
    email: null,
    status: "confirmed",
    checkedOutAt: null,
    noShow: false,
    priorNoShows: 0,
    hire: null,
    classId: null,
    people: [],
    sharesPaid: 0,
    id: 1,
    code: "MS-PAIDIN",
    courtId: 1,
    courtName: "Court 1",
    startHour: 18,
    name: "Priya Devi",
    phone: "0163211606",
    totalPrice: 20,
    paymentStatus: "paid",
    paidVia: "cash",
    checkedInAt: null,
  };
  const preview = {
    code: "MS-PAIDIN",
    name: "Priya Devi",
    date: "2026-10-30",
    startHour: 18,
    endHour: 19,
    seriesCode: null,
    paid: 20,
    paidVia: "cash",
    paidAt: "2026-10-30T02:00:00Z",
    how: "counter",
    deposit: 0,
    late: false,
    cutoffHours: 24,
    keptPercent: null,
    options: [
      { outcome: "back", refund: 20, kept: 0 },
      { outcome: "credit", refund: 20, kept: 0 },
    ],
    managerOnly: false,
    kitOut: false,
    account: true,
  };

  beforeEach(() => {
    answers["GET /api/admin/bookings"] = { ok: true, body: { bookings: [paidIn], payouts: [], revenue: 20, collected: 20, outstanding: 0 } };
    answers["POST /api/admin/bookings/cancel preview"] = { ok: true, body: { preview } };
  });

  async function cancelChoosing(label: string) {
    withAnnouncer(<BookingsTab venues={[{ id: 1, name: "Arena MySenam" }]} />);
    await settle();
    const row = [...screen.getByRole("table").querySelectorAll("tbody tr")].find((r) => r.textContent?.includes("MS-PAIDIN")) as HTMLElement;
    await act(async () => within(row).getByText("Cancel booking").click());
    await act(async () => within(screen.getByTestId("cancel-panel")).getByText(label).click());
    await settle();
  }

  it("says the refund to hand back as it shows it", async () => {
    answers["POST /api/admin/bookings/cancel"] = { ok: true, body: { settled: { outcome: "back", refund: 20, kept: 0, paidOut: { amount: 20, via: "cash" } } } };
    await cancelChoosing("Hand RM20 back from the till (Cash)");
    expect(sent.at(-1)).toEqual({ method: "POST", url: "/api/admin/bookings/cancel", body: { code: "MS-PAIDIN", outcome: "back", expectRefund: 20 } });
    const done = "Booking MS-PAIDIN cancelled. Hand RM20 back from the till.";
    expect(shown(done)).toBe(true);
    await waitFor(() => expect(said()).toBe(done));
  });

  it("says a refused cancellation once, as an alert, and not again through the announcer", async () => {
    answers["POST /api/admin/bookings/cancel"] = { ok: false, body: { error: "This booking has already started." } };
    await cancelChoosing("Hand RM20 back from the till (Cash)");
    const alert = screen.getAllByRole("alert").find((el) => el.textContent?.includes("This booking has already started."));
    expect(alert).toBeTruthy();
    await settle();
    expect(said()).not.toContain("This booking has already started.");
  });
});

describe("a refusal shown as well as said (B146)", () => {
  /**
   * The refusal's words are on the page, where a sighted person looks, and said through the announcer, from the one
   * message: shown in a line that is not itself a live region, so a screen reader hears it once.
   */
  async function shownAndSaid(text: string) {
    const lines = screen.queryAllByText(text).filter((el) => el.id !== ANNOUNCER_ID);
    expect(lines, `${text} on the page`).toHaveLength(1);
    const line = lines[0];
    expect(line.closest("[aria-hidden='true'], .sr-only, [hidden]"), "shown, not hidden").toBeNull();
    expect(line.closest("[role='alert'], [role='status'], [aria-live]"), "not a live region of its own, so not said twice").toBeNull();
    await waitFor(() => expect(said()).toBe(text));
  }

  it("marking an error fixed: refused, its words under the error and said; then fixed, gone and Saved. said", async () => {
    const error = { id: 4, source: "server", name: "TypeError", message: "x is undefined", stack: null, path: "/api/x", method: "GET", count: 2, firstAt: "2026-12-01T01:00:00Z", lastAt: "2026-12-10T01:00:00Z", resolvedAt: null };
    answers["GET /api/admin/errors"] = { ok: true, body: { errors: [error], sentry: false } };
    answers["POST /api/admin/errors"] = { ok: false, body: { error: "Only the platform owner can do that." } };
    const { container } = withAnnouncer(<ErrorsPanel />);
    await settle();
    container.querySelector("details")!.open = true;
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Fixed" })));
    expect(sent.at(-1)).toEqual({ method: "POST", url: "/api/admin/errors", body: { id: 4 } });
    await shownAndSaid("Only the platform owner can do that.");

    // Unreachable: the staff's own words for trying again, shown and said alike.
    answers["POST /api/admin/errors"] = { ok: false, body: {} };
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Fixed" })));
    expect(shown("Only the platform owner can do that.")).toBe(false);
    await shownAndSaid("That did not work. Try again.");

    answers["POST /api/admin/errors"] = { ok: true, body: { errors: [error] } };
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Fixed" })));
    expect(shown("That did not work. Try again.")).toBe(false);
    await waitFor(() => expect(said()).toBe("Saved."));
  });

  it("the setup checklist's details checked and dismiss: refused, its words shown and said", async () => {
    const setup = { venueId: 7, courts: 1, detailsChecked: false, testBooking: false, onlinePayment: false, photos: false, facilities: false, dismissed: false, complete: false };
    answers["GET /api/admin/setup"] = { ok: true, body: setup };
    answers["POST /api/admin/setup"] = { ok: false, body: { error: "Only a manager can do that." } };
    withAnnouncer(<SetupChecklist venueId={7} refreshKey="today" onGo={() => {}} />);
    await settle();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "They are right as they are" })));
    expect(sent.at(-1)).toEqual({ method: "POST", url: "/api/admin/setup", body: { venueId: 7, action: "detailsChecked" } });
    await shownAndSaid("Only a manager can do that.");

    answers["POST /api/admin/setup"] = { ok: false, body: { error: "Venue not found." } };
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Hide this; I know my way round" })));
    expect(sent.at(-1)).toEqual({ method: "POST", url: "/api/admin/setup", body: { venueId: 7, action: "dismiss" } });
    expect(shown("Only a manager can do that.")).toBe(false);
    await shownAndSaid("Venue not found.");
  });

  it("clearing a system alert: refused, its words under the alert and said", async () => {
    const alert = { key: "scheduler", subject: "Reminders failed", subjectPhrase: null, lastDetail: null, detailPhrases: null, count: 3, firstAt: "2026-12-01T01:00:00Z", lastAt: "2026-12-10T01:00:00Z", lastSentAt: null };
    answers["GET /api/admin/system"] = { ok: true, body: { alerts: [alert], scheduler: { enabled: true, alive: true } } };
    answers["POST /api/admin/system"] = { ok: false, body: { error: "Only the platform owner can do that." } };
    withAnnouncer(<SystemHealth />);
    await settle();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Dealt with" })));
    expect(sent.at(-1)).toEqual({ method: "POST", url: "/api/admin/system", body: { key: "scheduler" } });
    await shownAndSaid("Only the platform owner can do that.");

    answers["POST /api/admin/system"] = { ok: true, body: { alerts: [] } };
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Dealt with" })));
    expect(shown("Only the platform owner can do that.")).toBe(false);
    await waitFor(() => expect(said()).toBe("Saved."));
  });
});
