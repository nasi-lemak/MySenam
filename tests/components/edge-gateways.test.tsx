// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import EdgeGatewaysPanel from "../../src/components/admin/EdgeGatewaysPanel";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe("gateway health panel", () => {
  it("shows last reported problems and registers only the selected venue key", async () => {
    const post = vi.fn();
    const data = { gateways: [{ keyId: 4, name: "Court gateway", status: "degraded", lastSeenMs: Date.now(),
      report: { version: "0.2.0", mode: "dry_run", snapshot: "ok", pollSeconds: 30,
        circuits: [{ id: "court-1", state: "fault" }] } }], availableKeys: [{ id: 7, name: "Spare edge key" }] };
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") { post(JSON.parse(String(init.body))); return Response.json({ ok: true }); }
      return Response.json(data);
    }));
    render(<EdgeGatewaysPanel venueId={9} />);
    expect(await screen.findByText("Reported issues")).toBeTruthy();
    expect(screen.getByText("Unconfirmed / fault")).toBeTruthy();
    expect(screen.getByText("Dry-run mode", { exact: false })).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "Gateway occupancy key" }), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Register for monitoring" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith({ venueId: 9, action: "register", keyId: 7 }));
  });
});
