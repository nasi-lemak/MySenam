// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { CancelPolicyEditor } from "../../src/components/admin/CancelPolicyEditor";

/**
 * B320 (the journey walk of 19 December 2026): a Malaysian venue's cancellation settings offered "Refund it straight away,
 * through Stripe" beside a note saying Billplz cannot refund automatically. The choice is offered only through a gateway the
 * venue can use that refunds on its own (`GET /api/admin/cancel-policy` `refunds`), and the note names those that cannot.
 */
const POLICY = { lateKeep: null, giveBack: false, strikeLimit: null, strikeDays: 30, onlineRefunds: "staff", refundWithinDays: 7 };

function answer(refunds: { through: string[]; byHand: string[] }, policy: Record<string, unknown> = POLICY) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => (String(url).startsWith("/api/admin/cancel-policy") ? { policy, refunds } : {}),
    }))
  );
}
const options = () => [...(screen.getByLabelText("Online refunds") as HTMLSelectElement).options].map((o) => o.textContent);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("how money paid online goes back", () => {
  it("offers no automatic refund where the only gateway is Billplz, and says Billplz leaves it to staff", async () => {
    answer({ through: [], byHand: ["Billplz"] });
    await act(async () => void render(<CancelPolicyEditor venueId={7} />));
    expect(options()).toEqual(["Staff refund it (listed under refunds owed)", "Give it back as credit here"]);
    expect(options().join(" ")).not.toMatch(/Stripe/);
    expect(screen.getByTestId("refund-note").textContent).toMatch(/Billplz has no way to refund automatically/);
  });

  it("offers it through the gateway that refunds, and says nothing of Billplz where it is not one the venue can use", async () => {
    answer({ through: ["Stripe"], byHand: [] });
    await act(async () => void render(<CancelPolicyEditor venueId={7} />));
    expect(options()).toContain("Refund it straight away, through Stripe");
    expect(screen.getByTestId("refund-note").textContent).not.toMatch(/Billplz/);
  });

  it("keeps a choice saved before, said for what it is, where no gateway here can refund", async () => {
    answer({ through: [], byHand: ["Billplz"] }, { ...POLICY, onlineRefunds: "gateway" });
    await act(async () => void render(<CancelPolicyEditor venueId={7} />));
    expect((screen.getByLabelText("Online refunds") as HTMLSelectElement).value).toBe("gateway");
    expect(options()).toContain("Refund it straight away (no payment service here can: staff refund it)");
  });
});
