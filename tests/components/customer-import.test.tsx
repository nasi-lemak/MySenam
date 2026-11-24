// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { CustomerImport } from "../../src/components/admin/CustomerImport";
import { StaffMayProvider } from "../../src/components/admin/StaffMay";
import { said } from "../../src/lib/staff-text";

/**
 * *Bring your customers across* (docs/features/venue-guide.md#bringing-your-customers-across): rows pasted for one kind are
 * previewed, each with what it will make or its problem; Import is offered only for the rows exactly as previewed with no
 * problem left; the desk is not shown it.
 */

let calls: { url: string; method: string; body: Record<string, unknown> | null }[];
let answer: (body: Record<string, unknown>) => { status: number; body: unknown };

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const body = init?.body ? JSON.parse(init.body) : null;
      calls.push({ url: String(url), method: init?.method ?? "GET", body });
      const a = answer(body);
      return { ok: a.status < 300, status: a.status, json: async () => a.body };
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const row = (line: number, status: string, key: Parameters<typeof said>[0], vars: Record<string, string | number>, text: string) => ({ line, status, phrase: said(key, vars), text });
const problemRows = {
  kind: "customers",
  committed: false,
  counts: { create: 1, skip: 1, error: 1 },
  rows: [
    row(1, "create", "srv.imp.customer", { name: "Siti Aminah", note: "" }, "New customer: Siti Aminah."),
    row(2, "skip", "srv.imp.already", {}, "Already brought across: left as it is."),
    row(3, "error", "srv.imp.phone", { min: 9 }, "Give a phone number of at least 9 digits."),
  ],
};
const cleanRows = { ...problemRows, counts: { create: 1, skip: 1, error: 0 }, rows: problemRows.rows.slice(0, 2) };

const open = async () => {
  await act(async () => void render(<CustomerImport venueId={4} />));
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Bring your customers across" })));
};
const paste = async (text: string) => act(async () => void fireEvent.change(screen.getByRole("textbox", { name: "Rows" }), { target: { value: text } }));
const click = async (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

describe("bringing customers across", () => {
  it("previews each row with what it makes or its problem, and offers no import while a row has one", async () => {
    answer = () => ({ status: 200, body: problemRows });
    await open();
    expect(screen.getByRole("tab", { name: "Customers", selected: true })).toBeTruthy();
    expect(screen.getByText("phone, name, email (optional), note (optional)")).toBeTruthy();
    await paste("0127001111, Siti Aminah\n0127002222, Lee\n12, Nobody");
    await click("Preview");
    expect(calls.at(-1)).toEqual({ url: "/api/admin/import", method: "POST", body: { venueId: 4, kind: "customers", text: "0127001111, Siti Aminah\n0127002222, Lee\n12, Nobody" } });
    const table = screen.getByTestId("import-preview");
    expect(table.textContent).toContain("1 to bring across, 1 already here, 1 with a problem");
    const lines = within(table).getAllByRole("row").slice(1);
    expect(lines.map((l) => l.getAttribute("data-status"))).toEqual(["create", "skip", "error"]);
    expect(lines[0].textContent).toContain("New customer: Siti Aminah.");
    expect(lines[2].textContent).toContain("Problem");
    expect(lines[2].textContent).toContain("Give a phone number of at least 9 digits.");
    expect(table.textContent).toContain("nothing is imported while any row has one");
    expect((screen.getByRole("button", { name: /^Import/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("imports only the rows as previewed: a change asks for a new preview; the import says what was brought across", async () => {
    answer = (b) => (b.commit ? { status: 201, body: { ...cleanRows, committed: true } } : { status: 200, body: cleanRows });
    await open();
    await paste("0127001111, Siti Aminah\n0127002222, Lee");
    await click("Preview");
    const importButton = screen.getByRole("button", { name: "Import 1 row" }) as HTMLButtonElement;
    expect(importButton.disabled).toBe(false);
    await paste("0127001111, Siti Aminah\n0127002222, Lee\n0127003333, Raj");
    expect((screen.getByRole("button", { name: /^Import/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("The rows changed since the preview: preview again before importing.")).toBeTruthy();
    await paste("0127001111, Siti Aminah\n0127002222, Lee");
    await click("Import 1 row");
    expect(calls.at(-1)?.body).toEqual({ venueId: 4, kind: "customers", text: "0127001111, Siti Aminah\n0127002222, Lee", commit: true });
    expect(screen.getByRole("status").textContent).toBe("Brought across: 1 row. 1 was already here.");
    expect((screen.getByRole("textbox", { name: "Rows" }) as HTMLTextAreaElement).value).toBe("");
  });

  it("counts rows in the plural only when there are several (B85)", async () => {
    const two = { ...cleanRows, counts: { create: 2, skip: 0, error: 0 }, rows: cleanRows.rows.map((r) => ({ ...r, status: "create" as const })) };
    answer = (b) => (b.commit ? { status: 201, body: { ...two, committed: true } } : { status: 200, body: two });
    await open();
    await paste("0127001111, Siti Aminah\n0127002222, Lee");
    await click("Preview");
    await click("Import 2 rows");
    expect(screen.getByRole("status").textContent).toBe("Brought across: 2 rows. 0 were already here.");
  });

  it("shows each kind's columns and what bringing it across means; a booking refusal in the counter's words", async () => {
    answer = () => ({
      status: 200,
      body: {
        kind: "weekly",
        committed: false,
        counts: { create: 0, skip: 0, error: 1 },
        rows: [{ line: 1, status: "error", phrase: said("srv.imp.refused", { why: "x" }), text: "Not booked: x", refusal: { error: "A weekly booking needs the customer's own account.", code: "SERIES_NEEDS_ACCOUNT" } }],
      },
    });
    await open();
    await act(async () => void fireEvent.click(screen.getByRole("tab", { name: "Pass and credit balances" })));
    expect(screen.getByText(/ask your adviser to confirm the opening balances/)).toBeTruthy();
    expect(screen.getByText(/A pass is brought across at no price: a refund gives nothing back here\./)).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole("tab", { name: "Regulars' weekly slots" })));
    expect(screen.getByText("phone, name, court, weekday, start time, length in minutes, from date, weeks")).toBeTruthy();
    await paste("0127003333, Raj, Court 1, Tue, 20:00, 60, 2026-12-01, 4");
    await click("Preview");
    expect(calls.at(-1)?.body).toMatchObject({ kind: "weekly" });
    expect(screen.getByTestId("import-preview").textContent).toContain("Not booked: ");
  });

  it("is not shown to front desk", async () => {
    answer = () => ({ status: 200, body: cleanRows });
    await act(async () => void render(<StaffMayProvider may={{ customerImport: false }}><CustomerImport venueId={4} /></StaffMayProvider>));
    expect(screen.queryByRole("button", { name: "Bring your customers across" })).toBeNull();
  });
});
