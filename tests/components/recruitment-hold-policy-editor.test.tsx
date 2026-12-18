// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "../../src/components/Language";
import { RecruitmentHoldPolicyEditor, RecruitmentHoldPolicySection } from "../../src/components/admin/RecruitmentHoldPolicyEditor";
import { DEFAULT_RECRUITMENT_HOLD_POLICY } from "../../src/lib/recruitment-hold-policy";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("future recruitment hold settings", () => {
  it("does not load an inactive setting until a manager opens its disclosure", async () => {
    const fetcher = vi.fn(async () => Response.json({ policy: DEFAULT_RECRUITMENT_HOLD_POLICY, ready: false }));
    vi.stubGlobal("fetch", fetcher);
    render(<LanguageProvider locale="en"><RecruitmentHoldPolicySection venueId={19} /></LanguageProvider>);
    expect(fetcher).not.toHaveBeenCalled();
    const disclosure = screen.getByText("Recruitment holds (future feature)").closest("details")!;
    disclosure.open = true;
    fireEvent(disclosure, new Event("toggle"));
    await screen.findByRole("checkbox", { name: "Save proposed limits for future review" });
    expect(fetcher).toHaveBeenCalledWith("/api/admin/recruitment-hold-policy?venueId=19", { cache: "no-store" });
  });

  it("keeps the inactive label and saves only valid, explicit venue preferences", async () => {
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      return Response.json({ policy: body ? {
        minutes: body.minutes, maxActive: body.maxActive, resaleMinutes: body.resaleMinutes,
      } : DEFAULT_RECRUITMENT_HOLD_POLICY, ready: false });
    });
    vi.stubGlobal("fetch", fetcher);
    render(<LanguageProvider locale="en"><RecruitmentHoldPolicyEditor venueId={17} /></LanguageProvider>);
    expect(screen.getByText("Inactive — saving preferences does not reserve courts.")).toBeTruthy();
    const proposed = await screen.findByRole("checkbox", { name: "Save proposed limits for future review" });
    fireEvent.click(proposed);
    const duration = screen.getByRole("spinbutton", { name: "Maximum hold (minutes)" });
    const save = screen.getByRole("button", { name: "Save preferences" }) as HTMLButtonElement;
    fireEvent.change(duration, { target: { value: "121" } });
    expect(save.disabled).toBe(true);
    fireEvent.change(duration, { target: { value: "90" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "Maximum active holds at this venue" }), { target: { value: "2" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "Minimum minutes left before session start" }), { target: { value: "180" } });
    fireEvent.click(save);
    await waitFor(() => expect(screen.getByText("Preferences saved. Recruitment holds are still inactive.")).toBeTruthy());
    expect(fetcher).toHaveBeenCalledWith("/api/admin/recruitment-hold-policy", expect.objectContaining({
      method: "POST", body: JSON.stringify({ venueId: 17, minutes: 90, maxActive: 2, resaleMinutes: 180 }),
    }));
    // A venue may opt out even with an invalid unsaved numeric limit.
    fireEvent.change(duration, { target: { value: "999" } });
    fireEvent.click(proposed);
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(fetcher).toHaveBeenCalledWith("/api/admin/recruitment-hold-policy", expect.objectContaining({
      method: "POST", body: JSON.stringify({ venueId: 17, ...DEFAULT_RECRUITMENT_HOLD_POLICY }),
    })));
  });
});
