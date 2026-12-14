// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { IntegrationsPanel } from "../../src/components/admin/IntegrationsPanel";

/**
 * API keys and webhook addresses on the integrations screen: the venue's own unless the manager unticks it (the team's decision of
 * 22 November 2026), and a rotated key or secret that still works says until when, with "Stop the old one now".
 */

let fetchMock: ReturnType<typeof vi.fn>;
const posted: Record<string, unknown>[] = [];
const json = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => body });

const KEY = {
  id: 7,
  name: "Door controller",
  prefix: "ms_r_newkey",
  scope: "read",
  createdAt: "2026-11-20 08:00:00",
  lastUsedAt: null,
  revokedAt: null,
  ownership: "venue",
  ownerName: null,
  ownerId: null,
  madeBy: "Maya",
  revokedReason: null,
  ownerLost: false,
  oldPrefix: "ms_r_oldkey",
  oldKeyUntil: "2026-11-23 08:00:00",
};
const ENDPOINT = {
  id: 3,
  url: "https://hooks.example.com/lights",
  active: true,
  createdAt: "2026-11-20 08:00:00",
  failingSince: null,
  failedCount: 0,
  failed: [],
  ownership: "venue",
  ownerId: null,
  ownerName: null,
  madeBy: "Maya",
  stoppedReason: null,
  ownerLost: false,
  oldSecretUntil: "2026-11-23 08:00:00",
  recent: [],
};

function answer(keys: unknown[], endpoints: unknown[]) {
  fetchMock.mockImplementation(async (_url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "POST") {
      const body = JSON.parse(init.body ?? "{}");
      posted.push(body);
      return json(body.action === "key" ? { key: "ms_r_shownonce", record: { name: "x" } } : body.action === "webhook" ? { secret: "whsec_x" } : {});
    }
    return json({ me: 1, keys, endpoints, doors: [{ id: 41, name: "Gym floor" }, { id: 42, name: "Studio" }], webhookRetry: { tries: 8, days: 30, most: 50 }, google: false, aiPersonalData: { on: false, changedAt: null, changedBy: null } });
  });
}

