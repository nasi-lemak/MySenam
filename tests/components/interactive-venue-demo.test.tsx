// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import InteractiveVenueDemo from "../../src/components/fit/InteractiveVenueDemo";
import { demoText } from "../../src/components/fit/venue-demo-text";
import { demoReducer, demoTotals, initialSlots } from "../../src/lib/venue-demo";

afterEach(cleanup);
const text = demoText("en");
const card = () => within(screen.getByRole("article", { name: "Court 1 · 10:00–11:00" }));

describe("browser-only sample venue", () => {
  it("connects the offer, booking, counter payment, arrival and manager's figures, then resets", () => {
    render(<InteractiveVenueDemo text={text} currency="RM" />);
    fireEvent.click(screen.getByRole("button", { name: "Manager" }));
    expect(screen.getByText("3/6")).toBeTruthy();
    expect(screen.getByText("RM120.00")).toBeTruthy();
    fireEvent.click(card().getByRole("button", { name: /Apply sample/ }));
    expect(card().getByText("RM32.00")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Customer" }));
    fireEvent.click(card().getByRole("button", { name: /Book sample/ }));
    expect(card().getByText("Unpaid booking")).toBeTruthy();
    expect(card().queryByRole("button")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Front desk" }));
    fireEvent.click(card().getByRole("button", { name: /Record sample/ }));
    fireEvent.click(card().getByRole("button", { name: /Check in sample/ }));
    expect(card().getByText("Checked in")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Manager" }));
    expect(screen.getByText("4/6")).toBeTruthy();
    expect(screen.getByText("RM152.00")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reset sample venue" }));
    expect(card().getByText("Available")).toBeTruthy();
    expect(card().queryByText("RM32.00")).toBeNull();
    expect(card().getByText("RM40.00")).toBeTruthy();
  });

  it("rejects invalid transitions and counts only paid sample bookings", () => {
    const initial = initialSlots();
    expect(demoReducer(initial, { type: "pay", id: 1 })).toEqual(initial);
    expect(demoReducer(initial, { type: "arrive", id: 2 })).toEqual(initial);
    expect(demoReducer(initial, { type: "offer", id: 3 })).toEqual(initial);
    expect(demoReducer(initial, { type: "book", id: 3 })).toEqual(initial);
    expect(demoReducer(initial, { type: "offer", id: 2 })).toEqual(initial);
    const booked = demoReducer(initial, { type: "book", id: 1 });
    expect(demoReducer(booked, { type: "offer", id: 1 })).toEqual(booked);
    expect(demoReducer(booked, { type: "book", id: 1 })).toEqual(booked);
    expect(demoTotals(booked)).toEqual({ booked: 4, capacity: 6, paid: 120, arrived: 1 });
    expect(initialSlots()).toEqual(initial);
  });

  it("has independent instances, complete local copy and regional currency", () => {
    const first = render(<InteractiveVenueDemo text={text} currency="S$" />);
    fireEvent.click(within(first.container).getAllByRole("button", { name: /Book sample/ })[0]);
    const second = render(<InteractiveVenueDemo text={text} currency="S$" />);
    expect(within(second.container).getAllByRole("button", { name: /Book sample/ })).toHaveLength(3);
    expect(within(second.container).getAllByText("S$40.00").length).toBeGreaterThan(0);
    for (const locale of ["en", "ms", "zh", "ta"] as const) {
      expect(Object.keys(demoText(locale))).toEqual(Object.keys(text));
      expect(Object.values(demoText(locale)).every(Boolean)).toBe(true);
    }
  });
});
