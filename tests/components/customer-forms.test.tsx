// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/account" }));

import CoachBooking from "../../src/components/CoachBooking";
import HireEnquiry from "../../src/components/HireEnquiry";
import GiftVoucherForm from "../../src/components/GiftVoucherForm";
import { PartnerInvite } from "../../src/components/PartnerInvite";
import ManagedPeople from "../../src/components/ManagedPeople";
import { AccountName } from "../../src/components/AccountName";
import AccountHub from "../../src/app/account/AccountHub";
import { LanguageProvider } from "../../src/components/Language";
import { forgetSignedInUser } from "../../src/components/signed-in";
import { translator } from "../../src/lib/i18n";
import { accountSummaryOf } from "../helpers/account-summary";

/**
 * The customer's own forms: each field named by a label that stays while it is typed in (a placeholder goes once
 * typing starts), the browser's autofill offered the customer's own name, number and email where they are the
 * customer's, and kept off where the field is somebody else's (a recipient, a partner, a child); and the account's name
 * changed from *Your details*.
 */

type Init = { method?: string; body?: string };
let calls: { url: string; method: string; body: unknown }[];
let route: (url: string, init?: Init) => unknown;
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) });

beforeEach(() => {
  calls = [];
  route = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: Init) => {
      calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body) : null });
      return route(String(url), init) ?? json({ user: null });
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetSignedInUser();
  window.history.replaceState(null, "", "/");
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const auto = (el: HTMLElement) => el.getAttribute("autocomplete");

describe("a lesson's booking form", () => {
  it("labels the name, phone and email it asks for, and offers the customer's own to fill them", async () => {
    route = (u) =>
      u.startsWith("/api/coaching/slots")
        ? json({ starts: [{ minute: 600, maxLength: 120 }], policy: { lengths: [60], minLength: 60, maxLength: 120, lengthStep: 30, defaultLength: 60 } })
        : u.startsWith("/api/quote")
          ? json({ total: 15, court: 15, fees: 0, billedMinutes: 60, allowed: true, others: [] })
          : undefined;
    render(<CoachBooking venueId={3} venueName="Court House" coach={{ id: 7, name: "Kumar", sports: ["tennis"], rate: 80 }} dates={["2026-11-02"]} payOnline={false} timeZone="Asia/Kuala_Lumpur" />);
    await settle();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "10:00 AM" })));
    await settle();
    const name = screen.getByLabelText("Name") as HTMLInputElement;
    const phone = screen.getByLabelText("Phone") as HTMLInputElement;
    const email = screen.getByLabelText(/^Email/) as HTMLInputElement;
    // A label, not a placeholder standing in for one.
    for (const field of [name, phone, email]) expect(field.closest("label")).toBeTruthy();
    expect(name.placeholder).toBe("");
    expect([auto(name), auto(phone), auto(email)]).toEqual(["name", "tel", "email"]);
    expect([phone.type, phone.inputMode, email.type]).toEqual(["tel", "tel", "email"]);
  });
});

