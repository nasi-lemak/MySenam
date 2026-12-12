// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { WhoOwesYou } from "../../src/components/WhoOwesYou";
import type { ShareListState, ShareListView } from "../../src/lib/share-lists";

/**
 * Who owes you on the account page (components/WhoOwesYou.tsx): the booker's own list, said to be theirs alone and not
 * the venue's record; split equally or adjusted; a share marked received is fixed until undone; a cancellation or a new
 * price is said, and the new amount taken only when the booker presses for it; put aside on an open game
 * (docs/features/payments-and-credit.md#who-owes-you-your-own-list).
 */

let calls: { url: string; method: string; body: unknown }[];
let reply: { status: number; body: unknown };

beforeEach(() => {
  calls = [];
  reply = { status: 200, body: { list: null } };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return { ok: reply.status < 300, status: reply.status, json: async () => reply.body, text: async () => JSON.stringify(reply.body) };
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

function view(over: Partial<ShareListView> = {}): ShareListView {
  return {
    bookingId: 7,
    basis: 80,
    entries: [
      { id: 1, name: "Aina", amount: 20, received: true, receivedAt: "2026-12-12T10:00:00.000Z" },
      { id: 2, name: "Ben", amount: 20, received: false, receivedAt: null },
      { id: 3, name: "Chong", amount: 20, received: false, receivedAt: null },
    ],
    toCollect: 40,
    received: 20,
    yours: 20,
    changed: { cancelled: false, amountNow: null },
    paidThroughSplit: 0,
    aside: null,
    ...over,
  };
}
const state = (list: ShareListView | null, over: Partial<ShareListState> = {}): ShareListState => ({ list, may: list === null, paid: 80, paidThroughSplit: 0, ...over });

describe("a new list", () => {
  it("says it is the booker's own and not the venue's record, and splits equally among the friends added", async () => {
    reply = { status: 200, body: { list: view({ entries: [], toCollect: 0, received: 0, yours: 80 }) } };
    render(<WhoOwesYou bookingId={7} initial={state(null)} />);
    expect(screen.getByText("Friends owe you a share? Keep a list")).toBeTruthy();
    expect(screen.getByTestId("who-owes-private").textContent).toContain("only you see it");
    expect(screen.getByTestId("who-owes-private").textContent).toContain("The venue's receipts and refunds are your payment record.");
    expect(screen.getByText("Your list shares out RM80, what this booking cost you.")).toBeTruthy();
    // One friend to start, at half: the booker and them.
    expect((screen.getByLabelText("Share for friend 1") as HTMLInputElement).value).toBe("40.00");
    fireEvent.click(screen.getByText("Add a friend"));
    fireEvent.click(screen.getByText("Add a friend"));
    fireEvent.change(screen.getByLabelText("Friend 1: name or nickname"), { target: { value: "Aina" } });
    fireEvent.change(screen.getByLabelText("Friend 2: name or nickname"), { target: { value: "Ben" } });
    fireEvent.change(screen.getByLabelText("Friend 3: name or nickname"), { target: { value: "Chong" } });
    fireEvent.click(screen.getByText("Split equally"));
    expect(screen.getByTestId("who-owes-sums").textContent).toContain("Still to collect: RM60");
    expect(screen.getByTestId("who-owes-sums").textContent).toContain("Your own part: RM20");
    // No mark before it is saved: nothing is received of a line not on the list yet.
    expect(screen.queryByText("Mark received")).toBeNull();
    fireEvent.click(screen.getByText("Save list"));
    await settle();
    expect(calls).toEqual([
      {
        url: "/api/my/who-owes/7",
        method: "PUT",
        body: {
          entries: [
            { name: "Aina", amount: 20 },
            { name: "Ben", amount: 20 },
            { name: "Chong", amount: 20 },
          ],
        },
      },
    ]);
  });

  it("says a refusal in the page's words, the list kept as typed", async () => {
    reply = { status: 400, body: { error: "Names only, please: leave out phone numbers and email addresses.", code: "SHARE_LIST_CONTACT" } };
    render(<WhoOwesYou bookingId={7} initial={state(null)} />);
    fireEvent.change(screen.getByLabelText("Friend 1: name or nickname"), { target: { value: "Aina 0123456789" } });
    fireEvent.click(screen.getByText("Save list"));
    await settle();
    expect(screen.getByRole("alert").textContent).toBe("Names only, please: leave out phone numbers and email addresses.");
    expect((screen.getByLabelText("Friend 1: name or nickname") as HTMLInputElement).value).toBe("Aina 0123456789");
  });
});

describe("a list kept", () => {
  it("shows what is still to collect, a received share fixed with Undo, and marks another received", async () => {
    render(<WhoOwesYou bookingId={7} initial={state(view())} />);
    expect(screen.getByText("Who owes you: RM40 still to collect")).toBeTruthy();
    const lines = screen.getAllByTestId("who-owes-line");
    // Aina's is received: no field to change it, the mark, and Undo.
    expect(within(lines[0]).queryByRole("textbox")).toBeNull();
    expect(within(lines[0]).getByText("Received")).toBeTruthy();
    expect(within(lines[1]).getByLabelText("Friend 2: name or nickname")).toBeTruthy();
    reply = { status: 200, body: { list: view({ toCollect: 20, received: 40, entries: view().entries.map((e) => (e.id === 2 ? { ...e, received: true } : e)) }) } };
    fireEvent.click(screen.getByLabelText("Mark Ben's share received"));
    await settle();
    expect(calls.at(-1)).toEqual({ url: "/api/my/who-owes/7", method: "PATCH", body: { entryId: 2, received: true } });
    expect(screen.getByText("Who owes you: RM20 still to collect")).toBeTruthy();
    reply = { status: 200, body: { list: view() } };
    fireEvent.click(screen.getByLabelText("Undo: Aina's share not received"));
    await settle();
    expect(calls.at(-1)).toEqual({ url: "/api/my/who-owes/7", method: "PATCH", body: { entryId: 1, received: false } });
  });

  it("waits for changes to be saved before a share is marked received", async () => {
    render(<WhoOwesYou bookingId={7} initial={state(view())} />);
    fireEvent.change(screen.getByLabelText("Share for friend 2"), { target: { value: "15" } });
    expect((screen.getByLabelText("Mark Ben's share received") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Save your changes before marking a share received.")).toBeTruthy();
  });

  it("tells the booker a cancelled booking may need the list updated, nothing received changed", () => {
    render(<WhoOwesYou bookingId={7} initial={state(view({ changed: { cancelled: true, amountNow: null } }))} />);
    expect(screen.getByTestId("who-owes-cancelled").textContent).toContain("This booking was cancelled, so your list may need updating.");
    expect(screen.getByTestId("who-owes-cancelled").textContent).toContain("shares you marked received have not changed");
  });

  it("says a new price, and takes it only when the booker asks", async () => {
    render(<WhoOwesYou bookingId={7} initial={state(view({ changed: { cancelled: false, amountNow: 100 } }))} />);
    expect(screen.getByTestId("who-owes-price").textContent).toContain("This booking now costs you RM100, not RM80");
    expect(calls).toEqual([]);
    reply = { status: 200, body: { list: view({ basis: 100, yours: 40 }) } };
    fireEvent.click(screen.getByText("Share out RM100 instead"));
    await settle();
    expect(calls).toEqual([{ url: "/api/my/who-owes/7", method: "PATCH", body: { useAmount: 100 } }]);
  });

  it("says friends who paid through Split the cost apart", () => {
    render(<WhoOwesYou bookingId={7} initial={state(view({ basis: 60 }), { paidThroughSplit: 20 })} />);
    expect(screen.getByText(/Friends who paid through Split the cost paid the venue themselves \(RM20, on their own receipts\) and are not on this list\./)).toBeTruthy();
  });

  it("is put aside on an open game: shown, nothing to change", () => {
    render(<WhoOwesYou bookingId={7} initial={state(view({ aside: "game" }))} />);
    expect(screen.getByText("Your list is put aside, unchanged, while this booking is an open game or looking for an opponent.")).toBeTruthy();
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.queryByText("Save list")).toBeNull();
    expect(screen.queryByText("Undo")).toBeNull();
  });
});
