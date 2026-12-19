// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/register" }));

import RegisterPage from "../../src/app/register/page";
import { LanguageProvider } from "../../src/components/Language";
import { forgetGuest } from "../../src/lib/guest-memory";
import { translator } from "../../src/lib/i18n";

/**
 * VP1 (c) of the journey walk of 19 December 2026 (B307): the page an emailed sign-up link opens starts with the name and
 * phone number this device last booked with as a guest (lib/guest-memory.ts), as the booking form does, so a guest who
 * books and then makes an account types neither again; a device that keeps none (the venue's counter forgets them) starts
 * blank, and what is filled stays editable.
 */

const en = translator("en");
const token = "a".repeat(43);

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const ok = String(url).startsWith("/api/auth/register/link");
      return { ok, status: ok ? 200 : 404, json: async () => (ok ? { email: "aina@example.my" } : {}) };
    })
  );
  window.history.replaceState({}, "", `/register?token=${token}`);
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/");
  window.localStorage.clear();
});

const open = async () => {
  render(
    <LanguageProvider locale="en">
      <RegisterPage />
    </LanguageProvider>
  );
  await screen.findByText(en("su7.finishIntro", { email: "aina@example.my" }));
};

describe("finishing a sign-up on the phone a guest booked on", () => {
  it("starts with the name and number this device last booked with", async () => {
    window.localStorage.setItem("mysenam.guest", JSON.stringify({ name: "Nur Aina", phone: "0123456789", email: "" }));
    await open();
    expect((screen.getByLabelText(en("auth.name")) as HTMLInputElement).value).toBe("Nur Aina");
    expect((screen.getByLabelText(en("auth.phone")) as HTMLInputElement).value).toBe("0123456789");
  });

  it("starts blank on a device that keeps none, as the counter's does once it has forgotten them", async () => {
    window.localStorage.setItem("mysenam.guest", JSON.stringify({ name: "Nur Aina", phone: "0123456789", email: "" }));
    forgetGuest();
    await open();
    expect((screen.getByLabelText(en("auth.name")) as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText(en("auth.phone")) as HTMLInputElement).value).toBe("");
  });
});
