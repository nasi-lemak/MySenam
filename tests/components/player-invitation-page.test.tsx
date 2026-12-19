// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import PlayerInvitationPage from "../../src/app/player-invitation/page";
import { LanguageProvider } from "../../src/components/Language";
import { translator } from "../../src/lib/i18n";

/**
 * The page an emailed invitation to a game or group opens (ADR 0119): an account that has not said whether it is 18 or
 * over is asked here, recorded as declared through the player's own preferences, and can then accept; an address not
 * confirmed is told how to confirm it.
 */

const en = translator("en");
type Reply = { status: number; body: unknown };
let replies: Record<string, Reply | ((init?: RequestInit) => Reply)>;
let calls: { path: string; init?: RequestInit }[];

beforeEach(() => {
  replies = { "GET /api/auth/me": { status: 200, body: { user: { id: 1 } } } };
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = new URL(String(url), "http://localhost").pathname;
      calls.push({ path, init });
      const found = replies[`${init?.method ?? "GET"} ${path}`];
      const reply = typeof found === "function" ? found(init) : (found ?? { status: 200, body: {} });
      return { ok: reply.status < 400, status: reply.status, json: async () => reply.body, text: async () => JSON.stringify(reply.body) };
    })
  );
  window.history.replaceState({}, "", "/player-invitation?token=" + "t".repeat(32));
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/");
});

const page = () =>
  render(
    <LanguageProvider locale="en">
      <PlayerInvitationPage />
    </LanguageProvider>
  );

describe("the invitation page", () => {
  it("asks a player who has not said their age, saves it as declared, then offers to accept", async () => {
    let declared = false;
    replies["POST /api/player-invitations"] = () =>
      declared
        ? { status: 200, body: { preview: { kind: "group" } } }
        : { status: 409, body: { error: en("err.PLAYER_INVITATION_AGE"), code: "PLAYER_INVITATION_AGE" } };
    replies["PUT /api/my/profile"] = (init) => {
      declared = JSON.parse(String(init?.body)).adult === true;
      return { status: 200, body: { profile: {} } };
    };
    page();
    expect(await screen.findByText(en("gi7.age.ask"))).toBeTruthy();
    // Not refused: no "ask whoever invited you to send it again", and no accept button until they answer.
    expect(screen.queryByText(en("err.PLAYER_INVITATION_INVALID"))).toBeNull();
    expect(screen.queryByRole("button", { name: en("gi7.accept") })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: en("prefs.age.adult") }));
    const accept = await screen.findByRole("button", { name: en("gi7.accept") });
    expect(accept).toBeTruthy();
    const saved = calls.find((c) => c.path === "/api/my/profile");
    // Only the age: nothing else of their preferences, and never "let any host invite me".
    expect(JSON.parse(String(saved?.init?.body))).toEqual({ adult: true });
  });

  it("tells an account whose address is not confirmed how to confirm it, and comes back here", async () => {
    replies["POST /api/player-invitations"] = { status: 403, body: { error: en("err.PLAYER_INVITATION_CONFIRM_EMAIL"), code: "PLAYER_INVITATION_CONFIRM_EMAIL" } };
    page();
    expect(await screen.findByText(en("err.PLAYER_INVITATION_CONFIRM_EMAIL"))).toBeTruthy();
    const link = screen.getByRole("link", { name: en("gi7.confirmLink") });
    expect(link.getAttribute("href")).toBe(`/forgot-password?next=${encodeURIComponent("/player-invitation?token=" + "t".repeat(32))}`);
  });
});
