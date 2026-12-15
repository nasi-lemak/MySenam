import { describe, expect } from "vitest";
import { courtFor, dayAhead, fitsScreen, scenario, signUp, url, weekdayDate } from "./harness";

/**
 * One link for a WhatsApp group (docs/features/group-planning.md): the organiser starts a poll, a friend on a phone
 * votes without an account, the organiser picks the date, and the friend sees it and that nothing is booked yet; each
 * stage shows the organiser their one next step; at 390 px nothing scrolls sideways, the friend never sees the
 * organiser's tools, and a dead link says so. Showing a booking, calendars and restarts are
 * covered on the database by tests/group-plans.test.ts.
 */
describe("group plans", () => {
  scenario("a friend votes on a phone, the organiser picks the date, and an old link says it has gone", async (s) => {
    const organiser = await signUp(await s.actor("Organiser", "phone"));
    const friend = await s.actor("Friend", "phone");
    const { area } = await courtFor("badminton");
    const dates = [dayAhead(5), dayAhead(6)];
    let path = "";

    await s.step(organiser, "starts a date poll for two evenings", async () => {
      const made = await organiser.api("POST", "/api/plans", { sport: "badminton", area, fromHour: 18, toHour: 21, minutes: 60, people: 4, dates });
      expect(made.status).toBe(201);
      path = made.body.path as string;
      await organiser.page.goto(`${url}${path}`);
      await organiser.page.getByRole("heading", { name: "Plan Badminton with friends" }).waitFor();
      const tools = organiser.page.getByTestId("plan-organiser");
      await tools.getByRole("heading", { name: "Your next step: send the poll to your group" }).waitFor();
      await tools.getByRole("link", { name: "Share on WhatsApp" }).waitFor();
      expect(await fitsScreen(organiser.page)).toBeLessThanOrEqual(0);
    });

    await s.step(friend, "opens the link on a phone and votes for the second evening, with no account", async () => {
      await friend.page.goto(`${url}${path}`);
      expect(await friend.page.getByTestId("plan-organiser").count()).toBe(0);
      expect(await friend.page.getByRole("button", { name: "Pick this date" }).count()).toBe(0);
      await friend.page.getByText(/counted once per browser, so this cannot guarantee one vote per person/).waitFor();
      const second = friend.page.getByRole("listitem").filter({ hasText: weekdayDate(dates[1]) });
      await second.getByRole("button", { name: "Vote for this date" }).click();
      await second.getByText("Your vote").waitFor();
      expect(await second.getByRole("button", { name: "Vote for this date" }).count()).toBe(0);
      await second.getByText("Votes: 1").waitFor();
      expect(await fitsScreen(friend.page)).toBeLessThanOrEqual(0);
    });

    await s.step(organiser, "picks the evening the group voted for", async () => {
      await organiser.page.reload();
      const second = organiser.page.getByRole("listitem").filter({ hasText: weekdayDate(dates[1]) });
      await second.getByRole("button", { name: "Pick this date" }).click();
      await organiser.page.getByText(/^You picked .*\. Nothing is booked yet: book a court, then show it to the group\.$/).waitFor();
      const tools = organiser.page.getByTestId("plan-organiser");
      await tools.getByRole("heading", { name: /^Your next step: book a court for / }).waitFor();
      await tools.getByRole("button", { name: "Find a court for this date" }).waitFor();
      await tools.getByRole("button", { name: "Show the group my booking" }).waitFor();
      expect(await fitsScreen(organiser.page)).toBeLessThanOrEqual(0);
    });

    await s.step(friend, "sees the chosen date, that the organiser still needs to book, and can no longer vote", async () => {
      await friend.page.reload();
      await friend.page.getByText("Date selected by the organiser").waitFor();
      await friend.page.getByText(/Not booked yet: the organiser still needs to book a court, so do not go to a venue yet\.$/).waitFor();
      expect(await friend.page.getByRole("button", { name: "Vote for this date" }).count()).toBe(0);
      expect(await friend.page.getByRole("link", { name: "Check live courts" }).count()).toBe(0);
      expect(await friend.page.getByTestId("plan-organiser").count()).toBe(0);
      expect(await fitsScreen(friend.page)).toBeLessThanOrEqual(0);
    });

    await s.step(friend, "an unknown plan link explains itself instead of a bare error", async () => {
      await friend.page.goto(`${url}/plan/${"0".repeat(36)}`);
      await friend.page.getByRole("heading", { name: "This plan is no longer available" }).waitFor();
      await friend.page.getByRole("link", { name: "Search for a court" }).waitFor();
    });
  });
});
