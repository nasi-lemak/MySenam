// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { GamePaymentPolicyEditor } from "../../src/components/admin/GamePaymentPolicyEditor";
import { forgetStaffRole, rememberStaffRole } from "../../src/components/admin/useStaffRole";

afterEach(() => {
  vi.unstubAllGlobals();
  forgetStaffRole();
});

describe("venue paid-game settings", () => {
  it("requires an explicit valid save and keeps the selected venue in the request", async () => {
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => ({
      ok: true,
      json: async () => ({ policy: init?.method === "POST" ? JSON.parse(String(init.body)) :
        { allowPaidGames: true, requireOnlinePayments: false, minHostDepositPercent: 0 } }),
    }));
    vi.stubGlobal("fetch", fetcher);
    rememberStaffRole({ id: 1, role: "manager" });
    render(<GamePaymentPolicyEditor venueId={7} />);
    await act(async () => {});
    const save = screen.getByRole("button", { name: "Save paid-game rules" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Require online payment availability when opening a paid game"));
    fireEvent.change(screen.getByLabelText("Minimum recorded host deposit (%)"), { target: { value: "100" } });
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Minimum recorded host deposit (%)"), { target: { value: "25" } });
    expect(save.disabled).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await act(async () => { fireEvent.click(save); });
    expect(fetcher).toHaveBeenLastCalledWith("/api/admin/game-payment-policy", expect.objectContaining({
      method: "POST", body: JSON.stringify({ venueId: 7, allowPaidGames: true, requireOnlinePayments: true, minHostDepositPercent: 25 }),
    }));
    expect(save.disabled).toBe(true);
  });
  it("is a manager's: shown to the desk as nothing, and never asked for", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    rememberStaffRole({ id: 2, role: "desk" });
    const { container } = render(<GamePaymentPolicyEditor venueId={7} />);
    await act(async () => {});
    expect(container.innerHTML).toBe("");
    expect(fetcher).not.toHaveBeenCalled();
  });
});
