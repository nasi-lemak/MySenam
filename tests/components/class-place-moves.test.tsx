// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { CantCome } from "../../src/components/CantCome";
import { ClassPlaceMoveSetting } from "../../src/components/admin/ClassPlaceMoveSetting";
import { LanguageProvider } from "../../src/components/Language";
import { shortDate } from "../../src/lib/region";

/**
 * Moving one's own class place to another session from the can't-come card (docs/features/programmes.md#moving-your-own-place-to-another-session;
 * components/PlaceMover.tsx): before the cutoff where the class allows it, the sessions at the same price are listed, the move is asked
 * first and moves no money; a place that is not moved this way says why; nothing is offered where the class does not allow it; a
 * manager's setting for the weekly class.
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
const state = (over: Record<string, unknown>) => ({ ok: true, bookingId: 7, stage: "cancel", noticeGiven: false, booker: true, cutoffHours: 12, makeup: null, move: { open: true }, ...over });
const sessions = [{ classId: 41, date: "2026-12-08", startMin: 1020, endMin: 1080, where: "Studio 1", placesLeft: 3 }];
const on = shortDate("2026-12-08", "en", true);

describe("moving the place from the can't-come card", () => {
  it("before the cutoff: offers it beside the cancel, lists the sessions, asks first, and moves it", async () => {
    let moved = false;
    route = (u, m) => {
      if (u.startsWith("/api/my/bookings/absence")) return json({ cantCome: state(moved ? { move: { open: false, code: "PMV_ONCE", error: "This place has been moved once already: to change it again, ask the venue." } } : {}) });
      if (u === "/api/my/bookings/move-place?bookingId=7") return json({ sessions });
      if (u === "/api/my/bookings/move-place" && m === "POST") {
        moved = true;
        return json({ booking: { id: 7 }, session: { id: 41 } });
      }
      return undefined;
    };
    const done = vi.fn();
    const cancel = vi.fn();
    await show(<CantCome source={{ bookingId: 7 }} onCancel={cancel} onDone={done} />);
    // The cancel stays as it was, with moving offered beside it.
    expect(screen.getByRole("button", { name: "Can't come" })).toBeTruthy();
    expect(screen.getByTestId("place-move").textContent).toContain("Or move this place to another session of this class at the same price");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Move to another session" })));
    expect(screen.getByTestId("place-move").textContent).toContain("Studio 1");
    expect(screen.getByTestId("place-move").textContent).toContain("3 left");
    // Asked in the page's own dialog: the payment stays, and it is done once; closing it moves nothing.
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Move here" })));
    let dialog = screen.getByRole("dialog", { name: `Move this place to the session on ${on}?` });
    expect(dialog.textContent).toContain("The payment stays with it as it is, and it can't be moved this way again.");
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Not now" })));
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Move here" })));
    dialog = screen.getByRole("dialog", { name: `Move this place to the session on ${on}?` });
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Move here" })));
    expect(calls.find((c) => c.method === "POST")).toEqual({ url: "/api/my/bookings/move-place", method: "POST", body: { bookingId: 7, classId: 41 } });
    expect(done).toHaveBeenCalledWith(`Moved: the place is now in the session on ${on}. Nothing to pay or refund.`);
    expect(cancel).not.toHaveBeenCalled();
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    // Moved once: the card now says why it is not moved again.
    expect(screen.getByTestId("place-move-not").textContent).toBe("This place has been moved once already: to change it again, ask the venue.");
  });

  it("by code and number on My Booking, in Malay; none with room says so", async () => {
    route = (u) => {
      if (u === "/api/bookings/absence?code=MS-MOVE") return json({ cantCome: state({}) });
      if (u === "/api/bookings/move-place?code=MS-MOVE") return json({ sessions: [] });
      return undefined;
    };
    await show(<CantCome source={{ code: "MS-MOVE", phone: "0123" }} onCancel={() => {}} />, "ms");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Pindah ke sesi lain" })));
    expect(calls.at(-1)).toMatchObject({ url: "/api/bookings/move-place?code=MS-MOVE", phone: "0123" });
    expect(screen.getByTestId("place-move").textContent).toContain("Tiada sesi lain kelas ini pada harga yang sama yang mempunyai tempat kosong.");
  });

  it("a place paid with a pass entry says why it is not moved this way, in the reader's language", async () => {
    route = (u) =>
      u.startsWith("/api/my/bookings/absence")
        ? json({ cantCome: state({ move: { open: false, code: "PMV_PASS", error: "This place was paid with a pass entry spent on that session, so only the venue can move it." } }) })
        : undefined;
    await show(<CantCome source={{ bookingId: 7 }} onCancel={() => {}} />, "ms");
    expect(screen.getByTestId("place-move-not").textContent).toBe("Tempat ini dibayar dengan satu kemasukan pas yang digunakan untuk sesi itu, jadi hanya pusat boleh memindahkannya.");
    expect(screen.queryByRole("button", { name: "Pindah ke sesi lain" })).toBeNull();
  });

  it("where the class does not allow it, or after the cutoff, nothing of it is shown", async () => {
    route = (u) => (u.startsWith("/api/my/bookings/absence") ? json({ cantCome: state({ move: null }) }) : undefined);
    await show(<CantCome source={{ bookingId: 7 }} onCancel={() => {}} />);
    expect(screen.queryByTestId("place-move")).toBeNull();
    expect(screen.getByRole("button", { name: "Can't come" })).toBeTruthy();
  });

  it("a co-guardian who did not book it is offered the notice and the move", async () => {
    route = (u) => (u.startsWith("/api/my/bookings/absence") ? json({ cantCome: state({ stage: "notice", booker: false }) }) : undefined);
    await show(<CantCome source={{ bookingId: 7 }} who="Hana" />);
    expect(screen.getByTestId("cant-come").textContent).toContain("Booked by someone else");
    expect(screen.getByRole("button", { name: "Move to another session" })).toBeTruthy();
  });
});

describe("the class's setting, for a manager", () => {
  const session = {
    id: 5, courtId: 2, courtName: "Studio", venueId: 1, venueName: "V", venueArea: "A", sport: "gym", name: "Yoga", instructor: "Mei",
    date: "2026-11-20", startMin: 1140, endMin: 1200, startHour: 19, endHour: 20, capacity: 8, price: 25, status: "scheduled",
    seriesCode: "CL-ABCDEF", enrolled: 6, who: "anyone", customerMoves: false,
  } as never;

  it("is off by default and turned on for the weekly class; a one-off says it has no other session", async () => {
    route = (u, m) => (u === "/api/admin/classes/5/place-moves" && m === "POST" ? json({ on: true, sessions: 4 }) : undefined);
    const saved = vi.fn();
    await show(<ClassPlaceMoveSetting session={session} onSaved={saved} />);
    const box = screen.getByRole("checkbox", { name: "Customers may move their own place" }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    await act(async () => void fireEvent.click(box));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Save" })));
    expect(calls.at(-1)).toEqual({ url: "/api/admin/classes/5/place-moves", method: "POST", body: { on: true } });
    expect(screen.getByRole("status").textContent).toBe("Customers may now move their own place in every session of this class.");
    expect(saved).toHaveBeenCalledWith(true);
    await show(<ClassPlaceMoveSetting session={{ ...(session as object), id: 6, seriesCode: null } as never} />);
    expect(screen.getByText("Only a weekly class has other sessions to move a place to.")).toBeTruthy();
  });
});
