// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import CoachSelfService from "../../src/components/CoachSelfService";
import { LanguageProvider } from "../../src/components/Language";

/**
 * A coach's hours at their own link (src/components/CoachSelfService.tsx; FAM-17 of the product redesign audit): a row stays where
 * it is while it is edited, a new row goes at the bottom with no day chosen until the coach chooses one, and the week is put in
 * order once the server has saved it.
 */

let sent: unknown[] = [];
afterEach(() => vi.unstubAllGlobals());

function stub(saved: { weekday: number; from: number; until: number }[]) {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: { body?: string }) => {
      sent.push(init?.body ? JSON.parse(init.body) : null);
      return { ok: true, status: 200, json: async () => ({ coach: { hours: saved, timeOff: [] } }) };
    })
  );
}

const days = () => (screen.getAllByRole("combobox", { name: "Choose a day" }) as HTMLSelectElement[]).map((s) => s.value);

function open(hours: { weekday: number; from: number; until: number }[]) {
  return render(
    <LanguageProvider locale="en">
      <CoachSelfService token={"t".repeat(32)} hours={hours} timeOff={[]} />
    </LanguageProvider>
  );
}

describe("a coach's hours editor", () => {
  it("keeps a row in place while its day is changed, and adds a new row at the bottom with no day", () => {
    stub([]);
    // Arrives in any order; laid out Monday first.
    open([
      { weekday: 3, from: 17 * 60, until: 21 * 60 },
      { weekday: 1, from: 9 * 60, until: 12 * 60 },
    ]);
    expect(days()).toEqual(["1", "3"]);
    // Monday's row becomes Friday's: it stays first, where the coach is looking.
    fireEvent.change(screen.getAllByRole("combobox", { name: "Choose a day" })[0], { target: { value: "5" } });
    expect(days()).toEqual(["5", "3"]);
    fireEvent.click(screen.getByRole("button", { name: "+ Add hours" }));
    expect(days()).toEqual(["5", "3", ""]);
    // Its first choice says to choose; Monday is not chosen for the coach.
    const added = screen.getAllByRole("combobox", { name: "Choose a day" })[2] as HTMLSelectElement;
    expect(added.selectedOptions[0].textContent).toBe("Choose a day");
  });

  it("refuses to save a row with no day, says so, and sends nothing", async () => {
    stub([]);
    open([{ weekday: 2, from: 17 * 60, until: 21 * 60 }]);
    fireEvent.click(screen.getByRole("button", { name: "+ Add hours" }));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(screen.getByRole("alert").textContent).toBe("Choose a day for each row of hours, or remove the row.");
    expect(screen.getAllByRole("combobox", { name: "Choose a day" })[1].getAttribute("aria-invalid")).toBe("true");
    expect(sent).toEqual([]);
    // Tuesday's own row was not touched.
    expect(days()).toEqual(["2", ""]);
  });

  it("sends the rows as they are, and puts the week in order once saved", async () => {
    stub([
      { weekday: 1, from: 8 * 60, until: 10 * 60 },
      { weekday: 2, from: 17 * 60, until: 21 * 60 },
    ]);
    open([{ weekday: 2, from: 17 * 60, until: 21 * 60 }]);
    fireEvent.click(screen.getByRole("button", { name: "+ Add hours" }));
    fireEvent.change(screen.getAllByRole("combobox", { name: "Choose a day" })[1], { target: { value: "1" } });
    expect(days()).toEqual(["2", "1"]);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(sent).toEqual([
      {
        hours: [
          { weekday: 2, from: 17 * 60, until: 21 * 60 },
          { weekday: 1, from: 17 * 60, until: 21 * 60 },
        ],
      },
    ]);
    expect(days()).toEqual(["1", "2"]);
    expect(screen.getByText("Saved.")).toBeTruthy();
  });
});
