// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { GamePaymentWindowEditor } from "../../src/components/admin/GamePaymentWindowEditor";
import { forgetStaffRole, rememberStaffRole } from "../../src/components/admin/useStaffRole";

afterEach(() => {
  vi.unstubAllGlobals();
  forgetStaffRole();
});

describe("venue player payment window", () => {
  it("labels the preference inactive and requires a valid explicit save", async () => {
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => ({
      ok: true,
      json: async () => ({ policy: { minutes: init?.method === "POST" ? JSON.parse(String(init.body)).minutes : null }, ready: false }),
    }));
    vi.stubGlobal("fetch", fetcher);
    rememberStaffRole({ id: 1, role: "manager" });
    render(<GamePaymentWindowEditor venueId={7} />);
    await act(async () => {});
    expect(screen.getByText("Not active yet. Saving this preference does not start any payment deadlines.")).toBeTruthy();
    const save = screen.getByRole("button", { name: "Save payment window" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Require payment within a time window"));
    expect((screen.getByLabelText("Payment window (minutes)") as HTMLInputElement).value).toBe("30");
    fireEvent.change(screen.getByLabelText("Payment window (minutes)"), { target: { value: "4" } });
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Payment window (minutes)"), { target: { value: "60" } });
    expect(save.disabled).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await act(async () => { fireEvent.click(save); });
    expect(fetcher).toHaveBeenLastCalledWith("/api/admin/game-payment-window", expect.objectContaining({
      method: "POST", body: JSON.stringify({ venueId: 7, minutes: 60 }),
    }));
    expect(save.disabled).toBe(true);
    expect(screen.getByText("Not active yet. Saving this preference does not start any payment deadlines.")).toBeTruthy();
  });
  it("is a manager's: shown to the desk as nothing, and never asked for", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    rememberStaffRole({ id: 2, role: "desk" });
    const { container } = render(<GamePaymentWindowEditor venueId={7} />);
    await act(async () => {});
    expect(container.innerHTML).toBe("");
    expect(fetcher).not.toHaveBeenCalled();
  });
});
