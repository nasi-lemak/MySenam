// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import axe from "axe-core";

import { ScrollRegion } from "../../src/components/ui/ScrollRegion";

/**
 * The box a wide table or code sample scrolls in (B187; docs/development/design-system.md#tables-that-scroll): a
 * keyboard stop with a name only while there is something to scroll to, the table inside left as it is.
 *
 * jsdom draws nothing, so the sizes the browser would measure are given here: each element's scroll and client
 * widths come from `sizes`, and `ResizeObserver` is a stand-in the test fires as a browser would on a change of size.
 */
const sizes = new WeakMap<Element, { scrollWidth: number; clientWidth: number; scrollHeight?: number; clientHeight?: number }>();
let observers: { fire: () => void; watched: Set<Element> }[] = [];
const proto = HTMLElement.prototype;
const saved = (["scrollWidth", "clientWidth", "scrollHeight", "clientHeight"] as const).map((k) => [k, Object.getOwnPropertyDescriptor(Element.prototype, k)] as const);

beforeEach(() => {
  observers = [];
  for (const k of ["scrollWidth", "clientWidth", "scrollHeight", "clientHeight"] as const)
    Object.defineProperty(proto, k, { configurable: true, get(this: Element) { return sizes.get(this)?.[k] ?? 0; } });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      watched = new Set<Element>();
      constructor(private cb: () => void) {
        observers.push({ fire: () => this.cb(), watched: this.watched });
      }
      observe(el: Element) { this.watched.add(el); }
      unobserve(el: Element) { this.watched.delete(el); }
      disconnect() { this.watched.clear(); }
    }
  );
});
afterEach(() => {
  for (const k of ["scrollWidth", "clientWidth", "scrollHeight", "clientHeight"] as const) delete (proto as unknown as Record<string, unknown>)[k];
  for (const [k, d] of saved) if (d) Object.defineProperty(Element.prototype, k, d);
  vi.unstubAllGlobals();
});

function Wide() {
  return (
    <ScrollRegion label="Passes sold" className="rounded-xl border" data-testid="box">
      <table>
        <caption>Passes sold</caption>
        <thead>
          <tr><th scope="col">Code</th><th scope="col">Pass</th></tr>
        </thead>
        <tbody>
          <tr><td>P-1</td><td>Ten visits</td></tr>
        </tbody>
      </table>
    </ScrollRegion>
  );
}

/** Gives the box a size, then lets the browser say it changed. */
function resize(box: Element, scrollWidth: number, clientWidth: number) {
  sizes.set(box, { scrollWidth, clientWidth });
  act(() => observers.forEach((o) => o.watched.has(box) && o.fire()));
}

describe("a scrolling box", () => {
  it("is no keyboard stop and no landmark while its table fits", () => {
    render(<Wide />);
    const box = screen.getByTestId("box");
    resize(box, 600, 600);
    expect(box.hasAttribute("tabindex")).toBe(false);
    expect(box.hasAttribute("role")).toBe(false);
    expect(box.hasAttribute("aria-label")).toBe(false);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("is a named region the keyboard reaches while its table is wider than it, and stops being one when it fits again", () => {
    render(<Wide />);
    const box = screen.getByTestId("box");
    resize(box, 980, 358);
    expect(box.getAttribute("tabindex")).toBe("0");
    expect(screen.getByRole("region", { name: "Passes sold" })).toBe(box);
    // Focus lands on the box itself, from where the arrow keys scroll it (the browser's own behaviour for a focused scroller).
    act(() => box.focus());
    expect(document.activeElement).toBe(box);
    resize(box, 600, 600);
    expect(box.hasAttribute("tabindex")).toBe(false);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("watches a table drawn after it, and turns into a stop when that table is wider than the box", async () => {
    function Later({ show }: { show: boolean }) {
      return (
        <ScrollRegion label="Staff activity" data-testid="box">
          {show ? <table><tbody><tr><td>Booking made</td></tr></tbody></table> : <p>Loading…</p>}
        </ScrollRegion>
      );
    }
    const { rerender } = render(<Later show={false} />);
    const box = screen.getByTestId("box");
    rerender(<Later show />);
    await act(async () => {});
    const table = box.querySelector("table")!;
    expect(observers.some((o) => o.watched.has(table))).toBe(true);
    // The table's own change of size is what the browser reports; the box is measured then.
    sizes.set(box, { scrollWidth: 980, clientWidth: 358 });
    act(() => observers.forEach((o) => o.watched.has(table) && o.fire()));
    expect(box.getAttribute("tabindex")).toBe("0");
  });

  it("counts a box held to a height that its list is taller than", () => {
    render(
      <ScrollRegion label="Customers to bring across" className="max-h-96 overflow-auto" data-testid="box">
        <table><tbody><tr><td>Line 1</td></tr></tbody></table>
      </ScrollRegion>
    );
    const box = screen.getByTestId("box");
    sizes.set(box, { scrollWidth: 300, clientWidth: 300, scrollHeight: 900, clientHeight: 384 });
    act(() => observers.forEach((o) => o.fire()));
    expect(screen.getByRole("region", { name: "Customers to bring across" }).getAttribute("tabindex")).toBe("0");
  });

  it("wraps the table without changing it: its caption, headings and cells are the table's own", () => {
    render(<Wide />);
    resize(screen.getByTestId("box"), 980, 358);
    const table = screen.getByRole("table", { name: "Passes sold" });
    expect(table.parentElement).toBe(screen.getByTestId("box"));
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Code", "Pass"]);
    expect(screen.getAllByRole("cell").map((c) => c.textContent)).toEqual(["P-1", "Ten visits"]);
  });

  it("shows the design system's focus ring, and keeps the classes it was given", () => {
    render(<Wide />);
    const box = screen.getByTestId("box");
    for (const c of ["overflow-x-auto", "focus-visible:outline-2", "focus-visible:outline-offset-2", "focus-visible:outline-focus", "rounded-xl", "border"]) expect(box.classList.contains(c)).toBe(true);
  });

  it("holds a code sample as a pre, the same way", () => {
    render(
      <ScrollRegion label="List today's bookings" as="pre" data-testid="box">
        {"curl -H 'Authorization: Bearer …' https://example.test/api/bookings?date=2026-12-15"}
      </ScrollRegion>
    );
    const box = screen.getByTestId("box");
    expect(box.tagName).toBe("PRE");
    resize(box, 700, 320);
    expect(screen.getByRole("region", { name: "List today's bookings" })).toBe(box);
  });
});

describe("axe on a scrolling box", () => {
  // axe's own *scrollable-region-focusable* needs the browser's layout (where the content is drawn), which jsdom does
  // not have: that rule is checked in a browser. Here axe checks the attributes the box takes are valid ARIA.
  it("finds the region's role, name and focus valid once it overflows", async () => {
    const { container } = render(<Wide />);
    resize(screen.getByTestId("box"), 980, 358);
    const result = await axe.run(container, {
      runOnly: { type: "rule", values: ["aria-allowed-attr", "aria-allowed-role", "aria-prohibited-attr", "aria-valid-attr-value", "landmark-unique"] },
    });
    expect(result.violations.map((v) => v.id)).toEqual([]);
    // The box, now carrying role, name and tabindex, is among what the attribute rules looked at.
    expect(result.passes.find((p) => p.id === "aria-allowed-attr")?.nodes.some((n) => container.querySelector(String(n.target[0])) === screen.getByTestId("box"))).toBe(true);
  });
});