describe("a private-hire enquiry", () => {
  it("offers the customer's own name, number and email, and a phone keypad", async () => {
    render(<HireEnquiry venueId={3} venueName="Court House" />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Ask about private hire" })));
    const phone = screen.getByLabelText("Phone") as HTMLInputElement;
    expect([auto(screen.getByLabelText("Name")), auto(phone), auto(screen.getByLabelText("Email, if you would like a reply there"))]).toEqual(["name", "tel", "email"]);
    expect([phone.type, phone.inputMode]).toEqual(["tel", "tel"]);
  });
});

describe("buying a gift voucher", () => {
  it("fills the buyer's own details from the browser, and never the recipient's with them", async () => {
    render(<GiftVoucherForm venueId={3} venueName="Court House" min={10} max={500} />);
    await settle();
    expect(auto(screen.getByLabelText("Your name"))).toBe("name");
    expect(auto(screen.getByLabelText("Your email, to send it to"))).toBe("email");
    const phone = screen.getByLabelText("Your phone number") as HTMLInputElement;
    expect([auto(phone), phone.type, phone.inputMode]).toEqual(["tel", "tel", "tel"]);
    expect(auto(screen.getByLabelText("Who it is for (optional)"))).toBe("off");
    expect(auto(screen.getByLabelText("A message on it (optional)"))).toBe("off");
  });
});

describe("somebody else's details", () => {
  it("a partner's email is not filled in with the customer's own", () => {
    render(<PartnerInvite t={translator("en")} state={{ invited: null, accepted: null }} act={async () => {}} />);
    expect(auto(screen.getByLabelText("Their email address"))).toBe("off");
  });

  it("a child's name is not filled in with the parent's own", async () => {
    route = (u) => (u.startsWith("/api/my/people") ? json({ people: [], own: null, requests: { toAnswer: [], pending: [], paused: [], changes: [] } }) : undefined);
    await act(async () => void render(<LanguageProvider locale="en"><ManagedPeople /></LanguageProvider>));
    await settle();
    expect(auto(screen.getByLabelText("First name, or what the family calls them"))).toBe("off");
  });
});

describe("changing the account's name", () => {
  const t = translator("en");

  it("opens a labelled field with the name in it, saves it to the account, and says what the server kept", async () => {
    route = (u, init) => (u === "/api/my/name" && init?.method === "PATCH" ? json({ name: "Siti Aminah" }) : undefined);
    const changed = vi.fn();
    render(<dl><AccountName t={t} name="Siti" onChanged={changed} /></dl>);
    expect(screen.getByText("Siti")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change your name" }));
    const field = screen.getByLabelText("Name") as HTMLInputElement;
    expect(field.value).toBe("Siti");
    expect(auto(field)).toBe("name");
    expect([field.required, field.minLength, field.maxLength]).toEqual([true, 2, 100]);
    // What changing it does not change, said beside the field.
    expect(screen.getByText("Bookings already made keep the name they were booked with.")).toBeTruthy();
    fireEvent.change(field, { target: { value: "  Siti Aminah " } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(calls.filter((c) => c.method === "PATCH")).toEqual([{ url: "/api/my/name", method: "PATCH", body: { name: "  Siti Aminah " } }]);
    expect(changed).toHaveBeenCalledWith("Siti Aminah");
    expect(screen.queryByLabelText("Name")).toBeNull();
  });

  it("keeps the field and says why where the server refuses, and Cancel leaves the name as it was", async () => {
    route = (u) => (u === "/api/my/name" ? json({ ok: false, error: "Please keep the name to 100 characters.", code: "NAME_TOO_LONG", vars: { max: 100 } }, 400) : undefined);
    const changed = vi.fn();
    render(<dl><AccountName t={t} name="Siti" onChanged={changed} /></dl>);
    fireEvent.click(screen.getByRole("button", { name: "Change your name" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Siti Aminah" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(screen.getByRole("alert").textContent).toBe("Please keep the name to 100 characters.");
    expect(screen.getByLabelText("Name").getAttribute("aria-invalid")).toBe("true");
    expect(changed).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Name")).toBeNull();
    expect(screen.getByText("Siti")).toBeTruthy();
  });

  it("is offered in the account's details, and the page greets the new name once saved", async () => {
    window.history.replaceState(null, "", "/account#settings");
    route = (u, init) => (u === "/api/my/name" && init?.method === "PATCH" ? json({ name: "Bala Krishnan" }) : json({ passes: [], memberships: [], receipts: [], entries: [], venues: [], guests: [], people: [], invites: [], balance: 0, balances: [], vouchers: [] }));
    await act(async () => void render(<LanguageProvider locale="en"><AccountHub initial={accountSummaryOf([])} /></LanguageProvider>));
    await settle();
    const details = within(document.querySelector('section[aria-labelledby="profile-title"]') as HTMLElement);
    expect(details.getByText("Bala")).toBeTruthy();
    fireEvent.click(details.getByRole("button", { name: "Change your name" }));
    fireEvent.change(details.getByLabelText("Name"), { target: { value: "Bala Krishnan" } });
    await act(async () => void fireEvent.click(details.getByRole("button", { name: "Save" })));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Hi, Bala Krishnan 👋");
    expect(details.getByText("Bala Krishnan")).toBeTruthy();
  });
});
