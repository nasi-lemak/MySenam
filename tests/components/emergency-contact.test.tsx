// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import EmergencyContactPanel from "../../src/components/EmergencyContact";
import { LanguageProvider } from "../../src/components/Language";
import { RegisterPanel, type RegisterKey } from "../../src/components/RegisterPanel";
import { translator } from "../../src/lib/i18n";
import { staffTranslator } from "../../src/lib/staff-i18n";

/**
 * A child's emergency contact (lib/emergency-contacts.ts; docs/features/programmes.md#an-emergency-contact-for-a-child): the guardian's
 * form on the child's row of their account (name, number, relationship and no free text; the plain words that no medical details are
 * kept), changing and removing it; and its line on the register, for staff and for a coach.
 */

let calls: { url: string; method: string; body: Record<string, unknown> | null }[];

function stub(contact: unknown, post: { ok: boolean; status: number; body: unknown } = { ok: true, status: 200, body: { ok: true } }) {
  calls = [];
  let current = contact;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const body = init?.body ? JSON.parse(init.body) : null;
      calls.push({ url: String(url), method: init?.method ?? "GET", body });
      if (init?.method === "POST") {
        if (post.ok) current = body.action === "remove" ? null : { name: body.name, phone: body.phone, relationship: body.relationship, updatedAt: "2026-11-23T00:00:00Z" };
        return { ok: post.ok, status: post.status, json: async () => post.body };
      }
      return { ok: true, status: 200, json: async () => ({ contact: current }) };
    })
  );
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const KID = { id: 41, displayName: "Aina Quillfeather" };
const AUNT = { name: "Siti Rahman", phone: "012-345 6789", relationship: "Aunt", updatedAt: "2026-11-22T00:00:00Z" };

async function open(locale: "en" | "ms" | "zh" | "ta" = "en") {
  render(
    <LanguageProvider locale={locale}>
      <EmergencyContactPanel person={KID} />
    </LanguageProvider>
  );
  await act(async () => {});
}

