// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import CounterPromoCode, { countdown, STATUS_EVERY_MS } from "../../src/components/CounterPromoCode";
import CounterPromoEntry, { type AppliedCounterPromo } from "../../src/components/CounterPromoEntry";
import { LanguageProvider } from "../../src/components/Language";

/**
 * The two ends of a counter code (ADR 0110; docs/features/pricing.md#first-time-codes): the customer's card shows six
 * digits to read out, a QR code and a countdown, and can cancel or get a new code; it says when the code has expired,
 * was cancelled or was used. The desk's field takes the six digits, says who and which offer, or what is wrong.
 */

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>';

let calls: { url: string; method: string; body?: Record<string, unknown> }[] = [];
let answers: Record<string, { ok: boolean; status?: number; body: unknown }[]> = {};
function answer(key: string, ok: boolean, body: unknown) {
  (answers[key] ??= []).push({ ok, body });
}

beforeEach(() => {
  calls = [];
  answers = {};
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"], shouldAdvanceTime: false });
  vi.setSystemTime(new Date("2026-12-15T04:00:00Z"));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? "GET";
      calls.push({ url: String(url), method, ...(init?.body ? { body: JSON.parse(init.body) } : {}) });
      const key = `${method} ${String(url).split("?")[0]}`;
      const next = answers[key]?.shift() ?? { ok: true, body: {} };
      return { ok: next.ok, status: next.ok ? 200 : 409, headers: new Headers({ "content-type": "application/json" }), json: async () => next.body, text: async () => JSON.stringify(next.body) };
    })
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function card() {
  render(
    <LanguageProvider locale="en">
      <CounterPromoCode venueId={7} />
    </LanguageProvider>
  );
  fireEvent.change(screen.getByLabelText("Promo code?"), { target: { value: "hello5" } });
}
const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe("the customer's counter code", () => {
  it("shows six digits large, the QR code and how long it is good, counting down, then says it expired", async () => {
    card();
    answer("POST /api/me/counter-promo", true, { code: "042917", promoCode: "HELLO5", seconds: 600, minutes: 10, qr: SVG });
    fireEvent.click(screen.getByRole("button", { name: "Get my counter code" }));
    await flush();
    expect(calls[0]).toMatchObject({ url: "/api/me/counter-promo", method: "POST", body: { venueId: 7, code: "HELLO5" } });
    const digits = screen.getByTestId("cpromo-digits");
    expect(digits.textContent?.replace(/\s/g, "")).toBe("042917");
    expect(digits.className).toContain("text-5xl");
    expect(digits.getAttribute("aria-label")).toBe("0 4 2 9 1 7");
    expect((screen.getByTestId("cpromo-qr") as HTMLImageElement).src).toContain("data:image/svg+xml");
    expect(screen.getByAltText("QR code of your counter code")).toBeTruthy();
    expect(screen.getByTestId("cpromo-left").textContent).toBe("Good for 10:00 more");
    await act(async () => {
      vi.advanceTimersByTime(65_000);
    });
    expect(screen.getByTestId("cpromo-left").textContent).toBe("Good for 8:55 more");
    await act(async () => {
      vi.advanceTimersByTime(9 * 60_000);
    });
    expect(screen.queryByTestId("cpromo-digits")).toBeNull();
    expect(screen.getByTestId("cpromo-expired").textContent).toContain("This code has expired");
    // A new one is a tap away.
    expect(screen.getByRole("button", { name: "Get a new code" })).toBeTruthy();
  });

  it("cancels, and a new code replaces the one shown", async () => {
    card();
    answer("POST /api/me/counter-promo", true, { code: "111222", promoCode: "HELLO5", seconds: 600, qr: SVG });
    answer("POST /api/me/counter-promo", true, { code: "333444", promoCode: "HELLO5", seconds: 600, qr: SVG });
    fireEvent.click(screen.getByRole("button", { name: "Get my counter code" }));
    await flush();
    expect(screen.getByText("A new code stops this one working.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Get a new code" }));
    await flush();
    expect(screen.getByTestId("cpromo-digits").textContent?.replace(/\s/g, "")).toBe("333444");
    fireEvent.click(screen.getByRole("button", { name: "Cancel this code" }));
    await flush();
    expect(calls.at(-1)).toMatchObject({ url: "/api/me/counter-promo?venueId=7", method: "DELETE" });
    expect(screen.queryByTestId("cpromo-digits")).toBeNull();
    expect(screen.getByTestId("cpromo-cancelled").textContent).toContain("Nobody can use it now");
  });

  it("says when it has been used at the counter", async () => {
    card();
    answer("POST /api/me/counter-promo", true, { code: "555666", promoCode: "HELLO5", seconds: 600, qr: SVG });
    answer("GET /api/me/counter-promo", true, { state: "used" });
    fireEvent.click(screen.getByRole("button", { name: "Get my counter code" }));
    await flush();
    await act(async () => {
      vi.advanceTimersByTime(STATUS_EVERY_MS);
    });
    await flush();
    expect(screen.getByTestId("cpromo-used").textContent).toContain("Used for your booking at the counter.");
    expect(screen.queryByTestId("cpromo-digits")).toBeNull();
  });

  it("refused for an unverified number, links to checking it", async () => {
    card();
    answer("POST /api/me/counter-promo", false, { error: "Verify your account phone number first.", code: "PROMO_COUNTER_VERIFY" });
    fireEvent.click(screen.getByRole("button", { name: "Get my counter code" }));
    await flush();
    expect(screen.getByRole("alert").textContent).toBe("Verify your account phone number first.");
    expect(screen.getByRole("link", { name: "Check your phone number" }).getAttribute("href")).toBe("/account/phone?next=%2Fvenue%2F7");
  });

  it("counts down in minutes and seconds", () => {
    expect(countdown(600)).toBe("10:00");
    expect(countdown(65)).toBe("1:05");
    expect(countdown(-3)).toBe("0:00");
  });
});

