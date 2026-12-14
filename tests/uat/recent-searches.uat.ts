import { describe, expect } from "vitest";
import { scenario, url } from "./harness";

describe("homepage recent searches (B172)", () => {
  scenario("two real searches survive reopening, clear across tabs and stay cleared after reload", async (s) => {
    const guest = await s.actor("Guest");
    const stranger = await s.actor("Separate browser");
    const home = `${url}/?for=venue&sport=badminton`;
    const recent = guest.page.getByTestId("home-recent");

    await s.step(guest, "searches in the morning and evening on two visits to the homepage", async () => {
      for (const time of ["morning", "evening"]) {
        await guest.page.goto(home);
        await guest.page.getByLabel("Time", { exact: true }).selectOption(time);
        await guest.page.getByTestId("home-go").click();
        await guest.page.waitForURL(/\/search\?/);
      }
      await guest.page.goto(home);
      await recent.getByText("Recent searches", { exact: true }).waitFor();
      await recent.getByRole("button", { name: "Book a venue · Badminton · Evening", exact: true }).waitFor();
      await recent.getByRole("button", { name: "Book a venue · Badminton · Morning", exact: true }).waitFor();
      expect(await recent.getByRole("listitem").count()).toBe(2);
      expect(await recent.getByRole("listitem").first().innerText()).toContain("Evening");
    });

    await s.step(stranger, "a separate browser does not inherit the guest's searches", async () => {
      await stranger.page.goto(home);
      await stranger.page.getByTestId("home-go").waitFor();
      expect(await stranger.page.evaluate(() => localStorage.getItem("mysenam.recent"))).toBeNull();
      expect(await stranger.page.getByTestId("home-recent").count()).toBe(0);
    });

    await s.step(guest, "clears the history and verifies another open tab and a reload forget it", async () => {
      const otherTab = await guest.context.newPage();
      try {
        await otherTab.goto(home);
        const otherRecent = otherTab.getByTestId("home-recent");
        await otherRecent.waitFor();
        await recent.getByRole("button", { name: "Clear all", exact: true }).click();
        await recent.waitFor({ state: "detached" });
        await otherRecent.waitFor({ state: "detached" });
        await guest.page.reload();
        await guest.page.getByTestId("home-go").waitFor();
        expect(await guest.page.evaluate(() => localStorage.getItem("mysenam.recent"))).toBeNull();
        expect(await recent.count()).toBe(0);
      } finally {
        await otherTab.close();
      }
    });
  });
});
