// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { SplitCost, SplitPay } from "../../src/components/SplitCost";
import { LevelHint } from "../../src/components/LevelHint";
import { LanguageProvider } from "../../src/components/Language";

/**
 * The booker's side of a split (components/SplitCost.tsx): a split made before comes back with its link and who has
 * paid each share, by the name the friend gave, or not yet; as many ways as the activity's game takes. A friend paying
 * is told the booker sees the name they give, not their number or email
 * (docs/features/payments-and-credit.md#splitting-the-cost-with-friends).
 */

let replies: Record<string, { status?: number; body: unknown }>;
let calls: { url: string; body: unknown }[];

beforeEach(() => {
  calls = [];
  replies = { "/api/bookings/split/shares": { body: { split: null } } };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const reply = replies[url] ?? { status: 404, body: {} };
      const status = reply.status ?? 200;
      return { ok: status < 300, status, json: async () => reply.body, text: async () => JSON.stringify(reply.body) };
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settle = async () => {
  for (let i = 0; i < 3; i++) await act(async () => {});
};
const props = { code: "MS-SPLIT1", phone: "0123456789", total: 40, venueName: "Arena", date: "2026-12-01" };
const ways = () => [...(screen.getByLabelText("Ways, you included") as HTMLSelectElement).options].map((o) => Number(o.value));

describe("the booker's split", () => {
  it("shows nothing while an opposing team pays half: no ways to choose, no link for friends (B87)", async () => {
    replies["/api/bookings/split/shares"] = { body: { split: null, waits: "opponent" } };
    const { container } = render(<SplitCost {...props} sport="futsal" />);
    await settle();
    expect(container.textContent).toBe("");
    expect(screen.queryByLabelText("Ways, you included")).toBeNull();
    expect(screen.queryByText("Get a link for friends")).toBeNull();
  });

  it("shows a split made before: the link, and each share paid by the name given or not yet paid", async () => {
    replies["/api/bookings/split/shares"] = {
      body: {
        split: { parts: 4, share: 10, paid: 2 },
        url: "https://book.example.my/split/abcdefghijklmnopqr",
        shares: [{ paid: true, name: "Aina Rahman" }, { paid: true, name: null }, { paid: false }],
      },
    };
    render(<SplitCost {...props} sport="badminton" />);
    await settle();
    expect(calls[0]).toEqual({ url: "/api/bookings/split/shares", body: { code: "MS-SPLIT1", phone: "0123456789" } });
    expect(screen.getByText("https://book.example.my/split/abcdefghijklmnopqr")).toBeTruthy();
    expect((screen.getByLabelText("Ways, you included") as HTMLSelectElement).value).toBe("4");
    expect(screen.getByText("2 of 3 friends' shares paid.")).toBeTruthy();
    const list = screen.getByTestId("split-shares");
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Share 1: paid by Aina Rahman",
      "Share 2: paid",
      "Share 3: not paid yet",
    ]);
  });

  it("shows no link or shares until it is split, then the shares the split comes back with", async () => {
    replies["/api/bookings/split"] = {
      body: { split: { parts: 2, share: 20, paid: 0 }, url: "https://book.example.my/split/zyxwvutsrqponmlkji", shares: [{ paid: false }] },
    };
    render(<SplitCost {...props} sport="badminton" />);
    await settle();
    expect(screen.queryByTestId("split-shares")).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Get a link for friends" })));
    await settle();
    expect(within(screen.getByTestId("split-shares")).getByText("Share 1: not paid yet")).toBeTruthy();
  });

  it("offers ten ways for a racket sport, and as many as a team sport's game takes", async () => {
    render(<SplitCost {...props} sport="badminton" />);
    await settle();
    expect(ways().at(-1)).toBe(10);
    cleanup();
    render(<SplitCost {...props} sport="futsal" />);
    await settle();
    expect(ways()).toEqual(Array.from({ length: 13 }, (_, i) => i + 2));
    cleanup();
    render(<SplitCost {...props} sport="football" />);
    await settle();
    expect(ways().at(-1)).toBe(22);
  });

  it("still offers splitting when the earlier split cannot be read", async () => {
    replies["/api/bookings/split/shares"] = { status: 429, body: { error: "Too many tries." } };
    render(<SplitCost {...props} />);
    await settle();
    expect(screen.getByRole("button", { name: "Get a link for friends" })).toBeTruthy();
    expect(screen.queryByText("Too many tries.")).toBeNull();
  });
});

describe("a friend paying a share", () => {
  it("is told the booker sees the name they give, not their number or email", () => {
    render(<SplitPay token="abcdefghijklmnopqr" />);
    expect(screen.getByText("Whoever sent you this link sees the name you give here, not your number or email.")).toBeTruthy();
  });

  it("sees each field's label in sight, not only as a placeholder that goes once typed in", () => {
    const { container } = render(<SplitPay token="abcdefghijklmnopqr" />);
    for (const [label, type] of [["Name", "text"], ["Phone", "tel"], ["Email (optional)", "email"]] as const) {
      const input = screen.getByLabelText(label) as HTMLInputElement;
      expect(input.closest("label")?.textContent).toContain(label);
      expect(input.type).toBe(type);
      expect(input.getAttribute("aria-label")).toBeNull();
    }
    expect(container.querySelectorAll("input[aria-label]")).toHaveLength(0);
  });

  it("is told why a share cannot be paid in their own language, by the refusal's code", async () => {
    replies["/api/split/abcdefghijklmnopqr/pay"] = { status: 409, body: { error: "Every share is paid already.", code: "SPLIT_FULL" } };
    render(
      <LanguageProvider locale="ms">
        <SplitPay token="abcdefghijklmnopqr" />
      </LanguageProvider>
    );
    fireEvent.change(screen.getByLabelText("Nama"), { target: { value: "Siti Aminah" } });
    fireEvent.change(screen.getByLabelText("Telefon"), { target: { value: "0123334444" } });
    await act(async () => void fireEvent.submit(screen.getByRole("button", { name: "Bayar bahagian saya" }).closest("form")!));
    await settle();
    expect(screen.getByTestId("split-pay-error").textContent).toBe("Semua bahagian sudah dibayar.");
  });

  it("refused with no reason given, is told the payment page could not be opened, never a blank", async () => {
    replies["/api/split/abcdefghijklmnopqr/pay"] = { status: 409, body: {} };
    render(<SplitPay token="abcdefghijklmnopqr" />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Siti Aminah" } });
    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "0123334444" } });
    await act(async () => void fireEvent.submit(screen.getByRole("button", { name: "Pay my share" }).closest("form")!));
    await settle();
    expect(screen.getByTestId("split-pay-error").textContent).toBe("The payment page could not be opened.");
  });
});

describe("what a level means", () => {
  it("is said in the sport's words, and not at all with no level chosen", () => {
    const { rerender } = render(<LevelHint level="beginner" sport="badminton" />);
    expect(screen.getByTestId("level-hint").textContent).toBe("First time, or still learning to rally and keep score");
    rerender(<LevelHint level="intermediate" sport="futsal" />);
    expect(screen.getByTestId("level-hint").textContent).toBe("Knows the game and plays casually now and then");
    rerender(<LevelHint level="advanced" sport="climbing" />);
    expect(screen.getByTestId("level-hint").textContent).toBe("Does it often, and confidently");
    rerender(<LevelHint level="" sport="badminton" />);
    expect(screen.queryByTestId("level-hint")).toBeNull();
  });
});
