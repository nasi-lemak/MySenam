// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import EntryPass from "../../src/components/EntryPass";

/**
 * *Your entry code* on the account page and My Booking (lib/entry-codes.ts, ADR 0090): nothing where no venue's door takes it;
 * otherwise shown on asking as a QR code (never in an address), with *Make a new code*, asked to confirm, after which the old
 * one is said to stop.
 */

const OFFERED = { offered: true, venues: ["Iron Den"], on: false, madeAt: null };
let status: Record<string, unknown> = OFFERED;
const calls: { url: string; method: string; body: unknown }[] = [];
let code = "mse_" + "a".repeat(32);

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(init.body) : undefined;
      calls.push({ url, method, body });
      if (method === "GET") return { ok: true, json: async () => status };
      if (body?.new) code = "mse_" + "b".repeat(32);
      return { ok: true, json: async () => ({ ...OFFERED, on: true, madeAt: "2026-11-23T01:00:00.000Z", code, qr: `<svg data-code="${code}"></svg>` }) };
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("your entry code", () => {
  it("shows nothing where no venue's door takes it", async () => {
    status = { offered: false, venues: [], on: false, madeAt: null };
    const { container } = render(<EntryPass />);
    await act(async () => {});
    expect(container.innerHTML).toBe("");
  });

  it("shows the code as a QR on asking, and makes a new one once confirmed", async () => {
    status = OFFERED;
    code = "mse_" + "a".repeat(32);
    render(<EntryPass />);
    await act(async () => {});
    expect(screen.getByText("Your entry code")).toBeTruthy();
    expect(screen.getByTestId("entry-pass").textContent).toContain("Iron Den");
    expect(screen.queryByAltText("Your entry code as a QR code")).toBeNull();

    await act(async () => fireEvent.click(screen.getByText("Show your entry code")));
    expect(calls.filter((c) => c.method === "POST")).toEqual([{ url: "/api/my/entry-code", method: "POST", body: {} }]);
    const img = screen.getByAltText("Your entry code as a QR code") as HTMLImageElement;
    expect(img.src.startsWith("data:image/svg+xml")).toBe(true);
    expect(decodeURIComponent(img.src)).toContain("a".repeat(32));
    // Never put in an address the page fetches.
    expect(calls.every((c) => !c.url.includes("mse_"))).toBe(true);

    // Asked in the page's own dialog, which says the old code stops at once; declined, nothing changes.
    await act(async () => fireEvent.click(screen.getByText("Make a new code")));
    let dialog = screen.getByRole("dialog", { name: "Make a new code?" });
    expect(dialog.textContent).toContain("The one you have now stops working at once.");
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Not now" })));
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);

    await act(async () => fireEvent.click(screen.getByText("Make a new code")));
    dialog = screen.getByRole("dialog", { name: "Make a new code?" });
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Make a new code" })));
    expect(calls.filter((c) => c.method === "POST").pop()).toEqual({ url: "/api/my/entry-code", method: "POST", body: { new: true } });
    expect(screen.getByRole("status").textContent).toContain("The old one no longer works");
    expect(decodeURIComponent((screen.getByAltText("Your entry code as a QR code") as HTMLImageElement).src)).toContain("b".repeat(32));

    await act(async () => fireEvent.click(screen.getByText("Hide the code")));
    expect(screen.queryByAltText("Your entry code as a QR code")).toBeNull();
  });
});
