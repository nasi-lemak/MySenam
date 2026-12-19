// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { CreateGroupPlan } from "../../src/components/CreateGroupPlan";
import { LanguageProvider } from "../../src/components/Language";
import { translator } from "../../src/lib/i18n";
import type { SearchChoices } from "../../src/app/search/search-address";
import "../../src/lib/phrases/venue";

/**
 * Creating a date poll from the court search (docs/features/group-planning.md): an optional name the organiser chooses,
 * and, once made, the link to send to the group offered at once, on WhatsApp or copied, beside opening it (B300).
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const t = translator("en");
const choices = { sport: "badminton", date: "2027-03-01", fromHour: 18, toHour: 21, minutes: 60, area: "Petaling Jaya", people: 1 } as SearchChoices;
const path = `/plan/${"b".repeat(36)}`;

function show() {
  return render(<LanguageProvider locale="en"><CreateGroupPlan t={t} choices={choices} returnPath="/search" /></LanguageProvider>);
}

describe("creating a date poll", () => {
  it("sends the name given, then offers Share on WhatsApp and Copy link at once (B300)", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ path }), { status: 201, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    show();
    fireEvent.click(screen.getByRole("button", { name: "Create a date poll" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: " Thursday crew " } });
    fireEvent.click(screen.getAllByRole("button", { name: "Create a date poll" }).at(-1)!);
    await waitFor(() => expect(screen.getByTestId("plan-made")).toBeTruthy());
    expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toMatchObject({ name: "Thursday crew" });
    const whatsapp = screen.getByTestId("plan-made-whatsapp") as HTMLAnchorElement;
    const text = decodeURIComponent(whatsapp.href.split("text=")[1]);
    expect(text).toContain("Thursday crew");
    expect(text).toContain(`${window.location.origin}${path}`);
    expect(screen.getByTestId("plan-made-copy").textContent).toBe("Copy link");
    expect(screen.getByRole("link", { name: "Open your plan" }).getAttribute("href")).toBe(path);
  });

  it("sends no name when none is given, and says why a name was refused, in the reader's language", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ code: "PLAN_NAME_CONTACT", error: t("err.PLAN_NAME_CONTACT") }), { status: 400, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    show();
    fireEvent.click(screen.getByRole("button", { name: "Create a date poll" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Create a date poll" }).at(-1)!);
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).not.toHaveProperty("name");
    expect(screen.getByRole("alert").textContent).toBe(t("err.PLAN_NAME_CONTACT"));
    cleanup();
    const ms = translator("ms");
    render(<LanguageProvider locale="ms"><CreateGroupPlan t={ms} choices={choices} returnPath="/search" /></LanguageProvider>);
    fireEvent.click(screen.getByRole("button", { name: ms("poll.create") }));
    fireEvent.click(screen.getAllByRole("button", { name: ms("poll.create") }).at(-1)!);
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").textContent).toBe(ms("err.PLAN_NAME_CONTACT"));
  });
});
