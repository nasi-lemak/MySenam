// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import { DisputeReconcile } from "../../src/components/admin/DisputeReconcile";
import { forgetStaffRole } from "../../src/components/admin/useStaffRole";
import type { PaymentDispute } from "../../src/lib/payments";

/**
 * A manager's *Reconcile* on a converted dispute held for review: shown to a
 * manager only, confirmed before it is sent, sending the case's token, and
 * saying the server's refusal of a stale screen after reloading it.
 */

const review: PaymentDispute = {
  id: 41, paymentId: 9, providerDisputeId: "dp_1", amount: 5, reason: "fraudulent", status: "lost", dueBy: null, outcome: "lost",
  openedAt: "2026-12-10 10:00:00", payerName: "Aina", bookingCodes: ["MS-ABC"], recruitmentReview: true, recruitmentAmountVerified: true,
  recruitmentReconciledAmount: 0, recruitmentReviewToken: "a".repeat(32), recruitmentMaxLoss: 30,
};

let role: "manager" | "desk" = "manager";
let answer: { ok: boolean; status: number; body: unknown } = { ok: true, status: 200, body: {} };
const posts: unknown[] = [];
beforeEach(() => {
  posts.length = 0;
  forgetStaffRole();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/admin/auth/me") return { ok: true, status: 200, json: async () => ({ admin: { id: 3, role } }) };
    posts.push(JSON.parse(String(init?.body)));
    return { ok: answer.ok, status: answer.status, json: async () => answer.body };
  }));
});
afterEach(() => vi.unstubAllGlobals());

async function fillLost(amount: string) {
  fireEvent.click(screen.getByRole("button", { name: "Reconcile" }));
  fireEvent.click(screen.getByLabelText(/Lost: the bank took money back/));
  fireEvent.change(screen.getByLabelText(/Amount the gateway took back/), { target: { value: amount } });
  fireEvent.change(screen.getByLabelText(/What you checked/), { target: { value: "Stripe shows lost, RM5" } });
  fireEvent.click(screen.getByRole("button", { name: "Record result" }));
  await act(async () => {});
}

describe("reconciling a converted dispute held for review", () => {
  it("is not offered to the front desk", async () => {
    role = "desk";
    render(<DisputeReconcile venueId={3} dispute={review} onDone={() => {}} />);
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Reconcile" })).toBeNull();
  });

  it("asks before sending, then sends the result, the amount in minor units, the note and the token", async () => {
    role = "manager";
    const onDone = vi.fn();
    answer = { ok: true, status: 200, body: { ok: true, replayed: false, outcome: "lost", amount: 5, fromRefundOwed: 0, fromBooking: 5 } };
    render(<DisputeReconcile venueId={3} dispute={review} onDone={onDone} />);
    await act(async () => {});
    await fillLost("5");
    // Nothing is sent until the dialog is confirmed.
    expect(posts).toEqual([]);
    expect(screen.getByText(/comes off what the booking counts as paid/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Record it" }));
    await act(async () => {});
    expect(posts).toEqual([{ venueId: 3, action: "reconcile-dispute", disputeId: 41, outcome: "lost", amountMinor: 500, note: "Stripe shows lost, RM5", token: "a".repeat(32) }]);
    expect(onDone).toHaveBeenCalled();
  });

  it("refuses more than is left before asking the server", async () => {
    role = "manager";
    render(<DisputeReconcile venueId={3} dispute={review} onDone={() => {}} />);
    await act(async () => {});
    await fillLost("31");
    expect(screen.getByText(/at most RM30/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Record it" })).toBeNull();
    expect(posts).toEqual([]);
  });

  it("says a stale screen's refusal and reloads the case", async () => {
    role = "manager";
    const onDone = vi.fn();
    answer = { ok: false, status: 409, body: { error: "This dispute has changed since you opened it. Reload and check it again.", reason: "stale" } };
    render(<DisputeReconcile venueId={3} dispute={review} onDone={onDone} />);
    await act(async () => {});
    await fillLost("5");
    fireEvent.click(screen.getByRole("button", { name: "Record it" }));
    await act(async () => {});
    expect(screen.getByText(/has changed since you opened it/)).toBeTruthy();
    expect(onDone).toHaveBeenCalled();
  });
});
