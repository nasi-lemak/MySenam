// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { StaffAccounts } from "../../src/components/admin/StaffAccounts";
import type { Admin } from "../../src/lib/admin-auth";
import type { ManagedVenue } from "../../src/components/admin/shared";
import { answer, goAhead, keepAsIs } from "./site-dialog";

/**
 * B91: adding staff under *Branches & staff*. A business with one branch (a new venue's owner, signed up on the
 * marketplace) starts the form on that branch's front desk, so a name and an email typed and *Add staff* pressed make
 * a front-desk account, never a manager of every branch; a business with several branches still starts on the
 * business, for the manager to choose.
 */

let posts: Record<string, unknown>[];
const json = (body: unknown) => ({ ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) });

beforeEach(() => {
  posts = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return json({ invitation: { id: 1 } });
      }
      return json({ admins: [], invitations: [], invitationsPossible: true, typedPassword: false });
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const manager = { id: 1, name: "Bee Bee Tan", email: "bb@example.test", venueId: null, businessId: 4, businessName: "Pusat SS2", venueIds: [9], role: "manager", heldBranches: null } as unknown as Admin;
const venue = (id: number, name: string) => ({ id, name, courts: [] }) as unknown as ManagedVenue;

async function addStaff(venues: ManagedVenue[]) {
  render(<StaffAccounts admin={manager} venues={venues} onError={() => {}} onNotice={() => {}} />);
  await act(async () => {});
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Dina Desk" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "dina@example.test" } });
}

describe("adding staff (B91)", () => {
  it("a business with one branch starts on that branch's front desk, and that is what is sent", async () => {
    await addStaff([venue(9, "Pusat Badminton SS2")]);
    expect((screen.getByLabelText("Venue") as HTMLSelectElement).value).toBe("9");
    expect((screen.getByLabelText("Role") as HTMLSelectElement).value).toBe("desk");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add staff" }));
    });
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ name: "Dina Desk", email: "dina@example.test", venueId: 9, role: "desk" });
    expect(posts[0].businessId).toBeUndefined();
  });

  it("branches that arrive after the form give an untouched form its default", async () => {
    const { rerender } = render(<StaffAccounts admin={manager} venues={[]} onError={() => {}} onNotice={() => {}} />);
    await act(async () => {});
    expect((screen.getByLabelText("Venue") as HTMLSelectElement).value).toBe("business");
    rerender(<StaffAccounts admin={manager} venues={[venue(9, "Pusat Badminton SS2")]} onError={() => {}} onNotice={() => {}} />);
    await act(async () => {});
    expect((screen.getByLabelText("Venue") as HTMLSelectElement).value).toBe("9");
  });

  it("a business with several branches still starts on the business, for the manager to choose", async () => {
    await addStaff([venue(9, "SS2"), venue(10, "Damansara")]);
    expect((screen.getByLabelText("Venue") as HTMLSelectElement).value).toBe("business");
    expect(screen.queryByLabelText("Role")).toBeNull();
  });
});

describe("removing staff and resetting two-factor", () => {
  const dina = { id: 7, name: "Dina Desk", email: "dina@example.test", venueId: 9, businessId: null, role: "desk", heldBranches: null, manageable: true };
  let sent: { url: string; method: string; body: unknown }[];
  beforeEach(() => {
    sent = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method && init.method !== "GET") {
          sent.push({ url: String(url), method: init.method, body: init.body ? JSON.parse(String(init.body)) : undefined });
          return json({ ok: true });
        }
        return json({ admins: [dina], invitations: [], invitationsPossible: true, typedPassword: false });
      })
    );
  });

  it("says what removing an account does before it is removed, and removes it only when gone ahead", async () => {
    render(<StaffAccounts admin={manager} venues={[venue(9, "SS2")]} onError={() => {}} onNotice={() => {}} />);
    await act(async () => {});
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Remove" })));
    const said = await keepAsIs();
    expect(said).toContain("Remove dina@example.test?");
    expect(said).toContain("they can no longer sign in");
    expect(sent).toEqual([]);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Remove" })));
    await goAhead();
    expect(sent).toEqual([{ url: "/api/admin/admins/7", method: "DELETE", body: undefined }]);
  });

  it("asks how they were confirmed, then the manager's own code, each in its own empty field, and sends both", async () => {
    render(<StaffAccounts admin={manager} venues={[venue(9, "SS2")]} onError={() => {}} onNotice={() => {}} />);
    await act(async () => {});
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Reset two-factor" })));
    expect(await answer("Seen in person at the desk")).toContain("They will be signed out and told by email");
    expect((screen.getByRole("dialog").querySelector("input") as HTMLInputElement).value).toBe("");
    expect(await answer("123456")).toContain("Your own two-factor code");
    expect(sent).toEqual([{ url: "/api/admin/admins/7/two-factor-reset", method: "POST", body: { reason: "Seen in person at the desk", code: "123456" } }]);
  });
});
