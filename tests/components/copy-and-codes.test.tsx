// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/my-booking" }));

import { CopyButton } from "../../src/components/ui/CopyButton";
import { Announcer } from "../../src/components/ui/Announcer";
import { WhatsAppShare } from "../../src/components/WhatsAppShare";
import BookingShareActions from "../../src/components/BookingShareActions";
import Wallet from "../../src/components/Wallet";
import MyBookingClient from "../../src/app/my-booking/MyBookingClient";
import { TwoFactorPanel, recoveryFile } from "../../src/components/admin/TwoFactorPanel";
import type { TwoFactorStatus } from "../../src/lib/two-factor";
import { LanguageProvider } from "../../src/components/Language";
import { bookingShareText } from "../../src/lib/booking-links";
import { translator } from "../../src/lib/i18n";
import { myBookingStartOf } from "../helpers/my-booking-start";

/**
 * Copying what a page already shares, and the fields people type codes into: *Copy* beside every WhatsApp share, a
 * booking's code, a game's link and code; it says *Copied*, and where the browser will not copy, shows the text to copy
 * by hand. Code fields are not corrected by a phone's keyboard, and Enter sends their forms. Staff two-factor: the
 * code field takes a phone's one-time code, Enter sends it, and the recovery codes can be copied or saved as a file.
 */

const en = translator("en");
let writeText: ReturnType<typeof vi.fn>;

function clipboard(write: ((text: string) => Promise<void>) | null) {
  writeText = vi.fn(write ?? (async () => {}));
  Object.defineProperty(navigator, "clipboard", { value: write ? { writeText } : undefined, configurable: true });
}

beforeEach(() => clipboard(async () => {}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
});

const inEnglish = (node: React.ReactNode) => <LanguageProvider locale="en">{node}</LanguageProvider>;
const click = (el: HTMLElement) => act(async () => void fireEvent.click(el));

