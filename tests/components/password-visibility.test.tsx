// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

import LoginPage from "../../src/app/login/page";
import RegisterPage from "../../src/app/register/page";
import AdminPage from "../../src/app/admin/page";
import { LanguageProvider } from "../../src/components/Language";
import { PasswordInput } from "../../src/components/ui/PasswordInput";

/**
 * Every password field shows what was typed on request, so a person on a phone can check it before sending
 * (src/components/ui/PasswordInput.tsx): the button never submits, the field keeps its own name, and none is
 * drawn as a plain `type="password"` input that would have no button.
 */

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) });
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    String(url).startsWith("/api/admin/auth/me")
      ? json({ admin: null, venues: [] }, 401)
      : String(url) === "/api/auth/register/link"
        ? json({ email: "new@example.my" })
        : json({})
  ));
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

describe("a password field", () => {
  it("shows and hides what was typed, keeping its own name, and never sends the form", async () => {
    const sent = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(
      <form onSubmit={sent}>
        <PasswordInput label="Password" inputClassName="border" text={{ show: "Show password", hide: "Hide password" }} defaultValue="hunter22" />
      </form>
    );
    const field = screen.getByLabelText("Password") as HTMLInputElement;
    expect(field.type).toBe("password");
    // Named by its label alone: the button's name is not read as part of the field's.
    expect(field.getAttribute("aria-labelledby")).toBeTruthy();
    expect(document.getElementById(field.getAttribute("aria-labelledby")!)!.textContent).toBe("Password");
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(field.type).toBe("text");
    expect(screen.getByRole("textbox", { name: "Password" })).toBe(field);
    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(field.type).toBe("password");
    expect(sent).not.toHaveBeenCalled();
  });

  it("is offered on the customer's sign-in and registration, and on staff sign-in", async () => {
    for (const [name, page] of [["sign-in", <LoginPage key="l" />], ["registration", <RegisterPage key="r" />], ["staff sign-in", <AdminPage key="a" />]] as const) {
      // Registration is finished from the emailed link.
      window.history.replaceState(null, "", name === "registration" ? "/register?token=from-the-email" : "/");
      await show(page);
      const field = document.querySelector('input[type="password"]') as HTMLInputElement;
      expect(field, name).not.toBeNull();
      expect(field.autocomplete).toMatch(/^(current|new)-password$/);
      fireEvent.click(screen.getByRole("button", { name: "Show password" }));
      expect(field.type).toBe("text");
      cleanup();
    }
  });

  it("is never drawn as a plain password input, which would have no button", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name)) files.push(path);
      }
    };
    walk(join(__dirname, "../../src"));
    const plain = files
      .filter((f) => !f.endsWith(join("ui", "PasswordInput.tsx")))
      .filter((f) => /type=["{]+password|type:\s*["']password/.test(readFileSync(f, "utf8")));
    expect(plain).toEqual([]);
  });
});
