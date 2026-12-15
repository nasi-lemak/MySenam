// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import GatewaysPanel from "../../src/components/admin/GatewaysPanel";

/**
 * A venue's gateways (ADR 0106): each gateway with its own keys by what they do, the courts an occupancy key reads and the
 * door an entry key answers for; a new gateway asks only for what it needs and shows its keys once; decommissioning asks
 * first; the venue's venue-wide keys are listed to be replaced.
 */

const key = (over: Record<string, unknown>) => ({
  name: "Hall A: occupancy",
  prefix: "ms_o_abcd",
  createdAt: new Date().toISOString(),
  lastUsedAt: null,
  revokedAt: null,
  ownership: "venue",
  ownerName: null,
  ownerId: null,
  madeBy: "Mira",
  revokedReason: null,
  ownerLost: false,
  oldPrefix: null,
  oldKeyUntil: null,
  test: false,
  entryCourtId: null,
  gatewayId: 3,
  courtIds: [],
  broad: false,
  ...over,
});
const data = {
  gateways: [
    {
      id: 3,
      name: "Hall A cabinet",
      createdAt: new Date().toISOString(),
      decommissionedAt: null,
      decommissionedBy: null,
      credentials: [key({ id: 11, scope: "occupancy", courtIds: [1, 2] }), key({ id: 12, scope: "entry", name: "Hall A: entry", prefix: "ms_e_wxyz", entryCourtId: 5 })],
    },
  ],
  courts: [
    { id: 1, name: "Court 1" },
    { id: 2, name: "Court 2" },
    { id: 5, name: "Gym Floor" },
  ],
  broad: [{ id: 20, name: "Old lights", scope: "occupancy", prefix: "ms_o_old1" }],
  max: 20,
};

let posts: { url: string; body: Record<string, unknown> }[];
beforeEach(() => {
  posts = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        const body = JSON.parse(init.body ?? "{}");
        posts.push({ url, body });
        if (body.action === "create") return new Response(JSON.stringify({ secrets: [{ capability: "health", key: "ms_h_" + "s".repeat(32) }], gateways: data.gateways }), { status: 200 });
        return new Response(JSON.stringify({ gateways: data.gateways }), { status: 200 });
      }
      return new Response(JSON.stringify(data), { status: 200 });
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the gateways panel", () => {
  it("shows each gateway's keys by what they do and where, and the venue-wide keys to replace", async () => {
    render(<GatewaysPanel venueId={9} />);
    const gw = await screen.findByTestId("gateway");
    expect(within(gw).getByText("Hall A cabinet")).toBeTruthy();
    expect(within(gw).getByText(/Court 1, Court 2/)).toBeTruthy();
    expect(within(gw).getByText(/Gym Floor/)).toBeTruthy();
    // It has occupancy and entry keys: only a health key can be added.
    expect(within(gw).getAllByRole("button", { name: /^Add/ })).toHaveLength(1);
    expect(within(screen.getByTestId("broad-keys")).getByText(/Old lights/)).toBeTruthy();
  });

  it("makes a gateway with only what was chosen and shows its key once", async () => {
    render(<GatewaysPanel venueId={9} />);
    await screen.findByTestId("gateway");
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Store Pi" } });
    fireEvent.click(screen.getByRole("button", { name: "Make the gateway and its keys" }));
    await waitFor(() => expect(posts.length).toBe(1));
    expect(posts[0]).toEqual({ url: "/api/admin/gateways", body: { venueId: 9, action: "create", name: "Store Pi", health: true } });
    expect(within(await screen.findByTestId("gateway-secrets")).getByText("ms_h_" + "s".repeat(32))).toBeTruthy();
  });

  it("asks before decommissioning, and sends nothing when told never mind", async () => {
    render(<GatewaysPanel venueId={9} />);
    const gw = await screen.findByTestId("gateway");
    fireEvent.click(within(gw).getByRole("button", { name: "Decommission" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Never mind" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(posts).toEqual([]);
    fireEvent.click(within(gw).getByRole("button", { name: "Decommission" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Decommission" }));
    await waitFor(() => expect(posts).toEqual([{ url: "/api/admin/gateways", body: { venueId: 9, action: "decommission", gatewayId: 3 } }]));
  });
});
