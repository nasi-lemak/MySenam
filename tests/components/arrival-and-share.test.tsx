// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { GettingHere } from "../../src/components/GettingHere";
import { ShareSearch } from "../../src/components/ShareSearch";
import { translator } from "../../src/lib/i18n";

afterEach(cleanup);

it("offers separate links to the venue and recommended parking", () => {
  render(<GettingHere t={translator("en")} venue={{
    name: "Sports Hall", address: "1 Jalan Satu", lat: 3.11, lng: 101.62,
    arrival: { note: "Take the lift to level two.", points: [
      { kind: "parking", name: "Car Park B", note: "RM3 after 6 pm", lat: 3.12, lng: 101.63 },
      { kind: "entrance", name: "North entrance", note: "Opposite the lift.", lat: null, lng: null },
    ] },
  }} />);
  fireEvent.click(screen.getByText("Getting here"));
  const venue = screen.getByRole("link", { name: "Google Maps · Sports Hall" }) as HTMLAnchorElement;
  const parking = screen.getByRole("link", { name: "Google Maps · Car Park B" }) as HTMLAnchorElement;
  expect(new URL(venue.href).searchParams.get("destination")).toBe("3.11,101.62");
  expect(new URL(parking.href).searchParams.get("destination")).toBe("3.12,101.63");
  expect(screen.getByText("RM3 after 6 pm")).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Google Maps · North entrance" })).toBeNull();
  // The first links are said to lead to the venue itself, apart from the car park and entrance listed under them.
  expect(screen.getByText("Directions to the venue")).toBeTruthy();
});

it("does not caption the venue's links when nothing else is listed", () => {
  render(<GettingHere t={translator("en")} venue={{ name: "Sports Hall", address: "1 Jalan Satu", lat: 3.11, lng: 101.62, arrival: null }} />);
  expect(screen.getByRole("link", { name: "Google Maps · Sports Hall" })).toBeTruthy();
  expect(screen.queryByText("Directions to the venue")).toBeNull();
});

it("only shows the outbound share link when asked", () => {
  render(<ShareSearch t={translator("en")} path="/search?sport=badminton&people=4" />);
  expect(screen.queryByRole("link", { name: "WhatsApp" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Share search with friends" }));
  const field = screen.getByRole("textbox", { name: "Search link" }) as HTMLInputElement;
  const share = screen.getByRole("link", { name: "WhatsApp" }) as HTMLAnchorElement;
  expect(new URL(share.href).searchParams.get("text")).toBe(field.value);
  expect(new URL(field.value).searchParams.get("people")).toBe("4");
});
