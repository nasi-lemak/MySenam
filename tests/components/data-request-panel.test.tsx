// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { DataRequestPanel } from "../../src/components/admin/DataRequestPanel";
import type { ManagedVenue } from "../../src/components/admin/shared";

/**
 * A manager downloading what the venue holds against a customer's number (B153): the number goes in the request's
 * header, never its address, and the file is saved from the fetched answer, so neither the browser's history nor a
 * log of request addresses keeps the number.
 */

const VENUE = { id: 3, name: "Arena" } as unknown as ManagedVenue;
let asked: { url: string; headers: Record<string, string> }[];
let clicked: { href: string; download: string }[];

beforeEach(() => {
  asked = [];
  clicked = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { headers?: Record<string, string> }) => {
      asked.push({ url: String(url), headers: init?.headers ?? {} });
      return new Response(JSON.stringify({ bookings: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json", "Content-Disposition": 'attachment; filename="data-request-4567-2026-12-14.json"' },
      });
    })
  );
  URL.createObjectURL = vi.fn(() => "blob:http://localhost/file");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ href: this.href, download: this.download });
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a customer's data, downloaded at the venue (B153)", () => {
  it("asks with the number in its header and saves the answer as a file, with no page or link carrying the number", async () => {
    render(<DataRequestPanel venues={[VENUE]} />);
    const download = screen.getByRole("button", { name: "Download" }) as HTMLButtonElement;
    expect(download.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Their phone number"), { target: { value: "012-345 4567" } });
    expect(download.disabled).toBe(false);
    await act(async () => void fireEvent.click(download));
    expect(asked).toEqual([{ url: "/api/admin/data-request?venueId=3", headers: { "X-Booking-Phone": encodeURIComponent("012-345 4567") } }]);
    expect(clicked).toEqual([{ href: "blob:http://localhost/file", download: "data-request-4567-2026-12-14.json" }]);
    expect(document.querySelector("a[href*='phone']")).toBeNull();
    expect(window.location.href).not.toContain("4567");
  });

  it("says why when the venue refuses, and saves nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Enter the phone number they gave." }), { status: 400 })));
    render(<DataRequestPanel venues={[VENUE]} />);
    fireEvent.change(screen.getByLabelText("Their phone number"), { target: { value: "0123454567" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Download" })));
    expect(screen.getByRole("alert").textContent).toContain("Enter the phone number they gave.");
    expect(clicked).toEqual([]);
  });
});
