// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LanguageProvider } from "../../src/components/Language";
import CoachSessionMessage from "../../src/components/CoachSessionMessage";
import { SessionMessageButton, SessionMessagesSection } from "../../src/components/admin/SessionMessages";
import { staffTranslator } from "../../src/lib/staff-i18n";
import { translator } from "../../src/lib/i18n";
import type { SessionMessages } from "../../src/lib/session-messages";

/**
 * The send box of a message to everyone booked on a session (components/SessionMessageBox.tsx): on the class's roster and a lesson's
 * row for staff (components/admin/SessionMessages.tsx), who also see who was not reached, to phone; and on the coach's own page
 * (components/CoachSessionMessage.tsx), with counts only.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const messages = (over: Partial<SessionMessages> = {}): SessionMessages => ({
  session: { kind: "class", id: 7, title: "Junior tennis", where: "Studio 1", date: "2026-11-28", startMin: 1020, endMin: 1080 },
  state: "open",
  opensAt: "2026-11-21 17:00",
  closesAt: "2026-11-29 18:00",
  max: 500,
  limit: 3,
  left: 2,
  reach: { addresses: 5, notReached: 1 },
  sent: [{ id: 1, sentAt: "2026-11-23 09:15", by: "Dino Desk", byKind: "staff", text: "Bring water.\nSee you.", reached: 5, notReached: 1 }],
  ...over,
});

/** A fetch that answers the GET with `view` and a POST with what it was sent, keeping each call. */
function stubFetch(view: SessionMessages, staff: boolean) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const people = [{ bookingId: 9, name: "Rahim", forName: "Adam", phone: "0123456789" }];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (init?.method === "POST")
        return { ok: true, status: 201, json: async () => ({ message: { id: 2, reached: 5, notReached: 1 } }) } as unknown as Response;
      const body = staff
        ? { ...view, notReachedPeople: people, sent: view.sent.map((m) => ({ ...m, notReachedPeople: people })) }
        : view;
      return { ok: true, status: 200, json: async () => ({ messages: body }) } as unknown as Response;
    })
  );
  return calls;
}

describe("on the roster, for staff", () => {
  it("shows what was sent, by whom and when, how many it reached, and who was not reached with the number to ring; and sends the text", async () => {
    const calls = stubFetch(messages(), true);
    const t = staffTranslator("en");
    render(
      <LanguageProvider locale="en">
        <SessionMessagesSection kind="class" id={7} />
      </LanguageProvider>
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t("smsg.s.button") }));
    });
    expect(calls[0].url).toBe("/api/admin/session-messages?kind=class&id=7");
    expect(screen.getByText(t("smsg.s.historyLine", { when: "2026-11-23 09:15", by: "Dino Desk", reached: 5, notReached: 1 }))).toBeTruthy();
    expect(screen.getByText(/Bring water\./)).toBeTruthy();
    expect(screen.getByText(t("smsg.s.reach", { n: 5 }), { exact: false })).toBeTruthy();
    expect(screen.getAllByText(t("smsg.s.notReachedFor", { name: "Rahim", forName: "Adam", phone: "0123456789" })).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /Rahim/ })[0].getAttribute("href")).toBe("tel:0123456789");
    expect(screen.getByText(t("smsg.s.left", { n: 2, limit: 3 }))).toBeTruthy();
    const box = screen.getByTestId("session-message-text") as HTMLTextAreaElement;
    expect(box.maxLength).toBe(500);
    const send = screen.getByRole("button", { name: t("smsg.s.send") }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    await act(async () => {
      fireEvent.change(box, { target: { value: "  Court 3 tonight.  " } });
    });
    expect(send.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(send);
    });
    const post = calls.find((c) => c.init?.method === "POST")!;
    expect(post.url).toBe("/api/admin/session-messages");
    expect(JSON.parse(String(post.init!.body))).toEqual({ kind: "class", id: 7, text: "Court 3 tonight." });
    expect(screen.getByRole("status").textContent).toBe(t("smsg.s.sent", { reached: 5, notReached: 1 }));
  });

  it("has no box outside the window or once three were sent, and says why", async () => {
    stubFetch(messages({ state: "early", left: 3, sent: [] }), true);
    const t = staffTranslator("en");
    render(
      <LanguageProvider locale="en">
        <SessionMessagesSection kind="class" id={7} />
      </LanguageProvider>
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t("smsg.s.button") }));
    });
    expect(screen.getByText(t("smsg.s.early", { from: "2026-11-21 17:00" }))).toBeTruthy();
    expect(screen.queryByTestId("session-message-text")).toBeNull();
    expect(screen.getByText(t("smsg.s.none"))).toBeTruthy();
    cleanup();
    stubFetch(messages({ left: 0 }), true);
    render(
      <LanguageProvider locale="en">
        <SessionMessagesSection kind="class" id={7} />
      </LanguageProvider>
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t("smsg.s.button") }));
    });
    expect(screen.getByText(t("smsg.s.left", { n: 0, limit: 3 }))).toBeTruthy();
    expect(screen.queryByTestId("session-message-text")).toBeNull();
  });

  it("opens from a lesson's row in a dialog, in the staff's language, asking about the lesson", async () => {
    const calls = stubFetch(messages({ session: { kind: "lesson", id: 12, title: "Ana Lim", where: "Court 1", date: "2026-11-28", startMin: 600, endMin: 660 } }), true);
    const ms = staffTranslator("ms");
    render(
      <LanguageProvider locale="ms">
        <SessionMessageButton kind="lesson" id={12} />
      </LanguageProvider>
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: ms("smsg.s.button") }));
    });
    expect(calls[0].url).toBe("/api/admin/session-messages?kind=lesson&id=12");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("heading", { name: ms("smsg.s.title") })).toBeTruthy();
    expect(screen.getAllByText(ms("smsg.s.notReachedTitle")).length).toBe(2);
  });
});

