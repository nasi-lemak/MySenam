// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";

const navigation = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));

import { LanguageProvider } from "../../src/components/Language";
import { RecruitmentOwnerPanel } from "../../src/components/RecruitmentOwnerPanel";
import type { OwnerRecruitmentView } from "../../src/lib/group-plan-recruitment-view";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

const planId = "a".repeat(36);
function grant(totalCents = 3000, version = "v1"): OwnerRecruitmentView {
  return {
    request: { requestId: 5, venueId: 7, venueName: "Arena", courtId: 2, courtName: "Court 2", date: "2027-03-01",
      startMin: 1080, endMin: 1140, minutes: 30, state: "held", requestExpiresAtMs: Date.now() + 600_000, grantExpiresAtMs: Date.now() + 1_800_000 },
    candidate: null, bookingCode: null, bookingState: null, used: true,
    checkout: { totalCents, terms: { venueId: 7, cutoffHours: 24, lateKeep: 50, strikeLimit: 3, strikeDays: 30,
      struckOutPays: true, holdMinutes: 10, refundsAsCredit: false, version } },
  };
}
function Harness({ initial }: { initial: OwnerRecruitmentView }) {
  const [view, setView] = useState(initial);
  const [locked, setLocked] = useState(false);
  return <LanguageProvider locale="en">
    <RecruitmentOwnerPanel planId={planId} view={view} onView={setView} onLock={setLocked} />
    <output data-testid="lock">{String(locked)}</output>
  </LanguageProvider>;
}

describe("recruitment checkout", () => {
  it("requires fresh consent after a changed quote, then navigates to ordinary checkout only on acknowledgement", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ reason: "priceChanged" }, { status: 409 }))
      .mockResolvedValueOnce(Response.json(grant(3500, "v2")))
      .mockResolvedValueOnce(Response.json({ ok: true, code: "MS-ABC123" }));
    vi.stubGlobal("fetch", fetcher);
    render(<Harness initial={grant()} />);
    const button = () => screen.getByRole("button", { name: "Continue to payment" }) as HTMLButtonElement;
    const checkbox = () => screen.getByRole("checkbox") as HTMLInputElement;
    expect(button().disabled).toBe(true);
    fireEvent.click(checkbox());
    fireEvent.click(button());
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("price or booking terms have changed"));
    expect(checkbox().checked).toBe(false);
    expect(button().disabled).toBe(true);
    expect(navigation.push).not.toHaveBeenCalled();
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ action: "checkout", requestId: 5, expectedTotalCents: 3000, expectedTermsVersion: "v1", acceptTerms: true });
    fireEvent.click(checkbox());
    fireEvent.click(button());
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith("/my-booking?code=MS-ABC123"));
    expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({ action: "checkout", requestId: 5, expectedTotalCents: 3500, expectedTermsVersion: "v2", acceptTerms: true });
  });

  it("keeps conflicting actions locked after an uncertain response until a verified refresh", async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error("network lost")).mockResolvedValueOnce(Response.json(grant()));
    vi.stubGlobal("fetch", fetcher);
    render(<Harness initial={grant()} />);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Continue to payment" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Could not verify"));
    expect(screen.getByTestId("lock").textContent).toBe("true");
    expect((screen.getByRole("button", { name: "Release court" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Refresh status" }));
    await waitFor(() => expect(screen.getByTestId("lock").textContent).toBe("false"));
    expect(navigation.push).not.toHaveBeenCalled();
  });
});

it("keeps an already approved hold's checkout and release available during an admission pause", () => {
  render(<Harness initial={{ ...grant(), acceptingNewRequests: false }} />);
  expect(screen.getByText(/New recruitment requests and approvals are paused/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Request a temporary hold" })).toBeNull();
  expect((screen.getByRole("button", { name: "Release court" }) as HTMLButtonElement).disabled).toBe(false);
  expect((screen.getByRole("button", { name: "Continue to payment" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox"));
  expect((screen.getByRole("button", { name: "Continue to payment" }) as HTMLButtonElement).disabled).toBe(false);
});
