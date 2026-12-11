// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import CancelPlace from "../../src/app/class-move/[token]/CancelPlace";
import DeclineOffer from "../../src/components/DeclineOffer";
import { translator } from "../../src/lib/i18n";

/**
 * Two customer actions that give something up for good, asked in the page's own dialog (docs/development/design-system.md):
 * cancelling a moved class place for everything back, and turning down a waiting-list offer. The dialog says the
 * consequence; *Not now* sends nothing; confirming sends exactly the request the button always sent.
 */

const t = translator("en");
let posts: [string, unknown][] = [];
beforeEach(() => {
  posts = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") posts.push([url, JSON.parse(init.body ?? "{}")]);
      return { ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => ({ ok: true }), text: async () => "{\"ok\":true}" };
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

async function click(el: HTMLElement) {
  fireEvent.click(el);
  await act(async () => {});
}

describe("money and places given up in the page's own dialog", () => {
  it("cancels a moved class place only once confirmed, saying what goes back and that it is final", async () => {
    render(<CancelPlace token="tok-1" bookingId={77} state="open" until="Friday 6pm" />);
    await click(screen.getByRole("button", { name: t("clsa.page.cancel") }));
    let dialog = screen.getByRole("dialog", { name: t("clsa.page.confirmTitle") });
    expect(dialog.textContent).toContain(t("clsa.page.confirm"));
    await click(within(dialog).getByRole("button", { name: t("dlg.notNow") }));
    expect(posts).toEqual([]);
    expect(screen.queryByRole("dialog")).toBeNull();

    await click(screen.getByRole("button", { name: t("clsa.page.cancel") }));
    dialog = screen.getByRole("dialog", { name: t("clsa.page.confirmTitle") });
    await click(within(dialog).getByRole("button", { name: t("clsa.page.cancel") }));
    expect(posts).toEqual([["/api/class-moves/cancel", { token: "tok-1", bookingId: 77 }]]);
    expect(document.body.textContent).toContain(t("clsa.page.done"));
  });

  it("turns down a waiting-list offer only once confirmed, saying the place goes to the next person", async () => {
    const onDeclined = vi.fn();
    render(<DeclineOffer token="offer-9" onDeclined={onDeclined} />);
    await click(screen.getByRole("button", { name: t("q8b.wl.decline") }));
    let dialog = screen.getByRole("dialog", { name: t("q8b.wl.declineTitle") });
    expect(dialog.textContent).toContain("It goes to the next person waiting, and you leave the list.");
    await click(within(dialog).getByRole("button", { name: t("dlg.notNow") }));
    expect(posts).toEqual([]);
    expect(onDeclined).not.toHaveBeenCalled();

    await click(screen.getByRole("button", { name: t("q8b.wl.decline") }));
    dialog = screen.getByRole("dialog", { name: t("q8b.wl.declineTitle") });
    await click(within(dialog).getByRole("button", { name: t("q8b.wl.decline") }));
    expect(posts).toEqual([["/api/waitlist/leave", { offerToken: "offer-9" }]]);
    expect(onDeclined).toHaveBeenCalledOnce();
  });
});
