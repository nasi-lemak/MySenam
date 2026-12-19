// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { ParticipantPicker } from "../../src/components/admin/ParticipantPicker";
import { FIRST_PAGE, ListFilter } from "../../src/components/admin/ListFilter";
import { CourtChangesFromDate } from "../../src/components/admin/DatedChanges";
import { CourtPeakLights } from "../../src/components/admin/CourtPeakLights";
import { WaitlistJoin } from "../../src/components/admin/WaitlistJoin";
import { VouchersPanel } from "../../src/components/admin/VouchersPanel";
import { StaffAccounts } from "../../src/components/admin/StaffAccounts";
import { BranchRequestPanel } from "../../src/components/admin/BusinessPanels";
import { BlockedPhonesPanel } from "../../src/components/admin/BlockedPhonesPanel";
import { SignOffsPanel } from "../../src/components/admin/ResourcesEditor";
import { ParticipantsPanel } from "../../src/components/admin/ParticipantsPanel";
import { DataRequestPanel } from "../../src/components/admin/DataRequestPanel";
import { CoachesPanel } from "../../src/components/admin/CoachesPanel";
import { SupervisedAttendance } from "../../src/components/admin/ApprovalsPanel";
import { HoldsSection } from "../../src/components/admin/YouthSafeguardingExtras";
import type { ManagedVenue } from "../../src/components/admin/shared";
import type { Admin } from "../../src/lib/admin-auth";
import type { Court } from "../../src/lib/types";

/**
 * The staff dashboard's everyday forms, where staff type in somebody else's
 * details all day: Enter does the step the box belongs to and nothing else,
 * the browser does not fill in the staff member's own name, number or email,
 * a phone number gets the phone keypad, every box keeps a name you can see
 * once typing starts, a cleared search shows the whole list again, and a time
 * can be put in on a phone.
 */

let calls: { url: string; method: string; headers: Record<string, string>; body: unknown }[];
let getBody: Record<string, unknown> | null;
/** What the next lists asked for say, instead of the empty lists. */
const fetchReturns = (body: Record<string, unknown>) => void (getBody = body);
const json = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => body });

