// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

// The page the header is on, as the router has it.
let pathname = "/";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => pathname }));

import AuthNav, { signInHref } from "../../src/components/AuthNav";
import LoginPage from "../../src/app/login/page";
import ForgotPasswordPage from "../../src/app/forgot-password/page";
import ResetPasswordPage from "../../src/app/reset-password/page";
import PhonePage from "../../src/app/account/phone/page";
import AboutPage from "../../src/app/account/about/page";
import BuyPass from "../../src/components/BuyPass";
import JoinMembership from "../../src/components/JoinMembership";
import { LanguageProvider } from "../../src/components/Language";
import type { MembershipPlan } from "../../src/lib/membership-plans";
import type { PassProduct } from "../../src/lib/pass-products";

/**
 * Signing in, and a forgotten password, end where the customer was going
 * (customer friction): the header's Sign in comes back to the page it was
 * pressed on; a reset carries `next` through the request, its emailed link
 * and the new-password page; the phone and about pages, signed out, come back
 * to themselves with their own `next`; and a venue's "add your phone" comes
 * back to the venue. Every step only ever to a page on this site.
 */

type Route = (url: string, init?: { method?: string; body?: string }) => unknown;
let route: Route = () => undefined;
let fetchMock: ReturnType<typeof vi.fn>;
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });

beforeEach(() => {
  route = () => undefined;
  fetchMock = vi.fn(async (url: string, init?: { method?: string; body?: string }) => route(String(url), init) ?? json({}));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  pathname = "/";
  window.history.replaceState(null, "", "/");
});

const at = (path: string) => {
  window.history.replaceState(null, "", path);
  pathname = new URL(path, "http://x").pathname;
};
const show = async (node: React.ReactNode) => {
  await act(async () => void render(<LanguageProvider locale="en">{node}</LanguageProvider>));
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
};
const hrefOf = (name: string | RegExp) => screen.getByRole("link", { name }).getAttribute("href");

describe("the header's Sign in", () => {
  it("comes back to the page and query it was pressed on", async () => {
    route = (u) => (u.startsWith("/api/auth/me") ? json({ user: null }) : undefined);
    at("/venue/4?date=2030-05-01&court=3");
    await show(<AuthNav />);
    expect(hrefOf("Sign in")).toBe(`/login?next=${encodeURIComponent("/venue/4?date=2030-05-01&court=3")}`);
  });

  it("has nothing to come back to from sign-in, sign-up, the account page or the home page, and never another site", () => {
    expect(signInHref("/login", "?next=%2Fvenue%2F4")).toBe("/login");
    expect(signInHref("/register", "")).toBe("/login");
    expect(signInHref("/account", "")).toBe("/login");
    expect(signInHref("/", "")).toBe("/login");
    expect(signInHref("//evil.example", "")).toBe("/login");
    expect(signInHref("/%5Cevil.example", "")).toBe("/login");
    expect(signInHref("/account/phone", "?next=%2Fvenue%2F4")).toBe(`/login?next=${encodeURIComponent("/account/phone?next=%2Fvenue%2F4")}`);
  });
});

describe("a forgotten password", () => {
  it("from sign-in, carries where they were going to the reset request", async () => {
    route = (u) => (u.includes("/api/auth/providers") ? json({ google: false }) : undefined);
    at("/login?next=%2Fvenue%2F4%3Fdate%3D2030-05-01");
    await show(<LoginPage />);
    expect(hrefOf("Forgot your password?")).toBe(`/forgot-password?next=${encodeURIComponent("/venue/4?date=2030-05-01")}`);
    cleanup();
    at("/login?next=%2F%2Fevil.example");
    await show(<LoginPage />);
    expect(hrefOf("Forgot your password?")).toBe("/forgot-password");
  });

  it("asks for the link with it, and goes back to sign in with it", async () => {
    at("/forgot-password?next=%2Fvenue%2F4");
    await show(<ForgotPasswordPage />);
    expect(hrefOf(/Back to sign in/)).toBe("/login?next=%2Fvenue%2F4");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "a@b.my" } });
    await act(async () => void fireEvent.submit(screen.getByRole("textbox").closest("form")!));
    const sent = fetchMock.mock.calls.find(([u]) => String(u) === "/api/auth/forgot")!;
    expect(JSON.parse(sent[1].body)).toEqual({ email: "a@b.my", next: "/venue/4" });
  });

  it("set again from the emailed link, ends where they were going; only ever on this site", async () => {
    route = (u) => (u === "/api/auth/reset" ? json({ ok: true }) : undefined);
    for (const [next, to] of [
      ["%2Fvenue%2F4%3Fdate%3D2030-05-01", "/venue/4?date=2030-05-01"],
      ["%2F%2Fevil.example", "/account"],
      ["", "/account"],
    ]) {
      at(`/reset-password?kind=user&token=abc${next ? `&next=${next}` : ""}`);
      await show(<ResetPasswordPage />);
      fireEvent.change(screen.getByPlaceholderText(/./), { target: { value: "a new long password" } });
      await act(async () => void fireEvent.submit(screen.getByPlaceholderText(/./).closest("form")!));
      expect(hrefOf("Continue"), next).toBe(to);
      cleanup();
    }
  });
});

describe("the phone and about pages, signed out", () => {
  it("come back to themselves, with where they were taking the customer", async () => {
    route = (u) => (u.startsWith("/api/my/phone") || u.startsWith("/api/my/about") ? json({ error: "Please sign in." }, 401) : undefined);
    at("/account/phone?next=%2Fvenue%2F4");
    await show(<PhonePage />);
    expect(hrefOf("Sign in")).toBe(`/login?next=${encodeURIComponent("/account/phone?next=%2Fvenue%2F4")}`);
    cleanup();
    at("/account/about?next=%2Fgames");
    await show(<AboutPage />);
    expect(hrefOf("Sign in")).toBe(`/login?next=${encodeURIComponent("/account/about?next=%2Fgames")}`);
    cleanup();
    at("/account/phone");
    await show(<PhonePage />);
    expect(hrefOf("Sign in")).toBe(`/login?next=${encodeURIComponent("/account/phone")}`);
  });
});

describe("a venue's pass or membership, with no phone on the account", () => {
  it("adds the phone and comes back to the venue", async () => {
    const pass = { id: 1, venueId: 4, name: "Ten entries", sport: null, coachId: null, coachName: null, kind: "session", entries: 10, entryMinutes: null, maxMinutes: null, scope: "booking", price: 100, validDays: 90, soldOnline: true, dayPass: false } as PassProduct;
    await show(<BuyPass venueId={4} products={[pass]} standing="noPhone" />);
    // Back to the venue's passes (its `#passes` part, day-pass discovery), the anchor encoded with the rest of `next`.
    expect(screen.getByRole("link", { name: /phone/i }).getAttribute("href")).toBe("/account/phone?next=%2Fvenue%2F4%23passes");
    cleanup();
    const plans = [{ id: 7, venueId: 4, name: "Quarterly", months: 3, price: 120 }] as MembershipPlan[];
    await show(<JoinMembership venueId={4} plans={plans} standing={{ kind: "noPhone" }} />);
    expect(screen.getByRole("link", { name: /phone/i }).getAttribute("href")).toBe("/account/phone?next=%2Fvenue%2F4");
  });
});
