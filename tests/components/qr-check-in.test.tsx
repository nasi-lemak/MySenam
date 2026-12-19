// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { LanguageProvider } from "../../src/components/Language";
import { QrCheckIn } from "../../src/components/admin/QrCheckIn";
import { STAFF_DICTIONARIES } from "../../src/lib/staff-i18n";

/**
 * The scanner's screen (ADR 0097): the camera where the browser has one, a typed booking code where it does not; and
 * what staff see after each customer, checked in (with what is still to pay, taken there and then), in already (when
 * and by whom), refused (why), or a membership warning to decide on.
 */

type Answer = { status: number; body: unknown };
let answers: Answer[];
let sent: { url: string; body: Record<string, unknown> }[];

beforeEach(() => {
  answers = [];
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ url: String(url), body: JSON.parse(String(init?.body ?? "{}")) });
      const a = answers.shift() ?? { status: 500, body: {} };
      return { ok: a.status < 300, status: a.status, json: async () => a.body, text: async () => JSON.stringify(a.body), headers: new Headers({ "content-type": "application/json" }) };
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const scanned = { code: "MS-7K2PQX", name: "Aisyah", courtName: "Court 2", date: "2026-12-05", startMin: 600, endMin: 660, totalPrice: 20, paymentStatus: "unpaid", players: null };

function open(onCheckedIn = vi.fn()) {
  render(
    <LanguageProvider locale="en">
      <QrCheckIn onClose={() => {}} onCheckedIn={onCheckedIn} />
    </LanguageProvider>
  );
  return onCheckedIn;
}

async function type(code: string) {
  fireEvent.change(screen.getByTestId("qr-code-input"), { target: { value: code } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
  });
}

describe("the scanner", () => {
  it("says so when the browser has no camera, and the booking code can be typed instead", async () => {
    Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
    open();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start the camera" }));
    });
    expect(screen.getByTestId("qr-camera-problem").textContent).toMatch(/Type the booking code/);
    expect(screen.getByTestId("qr-code-input")).toBeTruthy();
  });

  it("a typed code is checked in as typed; what is still to pay is taken there, by the way staff say", async () => {
    answers.push({ status: 200, body: { booking: {}, scanned, arrival: { at: "2026-12-05T02:05:00Z", source: "desk", byName: "Desk 1", via: "code", confirmedAt: null, confirmedByName: null } } });
    const onCheckedIn = open();
    await type("ms 7k2pqx");
    expect(sent[0]).toEqual({ url: "/api/admin/check-in", body: { code: "MS-7K2PQX", via: "code" } });
    const ok = screen.getByTestId("qr-ok");
    expect(ok.textContent).toContain("Checked in");
    expect(ok.textContent).toContain("Aisyah · Court 2");
    expect(screen.getByTestId("qr-unpaid").textContent).toContain("RM20 still to pay");
    expect(onCheckedIn).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("qr-recent").textContent).toContain("1 checked in");

    answers.push({ status: 200, body: { booking: {} } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "cash" }));
    });
    // The amount shown is sent, as the day list sends it, so a share or deposit paid since is refused, not taken twice.
    expect(sent[1]).toEqual({ url: "/api/admin/payments", body: { code: "MS-7K2PQX", paid: true, via: "cash", expectedCounterCents: 2000 } });
    expect(screen.queryByTestId("qr-unpaid")).toBeNull();
    expect(screen.getByTestId("qr-ok").textContent).toContain("Marked paid by cash.");
  });

  it("says what is due, not the whole price, where some was paid already, and takes that amount", async () => {
    answers.push({ status: 200, body: { booking: {}, scanned: { ...scanned, sharesPaid: 5 }, arrival: null } });
    open();
    await type("MS-7K2PQX");
    expect(screen.getByTestId("qr-unpaid").textContent).toContain("RM15 still to pay");
    expect(screen.getByTestId("qr-unpaid").textContent).not.toContain("RM20");
    answers.push({ status: 409, body: { error: "The amount due is now RM10.00.", code: "COUNTER_AMOUNT_CHANGED", vars: { amount: "10.00" } } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "QR" }));
    });
    expect(sent[1].body).toEqual({ code: "MS-7K2PQX", paid: true, via: "qr", expectedCounterCents: 1500 });
    // Refused because it changed: said there, and still to pay.
    expect(screen.getByTestId("qr-unpaid")).toBeTruthy();
  });

  it("in already: said with when and by whom, not as an error", async () => {
    answers.push({
      status: 409,
      body: { error: "Already checked in.", code: "CHECKIN_ALREADY", booking: scanned, arrival: { at: "2026-12-05T02:05:00Z", source: "desk", byName: "Desk 1", via: "scan", confirmedAt: null, confirmedByName: null } },
    });
    open();
    await type("MS-7K2PQX");
    const already = screen.getByTestId("qr-already");
    expect(already.textContent).toContain("Already checked in");
    expect(already.textContent).toContain("scanned by Desk 1");
    expect(screen.queryByTestId("qr-refused")).toBeNull();
  });

  it("a refusal says why; the venue's poster and anything else are never sent", async () => {
    answers.push({ status: 409, body: { error: "Check-in opens 60 minutes before your slot.", code: "CHECKIN_TOO_EARLY" } });
    open();
    await type("MS-7K2PQX");
    expect(screen.getByTestId("qr-refused").textContent).toContain("Check-in opens 60 minutes before");
    await type("https://book.example.my/checkin/entry/4");
    expect(screen.getByTestId("qr-refused").textContent).toContain("self check-in poster");
    await type("hello");
    expect(screen.getByTestId("qr-refused").textContent).toContain("not a booking's check-in code");
    expect(sent).toHaveLength(1);
  });

  it("a membership warning waits for staff, and admitting sends the reason with the same check-in", async () => {
    answers.push({ status: 409, body: { error: "warn", code: "MV6_DESK_WARNING", warnings: [{ name: "Adam", date: "2026-12-05", lapse: { kind: "none" } }] } });
    open();
    await type("MS-7K2PQX");
    expect(screen.getByTestId("qr-warn").textContent).toContain("Adam has no membership covering 2026-12-05.");
    answers.push({ status: 200, body: { booking: {}, scanned: { ...scanned, paymentStatus: "paid" }, arrival: null } });
    fireEvent.change(screen.getByRole("textbox", { name: /Why are you admitting them/ }), { target: { value: "Renewing today" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Admit and check in" }));
    });
    expect(sent[1].body).toEqual({ code: "MS-7K2PQX", via: "code", admit: true, note: "Renewing today" });
    expect(screen.getByTestId("qr-ok").textContent).toContain("Paid");
  });

  it("is in every staff language", () => {
    const keys = Object.keys(STAFF_DICTIONARIES.en).filter((k) => k.startsWith("qr."));
    expect(keys.length).toBeGreaterThan(30);
    for (const locale of ["ms", "zh"] as const)
      for (const key of keys) expect(STAFF_DICTIONARIES[locale][key as keyof (typeof STAFF_DICTIONARIES)["en"]], `${locale} ${key}`).toBeTruthy();
  });
});