describe("on the coach's page", () => {
  it("sends to everyone booked on their session, in the customer's languages, with counts and never an address or a number", async () => {
    const calls = stubFetch(messages(), false);
    const ta = translator("ta");
    const token = "x".repeat(30);
    render(
      <LanguageProvider locale="ta">
        <CoachSessionMessage token={token} kind="class" id={7} />
      </LanguageProvider>
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: ta("smsg.c.button") }));
    });
    expect(calls[0].url).toBe(`/api/coach/${token}/session-messages?kind=class&id=7`);
    expect(screen.getByText(ta("smsg.c.historyLine", { when: "2026-11-23 09:15", by: "Dino Desk", reached: 5, notReached: 1 }))).toBeTruthy();
    expect(screen.getByText(ta("smsg.c.coachNote"))).toBeTruthy();
    expect(screen.queryByTestId("not-reached")).toBeNull();
    expect(document.body.textContent).not.toContain("0123456789");
    expect(document.body.textContent).not.toContain("@");
    await act(async () => {
      fireEvent.change(screen.getByTestId("session-message-text"), { target: { value: "Warm up at 16:50." } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: ta("smsg.c.send") }));
    });
    const post = calls.find((c) => c.init?.method === "POST")!;
    expect(post.url).toBe(`/api/coach/${token}/session-messages`);
    expect(JSON.parse(String(post.init!.body))).toEqual({ kind: "class", id: 7, text: "Warm up at 16:50." });
    expect(screen.getByRole("status").textContent).toBe(ta("smsg.c.sent", { reached: 5, notReached: 1 }));
  });

  it("says a refusal in the coach's language", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) =>
        init?.method === "POST"
          ? ({ ok: false, status: 409, json: async () => ({ error: "This session has had its 3 messages: no more can be sent about it.", code: "SMSG_LIMIT", vars: { limit: 3 } }) } as unknown as Response)
          : ({ ok: true, status: 200, json: async () => ({ messages: messages() }) } as unknown as Response)
      )
    );
    const ms = translator("ms");
    render(
      <LanguageProvider locale="ms">
        <CoachSessionMessage token={"y".repeat(30)} kind="lesson" id={3} />
      </LanguageProvider>
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: ms("smsg.c.button") }));
    });
    await act(async () => {
      fireEvent.change(screen.getByTestId("session-message-text"), { target: { value: "Satu lagi" } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: ms("smsg.c.send") }));
    });
    expect(screen.getByRole("alert").textContent).toBe(ms("err.SMSG_LIMIT", { limit: 3 }));
  });
});