beforeEach(() => {
  calls = [];
  getBody = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url: String(url), method, headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (String(url).startsWith("/api/admin/participants") && method === "POST")
        return json({ participant: { id: 9, displayName: "Mei" } }, 201);
      if (String(url).startsWith("/api/admin/participants")) return json({ participants: [] });
      if (String(url).includes("court-changes")) return json({ courts: [] });
      if (method !== "GET") return json({ ok: true, coaches: [], blocked: [], invitation: { id: 1 } });
      // What each list asks for, empty.
      if (getBody) return json(getBody);
      return json({ blocked: [], vouchers: [], more: false, coaches: [], contacts: {}, choice: "customer", admins: [], invitations: [], invitationsPossible: true, typedPassword: false, requests: [], signOffs: [] });
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const enter = (el: Element) => fireEvent.keyDown(el, { key: "Enter", code: "Enter" });

describe("the participant picker inside another form (an induction, a waiting-list place, a court entry)", () => {
  async function openPicker(onSubmit: () => void) {
    render(
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
        // A browser's implicit submission, which jsdom does not do: Enter in a text box sends its form unless prevented.
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.defaultPrevented && e.target instanceof HTMLInputElement) e.currentTarget.requestSubmit();
        }}
      >
        <ParticipantPicker venueId={3} phone="0123000002" guardianName="Encik Rahman" />
        <button type="submit">Send the induction</button>
      </form>
    );
    await act(async () => void fireEvent.click(screen.getByText("For somebody on this number (a child)?")));
  }

  it("finds by the other guardian's number on Enter, and never sends the outer form", async () => {
    const submitted = vi.fn();
    await openPicker(submitted);
    await act(async () => void fireEvent.click(screen.getByText("An adult not on record asks to become a guardian of a child we know?")));
    const phone = screen.getByLabelText("A recorded guardian's number") as HTMLInputElement;
    expect(phone.type).toBe("tel");
    expect(phone.inputMode).toBe("tel");
    expect(phone.autocomplete).toBe("off");
    await act(async () => void fireEvent.change(phone, { target: { value: "0123000001" } }));
    const before = calls.length;
    let event!: boolean;
    await act(async () => void (event = enter(phone)));
    expect(submitted).not.toHaveBeenCalled();
    // fireEvent returns false when the handler called preventDefault: the browser's implicit submission does not happen.
    expect(event).toBe(false);
    const found = calls.slice(before);
    expect(found).toHaveLength(1);
    expect(found[0].url).toBe("/api/admin/participants?venueId=3");
    expect(found[0].headers["X-Booking-Phone"]).toContain("0123000001");
  });

  it("adds the new child on Enter in their name or birth year, with visible labels, and never sends the outer form", async () => {
    const submitted = vi.fn();
    await openPicker(submitted);
    await act(async () => void fireEvent.click(screen.getByText("Add somebody new on this number")));
    const name = screen.getByLabelText("Their first name") as HTMLInputElement;
    const year = screen.getByLabelText("Birth year (optional)") as HTMLInputElement;
    // Named by words on screen, not a placeholder that goes once typing starts.
    for (const box of [name, year]) {
      expect(box.placeholder).toBe("");
      expect(box.closest("label")?.textContent).toContain(box === name ? "Their first name" : "Birth year");
      expect(box.autocomplete).toBe("off");
    }
    // Enter with no name yet does nothing at all.
    await act(async () => void enter(name));
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    fireEvent.change(name, { target: { value: "Mei" } });
    fireEvent.change(year, { target: { value: "2015" } });
    let event!: boolean;
    await act(async () => void (event = enter(year)));
    expect(submitted).not.toHaveBeenCalled();
    expect(event).toBe(false);
    expect(calls.find((c) => c.method === "POST")).toMatchObject({
      url: "/api/admin/participants",
      body: { venueId: 3, displayName: "Mei", birthYear: 2015, guardianName: "Encik Rahman", guardianPhone: "0123000002" },
    });
  });
});

describe("a counter list's search (invoices, vouchers, receipts, memberships, passes)", () => {
  function Harness({ onChange }: { onChange: (q: typeof FIRST_PAGE) => void }) {
    return <ListFilter query={{ ...FIRST_PAGE, q: "Aminah" }} onChange={onChange} more={false} statuses={[]} />;
  }

  it("shows the whole list again as soon as the box is emptied, without Find", () => {
    const change = vi.fn();
    render(<Harness onChange={change} />);
    const box = screen.getByRole("searchbox") as HTMLInputElement;
    // The words applied are in the box (typed earlier); deleting them, or the browser's own ✕, empties it.
    fireEvent.change(box, { target: { value: "Amin" } });
    expect(change).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "" } });
    expect(change).toHaveBeenLastCalledWith({ q: "", status: "", page: 1 });
  });

  it("has a Clear button while a search is applied, and none without one", () => {
    const change = vi.fn();
    const { rerender } = render(<ListFilter query={FIRST_PAGE} onChange={change} more={false} statuses={[]} />);
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
    rerender(<ListFilter query={{ ...FIRST_PAGE, q: "Aminah", page: 3 }} onChange={change} more={false} statuses={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(change).toHaveBeenLastCalledWith({ q: "", status: "", page: 1 });
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
  });
});

