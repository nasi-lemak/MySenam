// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
// Signing in has its own tests; here it is only in the way.
vi.mock("@/components/AuthNav", () => ({ default: () => null }));
const { signedInUser, signOut } = vi.hoisted(() => ({ signedInUser: vi.fn(), signOut: vi.fn() }));
// tests/setup-dom.ts forgets the signed-in user after each test, so the mock offers that too.
vi.mock("@/components/signed-in", () => ({ signedInUser, signOut, forgetSignedInUser: () => {} }));

import SiteNav, { currentNav } from "../../src/components/SiteNav";
import { LanguageProvider } from "../../src/components/Language";

/** The site's navigation offers *Classes* when told to: always on MySenam's own site, elsewhere only while there is a class to find (ADR 0095). */

// A visitor nobody has signed in as, unless a test says otherwise.
beforeEach(() => signedInUser.mockResolvedValue(null));

afterEach(() => {
  cleanup();
  pathname = "/";
  signedInUser.mockReset();
  signOut.mockReset();
});

describe("signing out from the phone's menu", () => {
  const ali = { id: 1, name: "Ali Hassan", email: "ali@example.test", phone: "0123334444" };

  it("signed in, the menu offers the account and signing out, which ends the session", async () => {
    signedInUser.mockResolvedValue(ali);
    pathname = "/search";
    render(<LanguageProvider locale="en"><SiteNav /></LanguageProvider>);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Menu" })));
    await waitFor(() => expect(screen.getByTestId("menu-account")).toBeTruthy());
    expect(screen.getAllByRole("link", { name: "Your account" }).map((a) => a.getAttribute("href"))).toContain("/account");
    await act(async () => void fireEvent.click(screen.getByTestId("menu-sign-out")));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("signed out, the menu offers neither", async () => {
    render(<LanguageProvider locale="ms"><SiteNav /></LanguageProvider>);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Menu" })));
    await act(async () => {});
    expect(screen.queryByTestId("menu-account")).toBeNull();
    expect(screen.queryByRole("button", { name: "Log keluar" })).toBeNull();
  });
});

const classesLinks = () => screen.queryAllByRole("link", { name: "Classes" });

describe("the site's navigation", () => {
  it("offers Classes, on a wide screen and in the phone's menu, while there are classes", async () => {
    render(
      <LanguageProvider locale="en">
        <SiteNav classes />
      </LanguageProvider>
    );
    expect(classesLinks().map((a) => a.getAttribute("href"))).toEqual(["/classes"]);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Menu" })));
    expect(classesLinks()).toHaveLength(2);
  });

  it("leaves Classes out when there is none to find, and keeps the rest", async () => {
    render(
      <LanguageProvider locale="en">
        <SiteNav classes={false} />
      </LanguageProvider>
    );
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Menu" })));
    expect(classesLinks()).toEqual([]);
    expect(screen.getAllByRole("link", { name: "Play" })).toHaveLength(2);
  });
});

describe("venue acquisition navigation", () => {
  const venueLinks = () => screen.queryAllByRole("link").filter((a) => ["/for-venues", "/list-your-venue"].includes(a.getAttribute("href") ?? ""));
  const show = (listVenue = true) => <LanguageProvider locale="en"><SiteNav listVenue={listVenue} /></LanguageProvider>;

  it("offers both business links to confirmed guests on desktop and mobile", async () => {
    signedInUser.mockResolvedValue(null);
    render(show());
    await waitFor(() => expect(venueLinks()).toHaveLength(2));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Menu" })));
    expect(venueLinks()).toHaveLength(4);
  });

  it("hides business links for signed-in players without changing discovery", async () => {
    signedInUser.mockResolvedValue({ id: 1, name: "Player" });
    await act(async () => void render(show()));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Menu" })));
    expect(venueLinks()).toHaveLength(0);
    expect(screen.getAllByRole("link", { name: "Play" })).toHaveLength(2);
  });

  it("hides links while the next route's session is pending and after sign-in", async () => {
    signedInUser.mockResolvedValueOnce(null);
    const view = render(show());
    await waitFor(() => expect(venueLinks()).toHaveLength(2));
    let finish!: (user: { id: number; name: string }) => void;
    signedInUser.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    pathname = "/search";
    view.rerender(show());
    expect(venueLinks()).toHaveLength(0);
    await act(async () => finish({ id: 1, name: "Player" }));
    expect(venueLinks()).toHaveLength(0);
  });

  it("keeps acquisition hidden when lookup fails or marketplace acquisition is disabled", async () => {
    signedInUser.mockRejectedValue(new Error("offline"));
    const view = render(show());
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Menu" })));
    expect(venueLinks()).toHaveLength(0);
    signedInUser.mockResolvedValue(null);
    pathname = "/search";
    view.rerender(show(false));
    expect(venueLinks()).toHaveLength(0);
  });
});

describe("where you are", () => {
  it("is Play on every page of playing with others, and the item's own section elsewhere", () => {
    for (const p of ["/play", "/games", "/games/groups", "/games/groups/7", "/games/preferences", "/tournaments/3", "/leagues", "/team-leagues/2", "/ladders", "/teams", "/teams/5"])
      expect(currentNav(p), p).toBe("/play");
    expect(currentNav("/search")).toBe("/search");
    expect(currentNav("/classes/12")).toBe("/classes");
    expect(currentNav("/my-booking")).toBe("/my-booking");
    for (const p of ["/", "/account", "/playground", "/gamesx", "/venue/1", "/messages"]) expect(currentNav(p), p).toBeNull();
  });

  it("marks the current item for a screen reader and underlines it, on a wide screen and in the phone's menu", async () => {
    pathname = "/games/groups";
    render(
      <LanguageProvider locale="en">
        <SiteNav classes />
      </LanguageProvider>
    );
    const play = () => screen.getAllByRole("link", { name: "Play" });
    expect(play().map((a) => a.getAttribute("aria-current"))).toEqual(["page"]);
    expect(play()[0].className).toContain("underline");
    expect(screen.getAllByRole("link", { name: "Book" }).every((a) => !a.hasAttribute("aria-current"))).toBe(true);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Menu" })));
    expect(play().map((a) => a.getAttribute("aria-current"))).toEqual(["page", "page"]);
    expect(screen.getAllByRole("link", { name: "Classes" }).every((a) => !a.hasAttribute("aria-current"))).toBe(true);
  });

  it("marks Book on search; on a phone it is in the menu and on the bottom bar, not a second time in the header's row", async () => {
    pathname = "/search";
    render(
      <LanguageProvider locale="en">
        <SiteNav classes />
      </LanguageProvider>
    );
    // The wide screen's row only, until the menu is opened: the phone's row is signing in and the menu.
    expect(screen.getAllByRole("link", { name: "Book" }).map((a) => a.getAttribute("aria-current"))).toEqual(["page"]);
    expect(screen.getAllByRole("link", { name: "Book" })[0].closest(".lg\\:hidden")).toBeNull();
    expect(screen.getAllByRole("link", { name: "Play" }).every((a) => !a.hasAttribute("aria-current"))).toBe(true);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Menu" })));
    expect(screen.getAllByRole("link", { name: "Book" }).map((a) => a.getAttribute("aria-current"))).toEqual(["page", "page"]);
  });

  it("lets the phone's row wrap, so at twice the text size signing in and the menu stay on the screen", () => {
    pathname = "/";
    render(
      <LanguageProvider locale="en">
        <SiteNav classes />
      </LanguageProvider>
    );
    const row = screen.getByRole("button", { name: "Menu" }).parentElement!;
    expect(row.className).toMatch(/(^| )flex-wrap( |$)/);
    expect(row.closest("nav")!.className).toMatch(/(^| )flex-wrap( |$)/);
  });
});
