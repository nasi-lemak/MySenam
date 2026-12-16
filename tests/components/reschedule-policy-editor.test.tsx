// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ReschedulePolicyEditor } from "../../src/components/admin/ReschedulePolicyEditor";

afterEach(() => vi.unstubAllGlobals());

describe("venue rescheduling settings", () => {
  it("requires an explicit save for the recommended preset and allows a venue to choose zero", async () => {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => ({
      ok: true,
      json: async () => ({ policy: init?.method === "POST" ? JSON.parse(String(init.body)) : { maxCustomerChanges: null, maxPostponementDays: null } }),
    }));
    vi.stubGlobal("fetch", fetcher);
    render(<ReschedulePolicyEditor venueId={7} />);
    await act(async () => {});
    const save = screen.getByRole("button", { name: "Save rescheduling rules" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Use recommended limits (2 changes, 30 days)" }));
    expect((screen.getByLabelText("Maximum customer changes") as HTMLInputElement).value).toBe("2");
    expect((screen.getByLabelText("Maximum postponement days") as HTMLInputElement).value).toBe("30");
    expect(fetcher).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByLabelText("Require separate advance notice for changes"));
    expect((screen.getByLabelText("Minimum rescheduling notice (hours)") as HTMLInputElement).value).toBe("24");
    fireEvent.change(screen.getByLabelText("Minimum rescheduling notice (hours)"), { target: { value: "169" } });
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Minimum rescheduling notice (hours)"), { target: { value: "48" } });
    fireEvent.click(screen.getByLabelText("Keep promotional reschedules within the offer"));
    fireEvent.change(screen.getByLabelText("Maximum customer changes"), { target: { value: "21" } });
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Maximum customer changes"), { target: { value: "0" } });
    expect(save.disabled).toBe(false);
    await act(async () => { fireEvent.click(save); });
    expect(fetcher).toHaveBeenLastCalledWith("/api/admin/reschedule-policy", expect.objectContaining({
      method: "POST", body: JSON.stringify({ venueId: 7, maxCustomerChanges: 0, maxPostponementDays: 30, minNoticeHours: 48, keepPromoWindow: true }),
    }));
    expect(save.disabled).toBe(true);
  });
});