describe("a guardian's emergency contact for a child", () => {
  it("says plainly that no medical details are kept, offers a name, a number and a relationship only, and saves them", async () => {
    stub(null);
    await open();
    expect(screen.getByText("Tell the coach directly about any medical needs; MySenam does not keep medical details.")).toBeTruthy();
    expect(screen.getByText("No emergency contact given.")).toBeTruthy();
    // Three fields, and no free text to type a condition into.
    expect(screen.getAllByRole("textbox").length + screen.queryAllByRole("combobox").length).toBe(3);
    expect(document.querySelector("textarea")).toBeNull();
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Their name"), { target: { value: "Siti Rahman" } });
    fireEvent.change(screen.getByLabelText("Phone number"), { target: { value: "012-345 6789" } });
    fireEvent.change(screen.getByLabelText("How they are related"), { target: { value: "Aunt" } });
    expect(save.disabled).toBe(false);
    await act(async () => void fireEvent.click(save));
    expect(calls.find((c) => c.method === "POST")).toEqual({
      url: "/api/my/people/emergency-contact",
      method: "POST",
      body: { action: "set", id: 41, name: "Siti Rahman", phone: "012-345 6789", relationship: "Aunt" },
    });
    expect(screen.getByRole("status").textContent).toBe("Saved.");
    expect(screen.getByText("Siti Rahman (Aunt), 012-345 6789")).toBeTruthy();
  });

  it("changes the contact it shows, filled in with what is held, and removes it once confirmed", async () => {
    stub(AUNT);
    await open();
    expect(screen.getByText("Siti Rahman (Aunt), 012-345 6789")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect((screen.getByLabelText("Their name") as HTMLInputElement).value).toBe("Siti Rahman");
    fireEvent.change(screen.getByLabelText("How they are related"), { target: { value: "Godmother" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(calls.filter((c) => c.method === "POST").at(-1)?.body).toMatchObject({ action: "set", relationship: "Godmother" });
    expect(screen.getByText("Siti Rahman (Godmother), 012-345 6789")).toBeTruthy();

    // Asked in the page's own dialog, which says it is deleted; closing it removes nothing.
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Remove" })));
    let dialog = screen.getByRole("dialog", { name: "Remove Aina Quillfeather's emergency contact?" });
    expect(dialog.textContent).toContain("It will be deleted.");
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Not now" })));
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Remove" })));
    dialog = screen.getByRole("dialog", { name: "Remove Aina Quillfeather's emergency contact?" });
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Remove" })));
    expect(calls.filter((c) => c.method === "POST").at(-1)?.body).toEqual({ action: "remove", id: 41 });
    expect(screen.getByRole("status").textContent).toBe("Removed and deleted.");
    expect(screen.getByLabelText("Their name")).toBeTruthy();
  });

  it("explains a refused number in the guardian's language", async () => {
    stub(null, { ok: false, status: 400, body: { error: "Give a phone number to reach them on, as you would dial it.", code: "EMC_PHONE" } });
    await open("ms");
    expect(screen.getByText("Maklumkan sebarang keperluan perubatan terus kepada jurulatih; MySenam tidak menyimpan butiran perubatan.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Nama mereka"), { target: { value: "Siti" } });
    fireEvent.change(screen.getByLabelText("Nombor telefon"), { target: { value: "abc" } });
    fireEvent.change(screen.getByLabelText("Hubungan"), { target: { value: "Ibu saudara" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Simpan" })));
    expect(screen.getByRole("alert").textContent).toBe("Berikan nombor telefon untuk menghubunginya, seperti yang anda dail.");
  });

  it("is said in Chinese and Tamil too", async () => {
    stub(null);
    await open("zh");
    expect(screen.getByText(/医疗/)).toBeTruthy();
    cleanup();
    stub(null);
    await open("ta");
    expect(screen.getByText(/மருத்துவ/)).toBeTruthy();
  });
});

describe("the register's line", () => {
  const line = (over: Record<string, unknown> = {}) => ({
    key: "p:1:41",
    name: "Aina Quillfeather",
    walkIn: false,
    booked_for: true,
    bookingCode: null,
    phone: null,
    cancelled: false,
    mark: null,
    note: null,
    markedBy: null,
    markedAt: null,
    changes: 0,
    toldByCustomer: false,
    makeupFor: null,
    makeupEarned: null,
    emergencyContact: null,
    ...over,
  });
  const register = (lines: unknown[]) => ({
    session: { kind: "lesson", id: 1, title: "Ana Lim", where: "Court 1", date: "2026-11-23", startMin: 600, endMin: 660, seriesCode: null, cancelled: false },
    lines,
    phase: "open",
    canMark: true,
    canCorrect: false,
    canLock: false,
    locked: null,
    closesOn: "2026-12-07",
  });
  function show(lines: unknown[], say: (key: RegisterKey, vars?: Record<string, string | number>) => string) {
    const load = vi.fn(async () => ({ ok: true, json: async () => ({ register: register(lines) }) }) as Response);
    const send = vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response);
    render(<RegisterPanel load={load} send={send} say={say} errorText={(_d, f) => f} />);
  }

  it("shows staff the contact with a number to dial, and nothing where none is given", async () => {
    const t = staffTranslator("en");
    show(
      [line({ emergencyContact: { name: "Siti Rahman", phone: "012-345 6789", relationship: "Aunt" } }), line({ key: "p:2:42", name: "Ben Quill" })],
      (key, vars) => t(`clsb.s.${key}`, vars)
    );
    await act(async () => {});
    const shown = screen.getAllByTestId("emergency-contact");
    expect(shown).toHaveLength(1);
    expect(shown[0].textContent).toBe("Emergency contact: Siti Rahman (Aunt) 012-345 6789");
    expect(screen.getByRole("link", { name: "012-345 6789" }).getAttribute("href")).toBe("tel:0123456789");
  });

  it("shows the coach the same line in their own language", async () => {
    const t = translator("ms");
    show([line({ emergencyContact: { name: "Siti Rahman", phone: "+60 12-345 6789", relationship: "Ibu saudara" } })], (key, vars) => t(`clsb.c.${key}`, vars));
    await act(async () => {});
    expect(screen.getByTestId("emergency-contact").textContent).toBe("Hubungi ketika kecemasan: Siti Rahman (Ibu saudara) +60 12-345 6789");
    expect(screen.getByRole("link", { name: "+60 12-345 6789" }).getAttribute("href")).toBe("tel:+60123456789");
  });
});
