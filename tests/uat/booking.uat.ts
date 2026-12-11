import { describe, expect } from "vitest";
import { OWNER } from "../e2e/server";
import { bookCourt, dayAhead, fillContact, freeSlot, scenario, signInOwner, signUp, url, type Actor } from "./harness";

/**
 * Booking, as customers and staff meet it: booking from a venue's page and
 * finding it under the account, two people racing for the same court, a
 * customer cancelling, and a manager kept to their own venue.
 */

async function bookOnPage(a: Actor, venueId: number, courtId: number, date: string, hour: number) {
  await a.page.goto(`${url}/venue/${venueId}?date=${date}&sport=badminton&court=${courtId}&hour=${hour}&duration=1`);
  await fillContact(a.page, { name: `${a.name} Tester`, phone: a.phone });
  await a.page.getByRole("button", { name: /^Book · RM/ }).waitFor();
}

describe("booking", () => {
  scenario("Booking 1: a customer books a court and finds it under their account", async (s) => {
    const customer = await signUp(await s.actor("Customer"));
    const { venueId, courtId, date, hour } = await freeSlot({ hours: [9, 10, 11, 12] });
    const code = await s.step(customer, "chooses a court and an hour on the venue page and books it", async () => {
      await bookOnPage(customer, venueId, courtId, date, hour);
      await customer.page.getByRole("button", { name: /^Book · RM/ }).click();
      await customer.page.getByText("Booking confirmed!").waitFor({ timeout: 15_000 });
      return (await customer.page.getByText(/MS-[A-Z0-9]{4,}/).first().textContent())!.match(/MS-[A-Z0-9]{4,}/)![0];
    });
    await s.step(customer, "finds the booking on their account page", async () => {
      await customer.page.goto(`${url}/account`);
      await customer.page.getByText(code).first().waitFor();
    });
    await s.step(customer, "sees it at the top of Coming up, on their agenda: for them, its day in words, leading to its card, no clash", async () => {
      const agenda = customer.page.getByTestId("agenda");
      const item = agenda.getByTestId("agenda-item");
      await item.first().waitFor();
      expect(await item.count()).toBe(1);
      expect(await item.first().textContent()).toContain("You");
      expect(await item.first().textContent()).not.toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(await item.first().getByRole("link").getAttribute("href")).toMatch(/^\/account#booking-\d+$/);
      expect(await agenda.getByTestId("agenda-clash-summary").count()).toBe(0);
    });
  });

  scenario("Booking 2: two customers race for the same court at the same hour", async (s) => {
    const [a, b] = [await s.actor("Aina"), await s.actor("Bala")];
    const { venueId, courtId, date, hour } = await freeSlot({ hours: [9, 10, 11, 12] });
    await s.step(a, "has the court and hour ready to book", () => bookOnPage(a, venueId, courtId, date, hour));
    await s.step(b, "has the same court and hour ready to book", () => bookOnPage(b, venueId, courtId, date, hour));
    await s.step(a, "both press Book at the same moment", async () => {
      await Promise.all([a.page.getByRole("button", { name: /^Book · RM/ }).click(), b.page.getByRole("button", { name: /^Book · RM/ }).click()]);
      await Promise.all([a.page.waitForLoadState("networkidle"), b.page.waitForLoadState("networkidle")]);
      const confirmed = await Promise.all(
        [a, b].map((x) => x.page.getByText("Booking confirmed!").waitFor({ timeout: 10_000 }).then(() => true, () => false))
      );
      // Exactly one has the court; the other is told, and keeps nothing.
      expect(confirmed.filter(Boolean)).toHaveLength(1);
    });
    await s.step(b, "is refused that court and hour if they try again", async () => {
      const again = await b.api("POST", "/api/bookings", { courtId, date, hours: [hour], name: "Bala Tester", phone: b.phone });
      expect(again.status).toBeGreaterThanOrEqual(400);
    });
  });

  scenario("Booking 3: a customer cancels a booking from their account", async (s) => {
    const customer = await signUp(await s.actor("Customer"));
    const when = await freeSlot({ hours: [9, 10, 11, 12] });
    const booking = await bookCourt(customer, when.courtId, when.date, when.hour);
    await s.step(customer, "cancels it on the account page", async () => {
      customer.page.on("dialog", (d) => void d.accept());
      await customer.page.goto(`${url}/account`);
      const row = customer.page.locator("li, div").filter({ hasText: booking.code }).filter({ has: customer.page.getByRole("button", { name: "Cancel booking" }) }).last();
      await row.getByRole("button", { name: "Cancel booking" }).click();
      // Asked in a dialog that says what happens to the money, then cancelled.
      await customer.page.getByRole("dialog", { name: "Cancel this booking?" }).getByRole("button", { name: "Cancel booking" }).click();
      await customer.page.getByText(/cancelled/i).first().waitFor();
    });
    await s.step(customer, "and the court is free again for somebody else", async () => {
      const other = await signUp(await s.actor("Next"));
      const again = await bookCourt(other, when.courtId, when.date, when.hour);
      expect(again.code).toMatch(/^MS-/);
    });
  });

  scenario("Booking 4: a venue's manager sees their own venue and is refused another's", async (s) => {
    const owner = await signInOwner(await s.actor("Owner"));
    const { venues } = (await (await fetch(`${url}/api/venues`)).json()) as { venues: { id: number; name: string }[] };
    const own = venues[0];
    const email = `manager-${Date.now()}@uat.mysenam.test`;
    await s.step(owner, "makes a manager for one venue", async () => {
      const made = await owner.api("POST", "/api/admin/admins", { name: "UAT Manager", email, password: "a manager's long password", venueId: own.id, role: "manager" });
      expect(made.status).toBeLessThan(300);
    });
    const manager = await s.actor("Manager");
    await s.step(manager, "signs in to the dashboard", async () => {
      await manager.page.goto(`${url}/admin`);
      await manager.page.locator('input[type="email"]').fill(email);
      await manager.page.locator('input[type="password"]').fill("a manager's long password");
      await manager.page.getByRole("button", { name: "Sign in" }).click();
      await manager.page.getByRole("button", { name: /sign out/i }).waitFor({ timeout: 15_000 });
      await manager.page.getByText(own.name).first().waitFor();
    });
    const elsewhere = await signUp(await s.actor("Elsewhere"));
    const there = await freeSlot({ notVenueId: own.id });
    const theirs = await bookCourt(elsewhere, there.courtId, there.date, there.hour);
    await s.step(manager, "sees none of the other venue's bookings, and is refused its report", async () => {
      // The list answers for the manager's own venue whatever venue is asked for.
      const list = await manager.api("GET", `/api/admin/bookings?venueId=${there.venueId}&date=${there.date}`);
      expect(JSON.stringify(list.body)).not.toContain(theirs.code);
      const period = `from=${dayAhead(0)}&to=${dayAhead(6)}`;
      expect((await manager.api("GET", `/api/admin/reports?venueId=${own.id}&${period}`)).status).toBe(200);
      expect((await manager.api("GET", `/api/admin/reports?venueId=${there.venueId}&${period}`)).status).toBe(403);
      void OWNER;
    });
  });
});
