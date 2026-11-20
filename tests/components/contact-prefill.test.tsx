// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import GiftVoucherForm from "../../src/components/GiftVoucherForm";
import HireEnquiry from "../../src/components/HireEnquiry";
import { SplitPay } from "../../src/components/SplitCost";
import { EInvoiceRequest } from "../../src/components/EInvoiceRequest";
import { LanguageProvider } from "../../src/components/Language";
import { rememberGuest } from "../../src/lib/guest-memory";

/**
 * The customer forms that ask who you are start with what is already known, as the booking form does: the signed-in
 * account's name, phone and email, or else this device's last guest booking (lib/known-contact.ts). Every field stays
 * editable, and nothing is filled for somebody unknown. The e-invoice form also offers the account's own last details.
 */

const ME = { id: 3, name: "Aisyah Rahman", email: "aisyah@example.my", phone: "0123456789" };
let answers: Record<string, unknown>;
let asked: string[];

const json = (body: unknown, ok = true) => ({
  ok,
  status: ok ? 200 : 404,
  headers: new Headers({ "content-type": "application/json" }),
  json: async () => body,
  text: async () => JSON.stringify(body),
});

beforeEach(() => {
  window.localStorage.clear();
  asked = [];
  answers = { "/api/auth/me": { user: null } };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      asked.push(url);
      const key = Object.keys(answers).find((k) => url.startsWith(k));
      return key ? json(answers[key]) : json({ error: "not here" }, false);
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = async (node: React.ReactNode) => {
  const out = render(<LanguageProvider locale="en">{node}</LanguageProvider>);
  await act(async () => {});
  return out;
};
const value = (label: string | RegExp) => (screen.getByLabelText(label) as HTMLInputElement).value;

describe("the gift voucher form", () => {
  const form = () => <GiftVoucherForm venueId={1} venueName="Arena" min={10} max={500} />;

  it("starts blank for somebody unknown", async () => {
    await show(form());
    expect([value("Your name"), value(/Your email/), value(/Your phone/)]).toEqual(["", "", ""]);
  });

  it("starts with the signed-in buyer's own details, still theirs to change", async () => {
    answers["/api/auth/me"] = { user: ME };
    await show(form());
    expect([value("Your name"), value(/Your email/), value(/Your phone/)]).toEqual([ME.name, ME.email, ME.phone]);
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Someone Else" } });
    expect(value("Your name")).toBe("Someone Else");
  });

  it("starts with this device's last booking for a guest", async () => {
    rememberGuest({ name: "Mei Ling", phone: "0198765432", email: "mei@example.my" });
    await show(form());
    expect([value("Your name"), value(/Your email/), value(/Your phone/)]).toEqual(["Mei Ling", "mei@example.my", "0198765432"]);
  });
});

describe("the private hire enquiry", () => {
  it("asks who is asking only once opened, and starts with the account's details", async () => {
    answers["/api/auth/me"] = { user: ME };
    await show(<HireEnquiry venueId={1} venueName="Arena" />);
    expect(asked).toEqual([]);
    await act(async () => fireEvent.click(screen.getByText("Ask about private hire")));
    expect([value("Name"), value("Phone"), value(/Email/)]).toEqual([ME.name, ME.phone, ME.email]);
  });
});

describe("a friend paying their share", () => {
  it("starts with their own account's details", async () => {
    answers["/api/auth/me"] = { user: ME };
    await show(<SplitPay token="abc" />);
    expect([value("Name"), value("Phone"), value(/Email/)]).toEqual([ME.name, ME.phone, ME.email]);
  });

  it("starts blank for somebody unknown", async () => {
    await show(<SplitPay token="abc" />);
    expect([value("Name"), value("Phone"), value(/Email/)]).toEqual(["", "", ""]);
  });
});

describe("asking for an e-invoice", () => {
  const LAST = {
    name: "Syarikat Badminton Sdn Bhd",
    tin: "C2584563200",
    idType: "BRN",
    idNumber: "201901234567",
    sst: "",
    email: "accounts@syarikat.my",
    phone: "+60123456789",
    addressLine: "Lot 66, Jalan Perdana",
    city: "Kuala Lumpur",
    postcode: "50480",
    stateCode: "14",
  };
  const open = async () => {
    await show(<EInvoiceRequest refCode="MS-ABC123" token="tok" />);
    await act(async () => fireEvent.click(screen.getByText("Ask for an e-invoice")));
  };

  it("starts with the account's name, email and phone, and offers its own last details", async () => {
    answers["/api/receipts/einvoice"] = { contact: { name: ME.name, email: ME.email, phone: ME.phone }, last: LAST };
    await open();
    expect(asked).toContain("/api/receipts/einvoice?ref=MS-ABC123&t=tok");
    expect([value(/Name .person/), value(/^Email/), value(/^Phone/), value(/Tax number/)]).toEqual([ME.name, ME.email, ME.phone, ""]);
    await act(async () => fireEvent.click(screen.getByText("Use my last details")));
    expect([value(/Name .person/), value(/Tax number/), value(/ID number/), value(/^Email/), value(/Postcode/)]).toEqual([
      LAST.name,
      LAST.tin,
      LAST.idNumber,
      LAST.email,
      LAST.postcode,
    ]);
    expect((screen.getByLabelText(/ID type/) as HTMLSelectElement).value).toBe("BRN");
    expect((screen.getByLabelText(/State/) as HTMLSelectElement).value).toBe("14");
  });

  it("offers no last details where the account has none", async () => {
    answers["/api/receipts/einvoice"] = { contact: { name: "Ahmad", email: "", phone: "" }, last: null };
    await open();
    expect(value(/Name .person/)).toBe("Ahmad");
    expect(screen.queryByText("Use my last details")).toBeNull();
  });
});
