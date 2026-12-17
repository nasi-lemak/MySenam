// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { CantCome } from "../../src/components/CantCome";
import MyMakeups from "../../src/components/MyMakeups";
import { RegisterPanel, type RegisterKey } from "../../src/components/RegisterPanel";
import { staffTranslator } from "../../src/lib/staff-i18n";
import { LanguageProvider } from "../../src/components/Language";
import { shortDate } from "../../src/lib/region";

/**
 * The customer's make-ups (docs/features/programmes.md#make-ups; components/MakeupChooser.tsx): the can't-come card says until when
 * the make-up may be used and offers a session to use it in, before and after the missed session; taking a place asks first and moves
 * no money; once used, the notice is not offered to be taken back; the account lists its own and its children's.
 */

let calls: { url: string; method: string; body: Record<string, unknown> | null; phone?: string }[];
type Route = (url: string, method: string) => unknown;
let route: Route = () => undefined;
const json = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 409, json: async () => body });

beforeEach(() => {
  calls = [];
  route = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string; headers?: HeadersInit }) => {
      const method = init?.method ?? "GET";
      // A booking's phone, where a read sends it: in its header, never the address (lib/booking-phone.ts).
      const phone = new Headers(init?.headers).get("X-Booking-Phone");
      calls.push({ url: String(url), method, body: init?.body ? JSON.parse(init.body) : null, ...(phone ? { phone } : {}) });
      return route(String(url), method) ?? json({});
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const show = async (node: React.ReactNode, locale: "en" | "ms" = "en") => {
  await act(async () => void render(<LanguageProvider locale={locale}>{node}</LanguageProvider>));
  await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
};
const makeup = (over: Record<string, unknown> = {}) => ({
  id: 5, bookingId: 7, bookingCode: "MS-MISS", classId: 40, className: "Junior swim", venueName: "Swim Club", missedDate: "2026-12-01",
  expiresOn: "2026-12-15", status: "available", forName: null, participantId: null, used: null, ...over,
});
const state = (over: Record<string, unknown>) => ({ ok: true, bookingId: 7, stage: "notice", noticeGiven: true, booker: true, cutoffHours: 12, makeup: makeup(), ...over });
const until = shortDate("2026-12-15", "en", true);
const on = shortDate("2026-12-08", "en", true);

describe("the make-up on the can't-come card", () => {
  it("says until when, lists the sessions, asks first, and takes a place at no price", async () => {
    let used = false;
    route = (u, m) => {
      if (u.startsWith("/api/my/bookings/absence")) return json({ cantCome: state(used ? { makeup: makeup({ status: "used", used: { classId: 41, date: "2026-12-08", startMin: 1020, bookingCode: "MS-MAKE" } }) } : {}) });
      if (u === "/api/my/makeups?id=5") return json({ makeup: makeup(), sessions: [{ classId: 41, date: "2026-12-08", startMin: 1020, endMin: 1080, where: "Pool 1", placesLeft: 2 }] });
      if (u === "/api/my/makeups" && m === "POST") {
        used = true;
        return json({ makeup: makeup({ status: "used", used: { classId: 41, date: "2026-12-08", startMin: 1020, bookingCode: "MS-MAKE" } }) });
      }
      return undefined;
    };
    const done = vi.fn();
    await show(<CantCome source={{ bookingId: 7 }} who="Aisha" onDone={done} />);
    expect(screen.getByTestId("makeup").textContent).toContain(`Make-up available until ${until}`);
    // While unused, the notice can still be taken back.
    expect(screen.getByRole("button", { name: "Coming after all? Take it back" })).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Choose a session" })));
    expect(screen.getByTestId("makeup").textContent).toContain("Pool 1");
    expect(screen.getByTestId("makeup").textContent).toContain("2 left");
    // Asked in the page's own dialog: it costs nothing and uses the make-up; closing it books nothing.
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Take this place" })));
    let dialog = screen.getByRole("dialog", { name: `Take a make-up place for Aisha on ${on}?` });
    expect(dialog.textContent).toContain("It costs nothing and uses this make-up.");
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Not now" })));
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Take this place" })));
    dialog = screen.getByRole("dialog", { name: `Take a make-up place for Aisha on ${on}?` });
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Take this place" })));
    expect(calls.find((c) => c.method === "POST")).toEqual({ url: "/api/my/makeups", method: "POST", body: { makeupId: 5, classId: 41 } });
    expect(done).toHaveBeenCalledWith(`Booked: a make-up place for Aisha on ${on}. Nothing to pay.`);
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    expect(screen.getByTestId("makeup").textContent).toContain(`Make-up used: ${on}`);
    // Used: the notice is not offered to be taken back.
    expect(screen.queryByRole("button", { name: "Coming after all? Take it back" })).toBeNull();
  });

  it("stays after the missed session has begun, by code and number on My Booking, in Malay; an expired one says so", async () => {
    route = (u) => {
      if (u === "/api/bookings/absence?code=MS-MISS") return json({ cantCome: state({ stage: "closed" }) });
      if (u === "/api/bookings/makeups?code=MS-MISS") return json({ makeup: makeup(), sessions: [] });
      return undefined;
    };
    await show(<CantCome source={{ code: "MS-MISS", phone: "0123" }} />, "ms");
    expect(screen.queryByTestId("cant-come")).toBeNull();
    expect(screen.getByTestId("makeup").textContent).toContain("Kelas ganti tersedia sehingga");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Pilih sesi" })));
    expect(calls.at(-1)).toMatchObject({ url: "/api/bookings/makeups?code=MS-MISS", phone: "0123" });
    expect(screen.getByTestId("makeup").textContent).toContain("Tiada sesi kelas ini yang mempunyai tempat kosong");
  });

  it("shows an expired make-up without a button", async () => {
    route = (u) => (u.startsWith("/api/my/bookings/absence") ? json({ cantCome: state({ stage: "closed", makeup: makeup({ status: "expired" }) }) }) : undefined);
    await show(<CantCome source={{ bookingId: 7 }} />);
    expect(screen.getByTestId("makeup").textContent).toBe(`Make-up expired on ${until}`);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("the account's make-ups", () => {
  it("keeps a summary link on Account without rendering the booking chooser", async () => {
    route = u => u === "/api/my/makeups" ? json({ makeups: [makeup({ forName: "Aisha Rahman", participantId: 41 })] }) : undefined;
    await show(<MyMakeups linksOnly />);
    const section = screen.getByTestId("my-makeups-summary");
    expect(section.id).toBe("makeups");
    expect(within(section).getByRole("link").getAttribute("href")).toBe("/my-booking#makeups");
    expect(screen.queryByTestId("makeup")).toBeNull();
    expect(calls.filter(c => c.method === "POST")).toEqual([]);
  });

  it("lists each with the class, the session missed and whom it is for; nothing when there are none", async () => {
    route = (u) => (u === "/api/my/makeups" ? json({ makeups: [makeup({ forName: "Aisha Rahman", participantId: 41 })] }) : undefined);
    await show(<MyMakeups />);
    const section = screen.getByTestId("my-makeups");
    expect(section.textContent).toContain(`Junior swim: missed ${shortDate("2026-12-01", "en", true)}`);
    expect(section.textContent).toContain("For Aisha Rahman");
    expect(section.textContent).toContain(`Make-up available until ${until}`);
    route = (u) => (u === "/api/my/makeups" ? json({ makeups: [] }) : undefined);
    await show(<MyMakeups />);
    expect(screen.getAllByTestId("my-makeups")).toHaveLength(1);
  });
});

describe("the register, for staff", () => {
  it("marks a make-up place with the session it makes up for, and the missed one with the make-up earned and where it was used", async () => {
    const line = { walkIn: false, booked_for: false, bookingCode: "MS-X", phone: null, cancelled: false, note: null, markedBy: null, markedAt: null, changes: 0, toldByCustomer: false, makeupFor: null, makeupEarned: null };
    const register = {
      session: { kind: "class", id: 41, title: "Junior swim", where: "Pool 1", date: "2026-12-08", startMin: 1020, endMin: 1080, seriesCode: "CL-1", cancelled: false },
      lines: [
        { ...line, key: "c:9", name: "Mira", mark: null, makeupFor: "2026-12-01" },
        { ...line, key: "c:10", name: "Lee", mark: "excused", toldByCustomer: true, makeupEarned: { until: "2026-12-22", usedOn: "2026-12-15", status: "used" } },
      ],
      phase: "early",
      canMark: false,
      canCorrect: false,
      canLock: false,
      locked: null,
      closesOn: "2026-12-22",
    };
    const t = staffTranslator("en");
    const say = (key: RegisterKey, vars?: Record<string, string | number>) => t(`clsb.s.${key}`, vars);
    await show(
      <RegisterPanel
        load={async () => json({ register }) as unknown as Response}
        send={async () => json({}) as unknown as Response}
        say={say}
        errorText={(_d, f) => f}
      />
    );
    expect(screen.getByTestId("makeup-for").textContent).toBe("Make-up for the session of 2026-12-01");
    expect(screen.getByTestId("makeup-earned").textContent).toBe("Make-up used on 2026-12-15");
  });
});