describe("a Copy button", () => {
  it("copies exactly its text, says Copied on the button and to a screen reader, and reads as itself for new text", async () => {
    const { rerender } = render(
      <>
        <Announcer />
        <CopyButton text="https://example.test/a" label="Copy link" copiedLabel="Copied" failedLabel="Could not copy" />
      </>
    );
    await click(screen.getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledWith("https://example.test/a");
    expect(screen.getByRole("button", { name: /Copied/ })).toBeTruthy();
    await waitFor(() => expect(document.getElementById("site-announcer")!.textContent).toBe("Copied"));
    // A new link made: not yet copied.
    rerender(
      <>
        <Announcer />
        <CopyButton text="https://example.test/b" label="Copy link" copiedLabel="Copied" failedLabel="Could not copy" />
      </>
    );
    expect(screen.getByRole("button", { name: "Copy link" })).toBeTruthy();
  });

  it("refused, or with no clipboard at all, says so and shows the text selected to copy by hand", async () => {
    for (const write of [async () => Promise.reject(new Error("NotAllowedError")), null]) {
      clipboard(write);
      render(<CopyButton text={"Line one\nhttps://example.test/c"} label="Copy message" copiedLabel="Copied" failedLabel="Could not copy: select it below." testId="c" />);
      await click(screen.getByRole("button", { name: "Copy message" }));
      const manual = screen.getByTestId("c-manual");
      expect(manual.textContent).toContain("Could not copy: select it below.");
      const box = within(manual).getByRole("textbox", { name: "Copy message" }) as HTMLTextAreaElement;
      expect(box.value).toBe("Line one\nhttps://example.test/c");
      expect(box.readOnly).toBe(true);
      expect(document.activeElement).toBe(box);
      expect(screen.queryByRole("button", { name: /Copied/ })).toBeNull();
      cleanup();
    }
  });
});

describe("sharing", () => {
  it("offers Copy message beside Share on WhatsApp, copying what WhatsApp would send and nothing more", async () => {
    const text = "Open Cup, 20 Dec at Arena: https://example.test/tournaments/9";
    render(inEnglish(<WhatsAppShare text={text} label={en("share.whatsapp")} testId="share" />));
    const sent = new URL(screen.getByTestId("share").getAttribute("href")!).searchParams.get("text");
    await click(screen.getByRole("button", { name: en("share.copyMessage") }));
    expect(writeText).toHaveBeenCalledWith(sent);
    expect(screen.getByTestId("share-copy").textContent).toContain(en("share.copied"));
  });

  it("copies a booking's message as its WhatsApp share has it, code and address included", async () => {
    const info = { code: "MS-COPY01", date: "2030-05-03", startHour: 18, endHour: 19, courtName: "Court 3", venueName: "SmashPoint", venueAddress: "1 Jalan", timeZone: "Asia/Kuala_Lumpur", totalPrice: 22 };
    render(inEnglish(<BookingShareActions info={info} />));
    const actions = within(screen.getByTestId("booking-share-actions"));
    const sent = new URL(actions.getByRole("link", { name: /Share/ }).getAttribute("href")!).searchParams.get("text")!;
    await click(actions.getByRole("button", { name: new RegExp(en("share.copyMessage")) }));
    expect(writeText).toHaveBeenCalledWith(sent);
    expect(sent).toBe(bookingShareText({ siteName: en.site, ...info }, en));
    expect(sent).toContain("MS-COPY01");
    expect(sent).toContain("1 Jalan");
  });
});

describe("fields people type a code into", () => {
  it("on My Booking, the booking code is not corrected or capitalised word by word by a phone's keyboard", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => ({}), text: async () => "{}" })));
    await act(async () => void render(inEnglish(<MyBookingClient start={myBookingStartOf()} />)));
    const field = screen.getByLabelText(en("mine.code"));
    expect(field.getAttribute("autocomplete")).toBe("off");
    expect(field.getAttribute("autocorrect")).toBe("off");
    expect(field.getAttribute("autocapitalize")).toBe("characters");
    expect(field.getAttribute("spellcheck")).toBe("false");
  });

  describe("the wallet", () => {
    let posts: { url: string; body: Record<string, unknown> }[];
    beforeEach(() => {
      posts = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: RequestInit) => {
          if (init?.method === "POST") {
            posts.push({ url, body: JSON.parse(String(init.body)) });
            return { ok: false, status: 409, json: async () => ({ error: "Not now." }) };
          }
          return { ok: true, status: 200, json: async () => ({ balance: 0, entries: [], balances: [], scope: "account", topUpVenues: [{ id: 3, name: "Hall" }] }) };
        })
      );
    });

    it("tops up when Enter is pressed in the amount, and not for an amount under the least", async () => {
      await act(async () => void render(inEnglish(<Wallet />)));
      await click(screen.getByRole("button", { name: en("wallet.topUp") }));
      const amount = screen.getByRole("spinbutton");
      fireEvent.change(amount, { target: { value: "5" } });
      await act(async () => void fireEvent.submit(amount.closest("form")!));
      expect(posts).toEqual([]);
      fireEvent.change(amount, { target: { value: "60" } });
      await act(async () => void fireEvent.submit(amount.closest("form")!));
      expect(posts).toEqual([{ url: "/api/my/wallet", body: { venueId: 3, amount: 60 } }]);
    });

    it("does not correct a voucher's code as it is typed", async () => {
      await act(async () => void render(inEnglish(<Wallet />)));
      const code = screen.getByLabelText(en("wallet.redeemCode"));
      expect(code.getAttribute("autocomplete")).toBe("off");
      expect(code.getAttribute("spellcheck")).toBe("false");
      expect(code.getAttribute("autocapitalize")).toBe("characters");
    });
  });
});

