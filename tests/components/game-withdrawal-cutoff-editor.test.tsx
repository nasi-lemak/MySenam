// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { GameWithdrawalCutoffEditor } from "../../src/components/admin/GameWithdrawalCutoffEditor";
import { forgetStaffRole, rememberStaffRole } from "../../src/components/admin/useStaffRole";

afterEach(() => {
  vi.unstubAllGlobals();
  forgetStaffRole();
});

describe("proposed game withdrawal cutoff editor", () => {
  it("keeps the inactive warning visible and saves only a valid preference explicitly", async () => {
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => ({
      ok: true,
      json: async () => ({ policy: { cutoffMinutes: init?.method === "POST" ? JSON.parse(String(init.body)).cutoffMinutes : null }, active: false }),
    }));
    vi.stubGlobal("fetch", fetcher);
    rememberStaffRole({ id: 1, role: "manager" });
    render(<GameWithdrawalCutoffEditor venueId={7} />);
    await act(async () => {});
    const warning = "Inactive proposal only. Existing full-refund rules still apply. Saving does not enable penalties.";
    expect(screen.getByText(warning)).toBeTruthy();
    const save = screen.getByRole("button", { name: "Save cutoff preference" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Set a proposed cutoff"));
    const input = screen.getByLabelText("Minutes before the game starts") as HTMLInputElement;
    expect(input.value).toBe("120");
    fireEvent.change(input, { target: { value: "14" } });
    expect(save.disabled).toBe(true);
    fireEvent.change(input, { target: { value: "1440" } });
    expect(save.disabled).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await act(async () => { fireEvent.click(save); });
    expect(fetcher).toHaveBeenLastCalledWith("/api/admin/game-withdrawal-cutoff", expect.objectContaining({
      method: "POST", body: JSON.stringify({ venueId: 7, cutoffMinutes: 1440 }),
    }));
    expect(save.disabled).toBe(true);
    expect(screen.getByText(warning)).toBeTruthy();
  });
  it("is a manager's: shown to the desk as nothing, and never asked for", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    rememberStaffRole({ id: 2, role: "desk" });
    const { container } = render(<GameWithdrawalCutoffEditor venueId={7} />);
    await act(async () => {});
    expect(container.innerHTML).toBe("");
    expect(fetcher).not.toHaveBeenCalled();
  });
});
