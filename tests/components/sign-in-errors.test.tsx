// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

import LoginPage from "../../src/app/login/page";
import RegisterPage from "../../src/app/register/page";
import ForgotPasswordPage from "../../src/app/forgot-password/page";
import ResetPasswordPage from "../../src/app/reset-password/page";
import AdminPage from "../../src/app/admin/page";
import { LanguageProvider } from "../../src/components/Language";

/**
 * Sign-in's refusals as a screen reader and a keyboard meet them (SYS-A1, SYS-A10): on the customer's sign-in, a
 * forgotten and a new password, and staff sign-in, the error is an alert said the moment it appears, and each field
 * it concerns is marked invalid and points to it; nothing is marked before an attempt. The Sign in / Register switch
 * says which one is chosen.
 */

let route: (url: string, init?: { method?: string; body?: string }) => unknown;
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) });

beforeEach(() => {
  route = () => undefined;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string; body?: string }) => route(String(url), init) ?? json({})));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const show = async (node: React.ReactNode) => {
  await act(async () => void render(<LanguageProvider locale="en">{node}</LanguageProvider>));
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
};
const submit = async (button: HTMLElement) => {
  await act(async () => void fireEvent.submit(button.closest("form")!));
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
};
/** The field is marked invalid and points to the alert that says why. */
const pointsTo = (field: HTMLElement, alert: HTMLElement) => {
  expect(field.getAttribute("aria-invalid")).toBe("true");
  expect(field.getAttribute("aria-describedby")).toBe(alert.id);
};

describe("the customer's sign-in", () => {
  it("says which of Sign in and Register is chosen", async () => {
    await show(<LoginPage />);
    const group = screen.getByRole("group", { name: "Sign in or register" });
    const [signIn, register] = [...group.querySelectorAll("button")];
    expect(signIn.getAttribute("aria-pressed")).toBe("true");
    expect(register.getAttribute("aria-pressed")).toBe("false");
    // Chosen is told apart by more than colour: bold and underlined.
    expect(signIn.className).toContain("underline");
    fireEvent.click(register);
    expect(register.getAttribute("aria-pressed")).toBe("true");
    expect(signIn.getAttribute("aria-pressed")).toBe("false");
  });

  it("says a refusal as an alert, the email and password marked invalid and pointing to it; nothing marked before", async () => {
    route = (u) => (u === "/api/auth/login" ? json({ error: "Wrong email or password." }, 401) : undefined);
    await show(<LoginPage />);
    const email = screen.getByLabelText("Email");
    const password = screen.getByLabelText("Password");
    expect(email.getAttribute("aria-invalid")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.change(email, { target: { value: "a@b.my" } });
    fireEvent.change(password, { target: { value: "wrong password" } });
    await submit(email);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBeTruthy();
    pointsTo(email, alert);
    pointsTo(password, alert);
  });
});

describe("a forgotten password, and a new one", () => {
  it("forgotten: a refusal is an alert the email points to", async () => {
    route = (u) => (u === "/api/auth/forgot" ? json({ error: "Too many tries." }, 429) : undefined);
    await show(<ForgotPasswordPage />);
    const email = screen.getByLabelText("Email");
    fireEvent.change(email, { target: { value: "a@b.my" } });
    await submit(email);
    pointsTo(email, screen.getByRole("alert"));
  });

  it("new: a refusal is an alert, with the way to a new link, the password pointing to it", async () => {
    window.history.replaceState(null, "", "/reset-password?token=abc");
    route = (u) => (u === "/api/auth/reset" ? json({ error: "This link has expired." }, 400) : undefined);
    await show(<ResetPasswordPage />);
    const password = screen.getByLabelText("New password");
    fireEvent.change(password, { target: { value: "a long enough password" } });
    await submit(password);
    const alert = screen.getByRole("alert");
    pointsTo(password, alert);
    expect(alert.querySelector("a")).toBeTruthy();
  });
});

describe("registering", () => {
  it("says a refusal as an alert, the name, phone and password pointing to it", async () => {
    window.history.replaceState(null, "", "/register?token=abc");
    route = (u) =>
      u === "/api/auth/register/link"
        ? json({ email: "aina@example.my" })
        : u === "/api/auth/register/complete"
          ? json({ ok: false, error: "Please provide a valid phone number." }, 400)
          : undefined;
    await show(<RegisterPage />);
    const fields = ["Name", "Phone", "Password"].map((label) => screen.getByLabelText(label));
    fireEvent.change(fields[0], { target: { value: "Nur Aina" } });
    fireEvent.change(fields[1], { target: { value: "0123" } });
    fireEvent.change(fields[2], { target: { value: "a long enough password" } });
    await submit(fields[0]);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("Please provide a valid phone number.");
    for (const field of fields) pointsTo(field, alert);
  });
});

describe("staff sign-in", () => {
  it("says a refusal as an alert, the email and password pointing to it", async () => {
    route = (u) =>
      u.startsWith("/api/admin/auth/me")
        ? json({ admin: null, venues: [] }, 401)
        : u === "/api/admin/auth/login"
          ? json({ error: "Wrong email or password." }, 401)
          : undefined;
    await show(<AdminPage />);
    const email = screen.getByPlaceholderText("you@venue.com");
    const password = document.querySelector("input[type=password]") as HTMLElement;
    expect(email.getAttribute("aria-invalid")).toBeNull();
    fireEvent.change(email, { target: { value: "desk@venue.my" } });
    fireEvent.change(password, { target: { value: "wrong password" } });
    await submit(email);
    const alert = screen.getByRole("alert");
    expect(alert.id).toBe("staff-sign-in-error");
    pointsTo(email, alert);
    pointsTo(password, alert);
  });

  it("after the password, takes the app's code on the number pad, or a recovery code on the keyboard when asked", async () => {
    const sent: unknown[] = [];
    route = (u, init) => {
      if (u.startsWith("/api/admin/auth/me")) return json({ admin: null, venues: [] }, 401);
      if (u === "/api/admin/auth/login") {
        sent.push(JSON.parse(init?.body ?? "{}"));
        return sent.length === 1 ? json({ twoFactor: true, ticket: "t-1" }) : json({ error: "Wrong code." }, 401);
      }
      return undefined;
    };
    await show(<AdminPage />);
    fireEvent.change(screen.getByPlaceholderText("you@venue.com"), { target: { value: "desk@venue.my" } });
    fireEvent.change(document.querySelector("input[type=password]")!, { target: { value: "a long password" } });
    await submit(screen.getByPlaceholderText("you@venue.com"));
    const app = screen.getByLabelText("Code from your authenticator app");
    expect(app.getAttribute("inputmode")).toBe("numeric");
    expect(app.getAttribute("autocomplete")).toBe("one-time-code");
    fireEvent.click(screen.getByRole("button", { name: "Use a recovery code instead" }));
    const recovery = screen.getByLabelText("Recovery code");
    expect(recovery.getAttribute("inputmode")).toBe("text");
    fireEvent.change(recovery, { target: { value: "a1b2c-3d4e5" } });
    await submit(recovery);
    expect(sent[1]).toEqual({ ticket: "t-1", code: "a1b2c-3d4e5" });
  });
});
