// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SectionNav, useAccountSection, useHashTarget } from "../../src/app/account/sections";
import { translator } from "../../src/lib/i18n";

/**
 * The account page's menu chooses which part is shown (one at a time). Choosing one must leave the page where it is:
 * as plain links to a place on the page, every tap jumped to that part's heading, which on a phone scrolled the menu
 * itself off the screen. A link to a place inside a part (`#money-history`) is still brought into view.
 */

const t = translator("en");
const sections = [
  { id: "coming-up", label: "Coming up" },
  { id: "money", label: "Money" },
];

function Hub() {
  const active = useAccountSection();
  useHashTarget(active);
  return (
    <>
      <SectionNav t={t} sections={sections} active={active} />
      <section id="coming-up" hidden={active !== "coming-up" && active !== "overview"} data-testid="part-coming-up">Coming up</section>
      <section id="money" hidden={active !== "money"} data-testid="part-money">
        <p id="money-history">History</p>
      </section>
    </>
  );
}

let scrolled: Element[];
beforeEach(() => {
  scrolled = [];
  window.history.replaceState(null, "", "/account");
  Element.prototype.scrollIntoView = vi.fn(function (this: Element) { scrolled.push(this); });
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(() => cleanup());

describe("the account page's menu", () => {
  it("shows the part chosen, keeps it in the address, and scrolls nothing", async () => {
    render(<Hub />);
    await act(async () => void fireEvent.click(screen.getByRole("link", { name: "Money" })));
    expect(window.location.hash).toBe("#money");
    expect(screen.getByTestId("part-money").hidden).toBe(false);
    expect(screen.getByTestId("part-coming-up").hidden).toBe(true);
    expect(screen.getByRole("link", { name: "Money" }).getAttribute("aria-current")).toBe("location");
    expect(scrolled).toEqual([]);
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it("Back returns to the part before, still without scrolling", async () => {
    render(<Hub />);
    await act(async () => void fireEvent.click(screen.getByRole("link", { name: "Coming up" })));
    await act(async () => void fireEvent.click(screen.getByRole("link", { name: "Money" })));
    await act(async () => {
      window.history.back();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(window.location.hash).toBe("#coming-up");
    expect(screen.getByTestId("part-coming-up").hidden).toBe(false);
    expect(scrolled).toEqual([]);
  });

  it("a link to a place inside a part still brings that place into view", async () => {
    render(<Hub />);
    await act(async () => {
      window.history.pushState(null, "", "#money-history");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(screen.getByTestId("part-money").hidden).toBe(false);
    expect(scrolled.map((el) => el.id)).toContain("money-history");
  });

  it("leaves a click that opens a new tab to the browser", async () => {
    render(<Hub />);
    let left = false;
    await act(async () => { left = fireEvent.click(screen.getByRole("link", { name: "Money" }), { ctrlKey: true }); });
    // Not prevented: the browser opens it as it would any link.
    expect(left).toBe(true);
    expect(screen.getByTestId("part-money").hidden).toBe(true);
  });
});