function desk(applied: AppliedCounterPromo | null = null, locale: "en" | "ms" = "en") {
  const onApplied = vi.fn();
  const onCleared = vi.fn();
  const view = render(
    <LanguageProvider locale={locale}>
      <CounterPromoEntry venueId={7} applied={applied} onApplied={onApplied} onCleared={onCleared} />
    </LanguageProvider>
  );
  return { onApplied, onCleared, view };
}

describe("the desk's counter code field", () => {
  it("checks six digits and hands back who and which offer", async () => {
    const { onApplied } = desk();
    const input = screen.getByTestId("cpromo-desk-input");
    const check = screen.getByRole("button", { name: "Check code" }) as HTMLButtonElement;
    fireEvent.change(input, { target: { value: "12345" } });
    expect(check.disabled).toBe(true);
    fireEvent.change(input, { target: { value: "123 456" } });
    expect(check.disabled).toBe(false);
    answer("POST /api/admin/counter-promo", true, { ok: true, permissionId: 41, customer: "Aisyah K.", promo: { code: "HELLO5", description: "x", kind: "amount", value: 5 }, secondsLeft: 420 });
    fireEvent.click(check);
    await flush();
    expect(calls[0]).toMatchObject({ url: "/api/admin/counter-promo", method: "POST", body: { venueId: 7, code: "123456" } });
    expect(onApplied).toHaveBeenCalledWith(expect.objectContaining({ permissionId: 41, customer: "Aisyah K.", promo: expect.objectContaining({ code: "HELLO5" }) }));
    expect(screen.getByRole("button", { name: "Scan QR code" })).toBeTruthy();
  });

  it("inside the booking form, as on the counter's booking sheet, Enter and Check code check the code and never submit the booking", async () => {
    // The rendered review of 15 December 2026 found a form of its own here, inside BookingBoard's form: the parser drops
    // the inner one, so pressing Check code sent the booking page itself and the code was never asked about.
    const outerSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    const onApplied = vi.fn();
    render(
      <LanguageProvider locale="en">
        <form onSubmit={outerSubmit}>
          <CounterPromoEntry venueId={7} applied={null} onApplied={onApplied} onCleared={vi.fn()} />
        </form>
      </LanguageProvider>
    );
    const input = screen.getByTestId("cpromo-desk-input");
    expect(input.closest("form")?.querySelectorAll("form")).toHaveLength(0);
    fireEvent.change(input, { target: { value: "123456" } });
    answer("POST /api/admin/counter-promo", true, { ok: true, permissionId: 42, customer: "Aisyah K.", promo: { code: "HELLO5", description: "x", kind: "amount", value: 5 }, secondsLeft: 420 });
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    input.dispatchEvent(enter);
    await flush();
    expect(enter.defaultPrevented).toBe(true);
    expect(calls.filter((c) => c.url === "/api/admin/counter-promo")).toHaveLength(1);
    expect(outerSubmit).not.toHaveBeenCalled();
    expect(onApplied).toHaveBeenCalledWith(expect.objectContaining({ permissionId: 42 }));
  });

  it("Check code is a button of its own, not a submit of the form around it", () => {
    desk();
    expect((screen.getByRole("button", { name: "Check code" }) as HTMLButtonElement).type).toBe("button");
  });

  it.each([
    ["PROMO_COUNTER_INVALID", "That code is not right. Check the six digits with the customer."],
    ["PROMO_COUNTER_EXPIRED", "This code has expired or was replaced. Ask the customer to show the code on their phone now."],
    ["PROMO_COUNTER_USED", "This code has already been used for a booking."],
    ["PROMO_COUNTER_OFFER_ENDED", "This offer has ended or has been used up."],
    ["PROMO_COUNTER_LOCKED", "Too many wrong codes. Wait 15 minutes, then try again."],
  ])("says what to do when refused: %s", async (code, said) => {
    const { onApplied } = desk();
    fireEvent.change(screen.getByTestId("cpromo-desk-input"), { target: { value: "654321" } });
    answer("POST /api/admin/counter-promo", false, { error: said, code });
    fireEvent.click(screen.getByRole("button", { name: "Check code" }));
    await flush();
    expect(screen.getByTestId("cpromo-desk-error").textContent).toBe(said);
    expect(onApplied).not.toHaveBeenCalled();
  });

  it("says the refusal in the desk's language by its code", async () => {
    desk(null, "ms");
    fireEvent.change(screen.getByTestId("cpromo-desk-input"), { target: { value: "654321" } });
    answer("POST /api/admin/counter-promo", false, { error: "That code is not right. Check the six digits with the customer.", code: "PROMO_COUNTER_INVALID" });
    fireEvent.click(screen.getByRole("button", { name: "Semak kod" }));
    await flush();
    expect(screen.getByTestId("cpromo-desk-error").textContent).toBe("Kod itu tidak betul. Semak enam digit itu dengan pelanggan.");
  });

  it("shows the customer and offer once applied, counts down, and takes it off when it runs out", async () => {
    const endsAt = Date.now() + 90_000;
    const { onCleared } = desk({ permissionId: 41, customer: "Aisyah K.", promo: { code: "HELLO5", kind: "amount", value: 5 }, endsAt });
    const ok = screen.getByTestId("cpromo-desk-ok");
    expect(ok.textContent).toContain("Aisyah K.: HELLO5, RM5 off, good for 1:30 more");
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(onCleared).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(91_000);
    });
    expect(onCleared).toHaveBeenCalledTimes(2);
  });
});
