// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { BusinessesPanel } from "../../src/components/admin/BusinessPanels";
import { LanguageProvider } from "../../src/components/Language";

/**
 * The platform owner's list of businesses (B272): a branch still being set up, beside another of its business, has
 * *Remove*, asked first in the site's own dialog and sent to the same route a business's manager uses
 * (`DELETE /api/admin/branches`, lib/branch-removal.ts, which decides); a refusal says what the branch holds.
 */

const json = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body), headers: new Headers({ "content-type": "application/json" }) });

let business: { id: number; name: string; suspended: boolean; suspendedReason: null; branches: { id: number; name: string; area: string; settingUp: boolean }[]; managers: [] };
let deleted: string[];
let refuse: unknown;

beforeEach(() => {
  deleted = [];
  refuse = null;
  business = {
    id: 1,
    name: "Ivy Courts",
    suspended: false,
    suspendedReason: null,
    branches: [
      { id: 10, name: "Ivy Ampang", area: "Ampang", settingUp: false },
      { id: 11, name: "Ivy Cheras", area: "Cheras", settingUp: true },
    ],
    managers: [],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        deleted.push(url);
        if (refuse) return json(refuse, 409);
        business = { ...business, branches: business.branches.filter((b) => !url.endsWith(`=${b.id}`)) };
        return json({ ok: true });
      }
      if (url.startsWith("/api/admin/businesses")) return json({ businesses: [business] });
      return json({ admins: [] });
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function panel() {
  render(
    <LanguageProvider locale="en">
      <BusinessesPanel venues={[]} onChange={() => {}} />
    </LanguageProvider>
  );
  await act(async () => {});
}

describe("the owner removing a branch still being set up", () => {
  it("offers Remove on that branch only, asks first, and removes it through the branches route", async () => {
    await panel();
    expect(screen.queryByTestId("remove-branch-10")).toBeNull();
    await act(async () => void fireEvent.click(screen.getByTestId("remove-branch-11")));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading").textContent).toBe("Remove Ivy Cheras?");
    // Never mind sends nothing.
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Never mind" })));
    expect(deleted).toEqual([]);
    await act(async () => void fireEvent.click(screen.getByTestId("remove-branch-11")));
    await act(async () => void fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" })));
    expect(deleted).toEqual(["/api/admin/branches?venueId=11"]);
    expect(screen.getByTestId("branch-removal").textContent).toBe("Ivy Cheras was removed. The business's log says so.");
    expect(screen.queryByText(/Ivy Cheras \(Cheras\)/)).toBeNull();
  });

  it("says what a branch holds when the server keeps it", async () => {
    refuse = { code: "BRANCH_HOLDS", holds: { bookings: 2 } };
    await panel();
    await act(async () => void fireEvent.click(screen.getByTestId("remove-branch-11")));
    await act(async () => void fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" })));
    expect(screen.getByRole("alert").textContent).toBe("Ivy Cheras is not removed: it holds bookings (2).");
  });

  it("offers nothing for a business's only branch", async () => {
    business.branches = [{ id: 11, name: "Ivy Cheras", area: "Cheras", settingUp: true }];
    await panel();
    expect(screen.queryByTestId("remove-branch-11")).toBeNull();
  });
});
