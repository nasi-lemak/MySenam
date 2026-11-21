// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import { MessagePreviewPanel } from "../../src/components/admin/MessagePreviewPanel";

/** The preview of what customers receive, under a venue's messaging settings: it reads, in a language chosen, and sends nothing. */

let asked: string[] = [];
beforeEach(() => {
  asked = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      asked.push(`${init?.method ?? "GET"} ${url}`);
      const locale = new URL(url, "http://x").searchParams.get("locale");
      const name = locale === "ms" ? "Contoh" : "Sample";
      return {
        ok: true,
        json: async () => ({
          live: false,
          previews: [
            { kind: "booking_confirmed", email: { subject: "Booking SAMPLE confirmed — Arena", body: `Hi ${name}, your booking is confirmed.` }, whatsapp: { text: `Hi ${name}, your booking is confirmed.`, sent: true } },
            { kind: "booking_reminder", email: { subject: "Reminder", body: `Hi ${name}, a reminder.` }, whatsapp: { text: `Hi ${name}, a reminder.`, sent: false } },
            { kind: "booking_cancelled", email: { subject: "Cancelled", body: `Hi ${name}, cancelled.` }, whatsapp: { text: `Hi ${name}, cancelled.`, sent: true } },
          ],
        }),
      };
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("the message preview", () => {
  it("asks for nothing until opened, then shows each message by email and on WhatsApp", async () => {
    render(<MessagePreviewPanel venueId={4} />);
    expect(asked).toEqual([]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Preview the messages customers receive" }));
    });
    expect(asked).toEqual(["GET /api/admin/message-preview?venueId=4&locale=en"]);
    expect(screen.getByText("Booking confirmed")).toBeTruthy();
    expect(screen.getByText("Booking SAMPLE confirmed — Arena")).toBeTruthy();
    expect(screen.getAllByText("Hi Sample, your booking is confirmed.")).toHaveLength(2);
    expect(screen.getByText(/until it goes live, no customer is sent any of these/)).toBeTruthy();
    expect(screen.getByTestId("preview-booking_reminder").textContent).toContain("Not sent on WhatsApp as this venue is set up now");
    expect(screen.getByText(/Nothing is sent\. This shows the words, not that a message arrives\./)).toBeTruthy();
  });

  it("reads again in the language chosen, and never sends", async () => {
    render(<MessagePreviewPanel venueId={4} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Preview the messages customers receive" }));
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Language"), { target: { value: "ms" } });
    });
    expect(asked.at(-1)).toBe("GET /api/admin/message-preview?venueId=4&locale=ms");
    expect(screen.getAllByText("Hi Contoh, cancelled.")).toHaveLength(2);
    expect(asked.every((a) => a.startsWith("GET "))).toBe(true);
  });
});
