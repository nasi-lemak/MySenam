// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { TellMeWhen } from "../../src/components/play/TellMeWhen";

/**
 * "Tell me when a tennis game opens near me" on an empty sport (docs/features/matchmaking.md#play-the-hub): one tap
 * turns on the suggestion emails that already exist, asking the level for the sport in place when there is none;
 * a digest already chosen is kept; opt-in, and for somebody who says they are 18 or over only.
 */

let profile: { adult: boolean | null; notifyMatches: "none" | "digest" | "each" };
let levels: Record<string, string>;
let calls: { url: string; method: string; body: unknown }[];

beforeEach(() => {
  calls = [];
  profile = { adult: true, notifyMatches: "none" };
  levels = { tennis: "intermediate" };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const body = url === "/api/my/profile" && method === "GET" ? { profile, levels } : { ok: true };
      return { ok: true, status: 200, json: async () => body };
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const puts = () => calls.filter((c) => c.method === "PUT").map((c) => [c.url, c.body]);

describe("tell me when a game opens", () => {
  it("turns on suggestion emails for the sport in one tap when the level is known", async () => {
    render(<TellMeWhen sport="tennis" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Tell me when a Tennis game opens near me" })));
    expect(puts()).toEqual([["/api/my/profile", { notifyMatches: "each" }]]);
    expect(screen.getByTestId("tell-me-when").textContent).toContain("Tennis");
    expect(screen.getByRole("link", { name: /preferences/i }).getAttribute("href")).toBe("/games/preferences");
  });

  it("asks the level in place when there is none for the sport, then saves it before turning emails on", async () => {
    levels = {};
    render(<TellMeWhen sport="tennis" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Tell me when a Tennis game opens near me" })));
    expect(puts()).toEqual([]);
    const select = screen.getByRole("combobox");
    expect(select.className).toContain("min-h-11");
    fireEvent.change(select, { target: { value: "beginner" } });
    await act(async () => fireEvent.submit(screen.getByTestId("tell-me-when")));
    expect(puts()).toEqual([
      ["/api/my/levels", { sport: "tennis", level: "beginner" }],
      ["/api/my/profile", { notifyMatches: "each" }],
    ]);
  });

  it("keeps a daily digest already chosen", async () => {
    profile.notifyMatches = "digest";
    render(<TellMeWhen sport="tennis" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Tell me when a Tennis game opens near me" })));
    expect(puts()).toEqual([["/api/my/profile", { notifyMatches: "digest" }]]);
  });

  it("changes nothing for somebody who has not said they are 18 or over, and sends them to their preferences", async () => {
    profile.adult = null;
    render(<TellMeWhen sport="tennis" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Tell me when a Tennis game opens near me" })));
    expect(puts()).toEqual([]);
    expect(screen.getByRole("link", { name: /preferences/i }).getAttribute("href")).toBe("/games/preferences");
  });
});
