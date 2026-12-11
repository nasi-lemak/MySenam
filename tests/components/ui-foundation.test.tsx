// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";

import { Button, ButtonLink, buttonClass } from "../../src/components/ui/Button";
import { Announcer, announce, ANNOUNCER_ID } from "../../src/components/ui/Announcer";
import { FormError, invalidProps } from "../../src/components/ui/FormError";
import { useAskText, useConfirm } from "../../src/components/ui/ConfirmDialog";

/**
 * The shared component layer (docs/development/design-system.md): one button with jobs and sizes, one way to confirm
 * that says what happens, a form error a screen reader hears, and one live region for what an action did.
 */
describe("the shared button", () => {
  it("is a plain button by default, sized for touch at lg, and lime only as the commit", () => {
    render(<Button size="lg">Save</Button>);
    const b = screen.getByRole("button", { name: "Save" });
    expect(b.getAttribute("type")).toBe("button");
    expect(b.className).toContain("min-h-11");
    expect(b.className).toContain("bg-primary");
    expect(buttonClass({ variant: "commit" })).toContain("bg-accent");
    for (const v of ["primary", "secondary", "quiet", "danger", "link"] as const) expect(buttonClass({ variant: v })).not.toContain("bg-accent");
  });

  it("while busy is disabled, says so, and shows its busy words", () => {
    render(
      <Button busy busyLabel="Recording…">
        Paid in cash
      </Button>
    );
    const b = screen.getByRole("button", { name: "Recording…" });
    expect(b).toHaveProperty("disabled", true);
    expect(b.getAttribute("aria-busy")).toBe("true");
  });

  it("never sizes a staff button under 32 px, and a link-button keeps its href", () => {
    expect(buttonClass({ size: "sm" })).toContain("min-h-8");
    render(<ButtonLink href="/play">Play</ButtonLink>);
    expect(screen.getByRole("link", { name: "Play" }).getAttribute("href")).toBe("/play");
  });
});

describe("a form's error", () => {
  it("is an alert, and the field points to it while it is there", () => {
    const { rerender } = render(
      <>
        <input aria-label="Email" {...invalidProps("e1", "Wrong email or password")} />
        <FormError id="e1" message="Wrong email or password" />
      </>
    );
    expect(screen.getByRole("alert").textContent).toBe("Wrong email or password");
    const field = screen.getByLabelText("Email");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(field.getAttribute("aria-describedby")).toBe("e1");
    rerender(
      <>
        <input aria-label="Email" {...invalidProps("e1", null)} />
        <FormError id="e1" message={null} />
      </>
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText("Email").hasAttribute("aria-invalid")).toBe(false);
  });
});

describe("saying what an action did", () => {
  it("puts the words in the one polite live region", async () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame"] });
    render(<Announcer />);
    const region = document.getElementById(ANNOUNCER_ID)!;
    expect(region.getAttribute("aria-live")).toBe("polite");
    announce("Booking cancelled");
    expect(region.textContent).toBe("");
    vi.advanceTimersToNextFrame();
    expect(region.textContent).toBe("Booking cancelled");
    vi.useRealTimers();
  });
});

describe("confirming in place of the browser's confirm()", () => {
  function Harness({ onAnswer }: { onAnswer: (yes: boolean) => void }) {
    const [dialog, ask] = useConfirm();
    const [asked, setAsked] = useState(0);
    return (
      <>
        <button
          onClick={async () => {
            setAsked((n) => n + 1);
            onAnswer(await ask({ title: "Cancel this booking?", body: "RM15 goes back to your Arena credit.", confirmLabel: "Cancel booking", cancelLabel: "Keep it", tone: "danger" }));
          }}
        >
          open {asked}
        </button>
        {dialog}
      </>
    );
  }

  it("says the consequence, starts on the safe choice, and answers yes or no", async () => {
    const answers: boolean[] = [];
    render(<Harness onAnswer={(y) => answers.push(y)} />);
    fireEvent.click(screen.getByRole("button", { name: /open/ }));
    const dialog = screen.getByRole("dialog", { name: "Cancel this booking?" });
    expect(dialog.textContent).toContain("RM15 goes back to your Arena credit.");
    expect(document.activeElement?.textContent).toBe("Keep it");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Keep it" })));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /open/ }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cancel booking" })));
    fireEvent.click(screen.getByRole("button", { name: /open/ }));
    await act(async () => fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }));
    expect(answers).toEqual([false, true, false]);
  });
});

describe("asking for words in place of the browser's prompt()", () => {
  function Harness({ onAnswer }: { onAnswer: (text: string | null) => void }) {
    const [dialog, ask] = useAskText();
    return (
      <>
        <button
          onClick={async () =>
            onAnswer(await ask({ title: "Refuse this request?", body: "The guardian is told, with your reason.", label: "Reason", required: true, multiline: true, confirmLabel: "Refuse", cancelLabel: "Keep it", tone: "danger" }))
          }
        >
          open
        </button>
        {dialog}
      </>
    );
  }

  it("labels its field, starts in it, refuses an empty answer, and answers the words or null", async () => {
    const answers: (string | null)[] = [];
    render(<Harness onAnswer={(a) => answers.push(a)} />);
    fireEvent.click(screen.getByRole("button", { name: "open" }));
    const dialog = screen.getByRole("dialog", { name: "Refuse this request?" });
    expect(dialog.textContent).toContain("The guardian is told, with your reason.");
    const field = screen.getByRole("textbox", { name: "Reason" });
    expect(document.activeElement).toBe(field);
    expect((screen.getByRole("button", { name: "Refuse" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field, { target: { value: "  Not her guardian  " } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Refuse" })));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "open" }));
    await act(async () => fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }));
    expect(answers).toEqual(["Not her guardian", null]);
  });

  it("asks a date in a date field, with what describes it after the field", async () => {
    let answer: string | null | undefined;
    function DateHarness() {
      const [dialog, ask] = useAskText();
      return (
        <>
          <button onClick={async () => (answer = await ask({ title: "Give time?", label: "Until which date?", required: true, inputType: "date", describeValue: (v) => <span data-testid="words">{v ? `words for ${v}` : ""}</span>, confirmLabel: "Next", cancelLabel: "Cancel" }))}>
            ask a date
          </button>
          {dialog}
        </>
      );
    }
    render(<DateHarness />);
    fireEvent.click(screen.getByRole("button", { name: "ask a date" }));
    const field = screen.getByLabelText("Until which date?") as HTMLInputElement;
    expect(field.type).toBe("date");
    fireEvent.change(field, { target: { value: "2026-12-24" } });
    expect(screen.getByTestId("words").textContent).toBe("words for 2026-12-24");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Next" })));
    expect(answer).toBe("2026-12-24");
  });
});