beforeEach(() => {
  posted.length = 0;
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const VENUES = [{ id: 1, name: "Device Arena", courts: [] }] as never;

describe("the integrations screen", () => {
  it("offers a key For a door or turnstile, says what it can reach, and lists one as such (ADR 0090)", async () => {
    answer([{ ...KEY, id: 9, name: "Front turnstile", prefix: "ms_e_turnst", scope: "entry", oldPrefix: null, oldKeyUntil: null }], []);
    render(<IntegrationsPanel venues={VENUES} isOwner={false} />);
    await act(async () => {});
    expect(screen.getByText(/Front turnstile/).parentElement!.textContent).toContain("for a door or turnstile");
    expect(screen.queryByText(/can only ask whether somebody may come in now/)).toBeNull();
    // B94: its longest choice no longer makes the select, and so the page, wider than a phone.
    expect(screen.getByLabelText("Key scope").className).toContain("max-w-full");
    fireEvent.change(screen.getByLabelText("Key scope"), { target: { value: "entry" } });
    expect(screen.getByText(/can only ask whether somebody may come in now/).textContent).toContain("stay shut or send people to the desk");
    fireEvent.change(screen.getByLabelText("Key name"), { target: { value: "Side gate" } });
    await act(async () => fireEvent.click(screen.getByText("Make a key")));
    expect(posted[0]).toMatchObject({ action: "key", name: "Side gate", scope: "entry", ownership: "venue" });
    expect(posted[0]).not.toHaveProperty("door");
  });

  it("binds a door's key to one door, and says which door a key is for (migration 0460)", async () => {
    answer(
      [
        { ...KEY, id: 9, name: "Studio reader", prefix: "ms_e_studio", scope: "entry", oldPrefix: null, oldKeyUntil: null, entryCourtId: 42 },
        { ...KEY, id: 10, name: "Old turnstile", prefix: "ms_e_oldtrn", scope: "entry", oldPrefix: null, oldKeyUntil: null, entryCourtId: null },
      ],
      []
    );
    render(<IntegrationsPanel venues={VENUES} isOwner={false} />);
    await act(async () => {});
    expect(screen.getByText(/Studio reader/).parentElement!.textContent).toContain("for Studio only");
    expect(screen.getByText(/Old turnstile/).parentElement!.textContent).toContain("for any door at this venue");
    // The door choice is offered for a door's key only.
    expect(screen.queryByLabelText("Which door it is for")).toBeNull();
    fireEvent.change(screen.getByLabelText("Key scope"), { target: { value: "entry" } });
    const door = screen.getByLabelText("Which door it is for") as HTMLSelectElement;
    expect([...door.options].map((o) => o.textContent)).toEqual(["Any door at this venue", "Gym floor", "Studio"]);
    fireEvent.change(door, { target: { value: "41" } });
    fireEvent.change(screen.getByLabelText("Key name"), { target: { value: "Gym reader" } });
    await act(async () => fireEvent.click(screen.getByText("Make a key")));
    expect(posted[0]).toMatchObject({ action: "key", name: "Gym reader", scope: "entry", door: 41 });
  });

  it("makes keys and addresses the venue's own unless the manager unticks it", async () => {
    answer([], []);
    render(<IntegrationsPanel venues={VENUES} isOwner={false} />);
    await act(async () => {});
    const ticks = screen.getAllByRole("checkbox", { name: /The venue's own/ }) as HTMLInputElement[];
    expect(ticks).toHaveLength(2);
    expect(ticks.every((t) => t.checked)).toBe(true);
    fireEvent.change(screen.getByLabelText("Key name"), { target: { value: "Light controller" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Make a key" })));
    expect(posted[0]).toMatchObject({ action: "key", ownership: "venue" });
    // Unticked, it is the maker's own.
    fireEvent.click(ticks[0]);
    fireEvent.change(screen.getByLabelText("Key name"), { target: { value: "My own script" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Make a key" })));
    expect(posted[1]).toMatchObject({ action: "key", ownership: "person" });
    fireEvent.change(screen.getByLabelText("Webhook address"), { target: { value: "https://hooks.example.com/x" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add address" })));
    expect(posted[2]).toMatchObject({ action: "webhook", ownership: "venue" });
  });

  it("offers an occupancy key and a test key, marks a test key, and asks each address for the devices' events (migration 0380)", async () => {
    answer([{ ...KEY, id: 11, name: "Integrator", prefix: "ms_w_trying", scope: "write", test: true, oldPrefix: null, oldKeyUntil: null }], [{ ...ENDPOINT, oldSecretUntil: null, deviceEvents: false }]);
    render(<IntegrationsPanel venues={VENUES} isOwner={false} />);
    await act(async () => {});
    expect(screen.getByText(/Integrator/).parentElement!.textContent).toContain("test key");
    // Occupancy: said what it sees.
    fireEvent.change(screen.getByLabelText("Key scope"), { target: { value: "occupancy" } });
    expect(screen.getByText(/never who: no names, numbers or emails/)).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /Test key/ })).toBeNull();
    // Write: may be a test key.
    fireEvent.change(screen.getByLabelText("Key scope"), { target: { value: "write" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Test key/ }));
    fireEvent.change(screen.getByLabelText("Key name"), { target: { value: "Trying it" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Make a key" })));
    expect(posted[0]).toMatchObject({ action: "key", scope: "write", test: true });
    // An address from before hears of bookings only until ticked; a new one asks for everything unless unticked.
    const ticks = screen.getAllByRole("checkbox", { name: /Also send arrivals, no-shows and court occupancy/ }) as HTMLInputElement[];
    expect(ticks.map((t) => t.checked)).toEqual([false, true]);
    await act(async () => fireEvent.click(ticks[0]));
    expect(posted[1]).toEqual({ venueId: 1, action: "deviceEvents", id: 3, on: true });
    fireEvent.click(ticks[1]);
    fireEvent.change(screen.getByLabelText("Webhook address"), { target: { value: "https://hooks.example.com/y" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add address" })));
    expect(posted[2]).toMatchObject({ action: "webhook", deviceEvents: false });
  });

  it("says until when a rotated key and secret still work, and stops them now when asked", async () => {
    answer([KEY], [ENDPOINT]);
    render(<IntegrationsPanel venues={VENUES} isOwner={false} />);
    await act(async () => {});
    expect(screen.getByText(/The key it replaced \(ms_r_oldkey…\) still works until/)).toBeTruthy();
    expect(screen.getByText(/also signed with the old secret until/)).toBeTruthy();
    const stops = screen.getAllByRole("button", { name: "Stop the old one now" });
    expect(stops).toHaveLength(2);
    // Asked first in the page's own dialog, which says what stops working; kept, nothing is sent.
    await act(async () => fireEvent.click(stops[0]));
    let dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading").textContent).toBe(`Stop the old key of ${KEY.name} now?`);
    expect(dialog.textContent).toContain("Anything still using it stops working at once.");
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Never mind" })));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(posted).toEqual([]);
    await act(async () => fireEvent.click(stops[0]));
    await act(async () => fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Stop the old one now" })));
    await act(async () => fireEvent.click(stops[1]));
    dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("A receiver still checking with it will refuse them.");
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Stop the old one now" })));
    expect(posted).toEqual([
      { venueId: 1, action: "stopOld", kind: "key", id: 7 },
      { venueId: 1, action: "stopOld", kind: "webhook", id: 3 },
    ]);
  });
});