describe("peak hours and lights times, typed on a phone", () => {
  const COURT = {
    id: 11,
    venueId: 3,
    name: "Court 1",
    sport: "badminton",
    offPeakRate: 20,
    peakRate: 30,
    memberOffPeakRate: null,
    memberPeakRate: null,
    activities: [],
    ownPeak: { weekday: { from: 1080, until: 1500 }, weekend: null },
    lights: null,
  } as unknown as Court;

  it("are the device's time picker in the dated rates form (a number pad has no ':'), and an end before its start is the next morning", async () => {
    render(<CourtChangesFromDate venueId={3} courts={[COURT]} />);
    await act(async () => {});
    fireEvent.change(screen.getByLabelText("From", { selector: "input" }), { target: { value: "2027-03-01" } });
    const box = screen.getByTestId("dated-peak-lights");
    await act(async () => void fireEvent.click(within(box).getByRole("checkbox")));
    const from = within(box).getByLabelText("Weekday peak: From") as HTMLInputElement;
    const until = within(box).getByLabelText("Weekday peak: Until") as HTMLInputElement;
    const lightsFrom = within(box).getByLabelText("Lights fee an hour: From") as HTMLInputElement;
    for (const f of [from, until, lightsFrom]) expect(f.type).toBe("time");
    expect(box.textContent).toContain("Peak hours left empty are the venue's");
    // 18:00 until 01:00, as it stands (25:00, the next morning), shown on the clock.
    expect(from.value).toBe("18:00");
    expect(until.value).toBe("01:00");
    fireEvent.change(within(box).getByLabelText("Weekend peak: From"), { target: { value: "17:00" } });
    fireEvent.change(within(box).getByLabelText("Weekend peak: Until"), { target: { value: "00:30" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Preview prices" })));
    expect(calls.at(-1)?.body).toMatchObject({
      preview: true,
      peakLights: { ownPeak: { weekday: { from: 1080, until: 1500 }, weekend: { from: 1020, until: 1470 } }, lights: null },
    });
  });

  it("are the time picker in the courts' own peak hours, and a lights fee takes pence", async () => {
    render(<CourtPeakLights courts={[{ ...COURT, ownPeak: null } as unknown as Court]} onSaved={vi.fn()} />);
    const from = screen.getByLabelText("Court 1: weekday peak from") as HTMLInputElement;
    expect(from.type).toBe("time");
    expect((screen.getByLabelText("Court 1: lights from") as HTMLInputElement).type).toBe("time");
    expect((screen.getByLabelText("Court 1: lights fee an hour") as HTMLInputElement).inputMode).toBe("decimal");
    fireEvent.change(from, { target: { value: "19:00" } });
    fireEvent.change(screen.getByLabelText("Court 1: weekday peak until"), { target: { value: "01:00" } });
    await act(async () => void fireEvent.click(screen.getByText("Save")));
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ ownPeak: { weekday: { from: 1140, until: 1500 }, weekend: null }, lights: null });
  });
});

const venue = { id: 3, name: "Arena", courts: [{ id: 1, sport: "badminton", activities: [] }] } as unknown as ManagedVenue;

/** A box staff type somebody else's details into: named by words on screen, and never filled in by the browser. */
function typedForSomebodyElse(name: string | RegExp, kind: "tel" | "email" | "text" = "text") {
  const box = screen.getByLabelText(name, { selector: "input,textarea" }) as HTMLInputElement;
  const label = box.closest("label");
  expect(label, `${name}: a label around the box`).not.toBeNull();
  expect(box.getAttribute("aria-label"), `${name}: named by the label on screen`).toBeNull();
  expect(box.autocomplete, `${name}: autocomplete`).toBe("off");
  if (kind === "tel") {
    expect(box.type).toBe("tel");
    expect(box.inputMode).toBe("tel");
  }
  if (kind === "email") expect(box.type).toBe("email");
  return box;
}

describe("boxes for somebody else's details, with their names on screen", () => {
  it("adding a caller to a waiting list", async () => {
    render(<WaitlistJoin venueId={3} target={{ courtId: 5, date: "2026-11-03", start: 18 * 60, end: 19 * 60 }} label="Court 1, 6:00 PM" onClose={() => {}} />);
    typedForSomebodyElse("Name");
    typedForSomebodyElse("Phone", "tel");
    typedForSomebodyElse("Email (optional)", "email");
  });

  it("selling a voucher", async () => {
    render(<VouchersPanel venues={[venue]} />);
    await act(async () => {});
    expect((screen.getByLabelText("Amount") as HTMLInputElement).closest("label")).not.toBeNull();
    for (const name of ["Bought by", "For (optional)", "Message (optional)"]) typedForSomebodyElse(name);
    typedForSomebodyElse("Their email (optional)", "email");
    expect((screen.getByLabelText("Paid by") as HTMLSelectElement).closest("label")).not.toBeNull();
  });

  it("adding a colleague, the password kept as a new one with its show button", async () => {
    const manager = { id: 1, name: "Bee", email: "bb@example.test", venueId: null, businessId: 4, businessName: "SS2", venueIds: [3], role: "manager", heldBranches: null } as unknown as Admin;
    fetchReturns({ admins: [], invitations: [], invitationsPossible: false, typedPassword: true });
    render(<StaffAccounts admin={manager} venues={[venue]} onError={() => {}} onNotice={() => {}} />);
    await act(async () => {});
    typedForSomebodyElse("Name");
    typedForSomebodyElse("Email", "email");
    const password = screen.getByLabelText("Password (8+)") as HTMLInputElement;
    expect(password.type).toBe("password");
    expect(password.autocomplete).toBe("new-password");
    expect(screen.getByText("Password (8+)").closest("label")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Show password" })).toBeTruthy();
    expect((screen.getByLabelText("Venue") as HTMLSelectElement).closest("label")).not.toBeNull();
  });

  it("adding a branch: labels above the boxes, the branch's own number a phone field, and the map kept", async () => {
    render(<BranchRequestPanel businessName="Pusat SS2" onChange={() => {}} />);
    await act(async () => {});
    for (const name of ["Branch name", "Area (e.g. Cheras)", "Address", "Phone", "Anything we should know? (optional)"])
      expect((screen.getByLabelText(name, { selector: "input" }) as HTMLInputElement).placeholder, name).toBe("");
    const phone = screen.getByLabelText("Phone", { selector: "input" }) as HTMLInputElement;
    expect(phone.type).toBe("tel");
    expect(phone.inputMode).toBe("tel");
    expect((screen.getByLabelText("Address", { selector: "input" }) as HTMLInputElement).autocomplete).toBe("street-address");
    expect(screen.getByRole("button", { name: "I'm there now: use my location" })).toBeTruthy();
  });

  it("blocking a number, and recording a sign-off", async () => {
    render(<BlockedPhonesPanel venues={[venue]} />);
    await act(async () => {});
    typedForSomebodyElse("Phone number to block", "tel");
    typedForSomebodyElse("Reason");
    cleanup();
    render(<SignOffsPanel venueId={3} courts={[{ id: 1, sport: "badminton", activities: [] } as unknown as Court]} />);
    await act(async () => {});
    typedForSomebodyElse("Name");
    typedForSomebodyElse("Phone", "tel");
    typedForSomebodyElse("Their account email (optional)", "email");
    typedForSomebodyElse("Note");
  });
});

describe("one-box lookups and short forms that Enter sends", () => {
  it("looks up a guardian's number on Enter", async () => {
    render(<ParticipantsPanel venues={[venue]} role="desk" />);
    await act(async () => {});
    const phone = typedForSomebodyElse("Guardian's phone number", "tel");
    fireEvent.change(phone, { target: { value: "0177000001" } });
    const before = calls.length;
    await act(async () => void fireEvent.submit(phone.closest("form")!));
    expect(calls.slice(before).map((c) => c.url)).toEqual(["/api/admin/participants?venueId=3"]);
  });

  it("downloads what the venue holds on a number on Enter", async () => {
    render(<DataRequestPanel venues={[venue]} />);
    const phone = typedForSomebodyElse("Their phone number", "tel");
    fireEvent.change(phone, { target: { value: "0123454567" } });
    await act(async () => void fireEvent.submit(phone.closest("form")!));
    expect(calls.at(-1)?.url).toBe("/api/admin/data-request?venueId=3");
  });

  it("saves a new coach on Enter, with the name, fee and about-them boxes named on screen", async () => {
    render(<CoachesPanel venue={venue} />);
    await act(async () => {});
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Add a coach" })));
    const name = typedForSomebodyElse("Coach's name");
    expect((screen.getByLabelText("Fee an hour") as HTMLInputElement).closest("label")).not.toBeNull();
    expect((screen.getByLabelText(/^About them/) as HTMLTextAreaElement).closest("label")).not.toBeNull();
    // A toggle in the form only toggles; Save coach sends it.
    expect(screen.getByRole("button", { name: "Badminton" }).getAttribute("type")).toBe("button");
    expect(screen.getByRole("button", { name: "Save coach" }).getAttribute("type")).toBe("submit");
    fireEvent.change(name, { target: { value: "Ana Lim" } });
    await act(async () => void fireEvent.submit(name.closest("form")!));
    expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({ name: "Ana Lim" });
  });

  it("arranges supervision on Enter once both boxes are filled, and not before", async () => {
    render(<SupervisedAttendance venueId={3} />);
    const code = screen.getByLabelText("Booking code") as HTMLInputElement;
    fireEvent.change(code, { target: { value: "ABC123" } });
    await act(async () => void fireEvent.submit(code.closest("form")!));
    expect(calls.some((c) => c.method !== "GET")).toBe(false);
    fireEvent.change(screen.getByLabelText("Who supervises, under which procedure"), { target: { value: "Coach Lim, procedure 4" } });
    await act(async () => void fireEvent.submit(code.closest("form")!));
    expect(calls.filter((c) => c.method !== "GET")).toHaveLength(1);
  });
});

describe("a legal hold's review date", () => {
  it("is picked as a date, and said in words beside it", async () => {
    render(<HoldsSection data={{ holds: [], due: { months: 12, cases: [], holds: [] } }} onChanged={() => {}} />);
    const date = screen.getByLabelText("Review on (optional)") as HTMLInputElement;
    expect(date.type).toBe("date");
    fireEvent.change(date, { target: { value: "2027-01-31" } });
    expect(date.closest("label")?.querySelector("[data-testid=date-words]")?.getAttribute("data-words")).toMatch(/31 Jan(uary)? 2027/);
  });
});

describe("every phone number box on the dashboard (read from the source)", () => {
  const ROOT = path.join(__dirname, "..", "..");
  const files = (dir: string): string[] =>
    fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith(".tsx") ? [path.join(dir, e.name).split(path.sep).join("/")] : []
    );
  /** The venue's own numbers, which the person typing may well have in their browser: the phone keypad, but the browser may help. */
  const VENUES_OWN = new Set(["src/components/admin/VenuesTab.tsx", "src/components/admin/BookingAlertsEditor.tsx", "src/components/admin/BusinessPanels.tsx"]);

  /** Each <input> whose value is a phone number, with what it lacks. */
  function phoneBoxes(file: string, text = fs.readFileSync(path.join(ROOT, file), "utf8")): string[] {
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const wrong: string[] = [];
    const visit = (n: ts.Node) => {
      if ((ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && n.tagName.getText(sf) === "input") {
        const attr: Record<string, string> = {};
        for (const a of n.attributes.properties) if (ts.isJsxAttribute(a)) attr[a.name.getText(sf)] = a.initializer?.getText(sf) ?? "";
        if (/phone/i.test(attr.value ?? "")) {
          const lacks = [
            attr.type !== '"tel"' && "type=tel",
            attr.inputMode !== '"tel"' && "inputMode=tel",
            !VENUES_OWN.has(file) && attr.autoComplete !== '"off"' && "autoComplete=off",
          ].filter(Boolean);
          if (lacks.length) wrong.push(`${file}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${attr.value} lacks ${lacks.join(", ")}`);
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
    return wrong;
  }

  it("is a phone field with the phone keypad, and one for somebody else's number is never filled in by the browser", () => {
    const staff = [...files("src/components/admin"), "src/components/CounterDesk.tsx"];
    expect(staff.length).toBeGreaterThan(150);
    expect(staff.flatMap((f) => phoneBoxes(f))).toEqual([]);
    // It would notice one.
    expect(phoneBoxes("Example.tsx", "const x = <input value={form.phone} onChange={() => {}} />;")).toHaveLength(1);
    expect(phoneBoxes("Example.tsx", 'const x = <input type="tel" inputMode="tel" autoComplete="off" value={hostPhone} />;')).toEqual([]);
  });
});