describe("staff two-factor", () => {
  const CODES = ["a1b2c-3d4e5", "f6a7b-8c9d0", "11111-22222"];
  const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DP";
  let posts: Record<string, unknown>[];
  beforeEach(() => {
    posts = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}"));
        posts.push(body);
        if (body.action === "start") return { ok: true, status: 200, json: async () => ({ secret: SECRET, uri: `otpauth://totp/MySenam:me?secret=${SECRET}`, qr: "data:image/png;base64,AA" }) };
        return { ok: true, status: 200, json: async () => ({ recoveryCodes: CODES, status: { enabled: true, required: false, enabledAt: "2026-12-19 10:00:00", recoveryLeft: 3 } }) };
      })
    );
  });
  const off = { enabled: false, required: false, enabledAt: null, recoveryLeft: 0 };
  const on = { enabled: true, required: false, enabledAt: "2026-12-01 10:00:00", recoveryLeft: 10 };

  it("copies the setup key, takes the phone's one-time code, turns on with Enter, and shows the codes to copy or download", async () => {
    render(<TwoFactorPanel status={off} onChange={() => {}} />);
    await click(screen.getByRole("button", { name: "Set up two-factor authentication" }));
    // The key without the spaces it is shown with.
    expect(screen.getByTestId("tfa-key").textContent).toBe("JBSW Y3DP EHPK 3PXP JBSW Y3DP");
    await click(screen.getByRole("button", { name: "Copy the key" }));
    expect(writeText).toHaveBeenLastCalledWith(SECRET);
    const field = screen.getByLabelText("Code");
    expect(field.getAttribute("autocomplete")).toBe("one-time-code");
    expect(field.getAttribute("inputmode")).toBe("numeric");
    fireEvent.change(field, { target: { value: "123456" } });
    await act(async () => void fireEvent.submit(field.closest("form")!));
    expect(posts.at(-1)).toEqual({ action: "confirm", code: "123456" });
    expect(screen.getByTestId("tfa-recovery").textContent).toContain("a1b2c-3d4e5");

    await click(screen.getByRole("button", { name: "Copy all" }));
    expect(writeText).toHaveBeenLastCalledWith(CODES.join("\n"));

    let saved: Blob | null = null;
    const made = vi.fn((b: Blob) => ((saved = b), "blob:codes"));
    Object.assign(URL, { createObjectURL: made, revokeObjectURL: vi.fn() });
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this);
    });
    await click(screen.getByRole("button", { name: "Download as a text file" }));
    expect(clicked).toHaveLength(1);
    expect(clicked[0].download).toBe("two-factor-recovery-codes.txt");
    expect(clicked[0].href).toBe("blob:codes");
    expect(saved!.type).toBe("text/plain;charset=utf-8");
    const text = await new Promise<string>((done) => {
      const reader = new FileReader();
      reader.onload = () => done(String(reader.result));
      reader.readAsText(saved!);
    });
    expect(text).toBe(recoveryFile("Two-factor recovery codes. Each signs you in once, in place of a code from your app. Keep them somewhere safe.", CODES));
    for (const c of CODES) expect(text.split("\n")).toContain(c);
  });

  it("where the page swaps the gate for the dashboard once it is on, keeps the recovery codes on screen until they are put away", async () => {
    // The page requiring two-factor draws the panel only while it is off, as the dashboard's gate does: told it is on,
    // it would take the panel, and the codes in it, away.
    function Gate() {
      const [status, setStatus] = useState<TwoFactorStatus>(off);
      return status.enabled ? <p>Dashboard</p> : <TwoFactorPanel status={status} onChange={setStatus} />;
    }
    render(<Gate />);
    await click(screen.getByRole("button", { name: "Set up two-factor authentication" }));
    // On a phone the QR code is on the phone itself: the same address opens the authenticator app.
    expect(screen.getByTestId("tfa-open-app").getAttribute("href")).toBe(`otpauth://totp/MySenam:me?secret=${SECRET}`);
    expect(screen.getByText(/Google Authenticator or Microsoft Authenticator/)).toBeTruthy();
    const field = screen.getByLabelText("Code");
    fireEvent.change(field, { target: { value: "123456" } });
    await act(async () => void fireEvent.submit(field.closest("form")!));
    expect(screen.getByTestId("tfa-recovery").textContent).toContain("a1b2c-3d4e5");
    expect(screen.queryByText("Dashboard")).toBeNull();
    await click(screen.getByRole("button", { name: "I have saved them" }));
    expect(screen.getByText("Dashboard")).toBeTruthy();
    expect(screen.queryByTestId("tfa-recovery")).toBeNull();
  });

  it("once on, takes a recovery code on the keyboard, and Enter neither renews the codes nor turns it off", async () => {
    render(<TwoFactorPanel status={on} onChange={() => {}} />);
    const field = screen.getByLabelText("Code");
    expect(field.getAttribute("autocomplete")).toBe("one-time-code");
    // A recovery code has letters and a dash: no number pad.
    expect(field.getAttribute("inputmode")).toBe("text");
    fireEvent.change(field, { target: { value: "654321" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(field.closest("form")).toBeNull();
    expect(posts).toEqual([]);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "New recovery codes" })));
    expect(posts).toEqual([{ action: "renew", code: "654321" }]);
    expect(screen.getByRole("button", { name: "Copy all" })).toBeTruthy();
  });
});
