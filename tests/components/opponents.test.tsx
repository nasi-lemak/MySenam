// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { OpponentFinder, OpponentPanel } from "../../src/components/Opponents";
import type { BookerListing, MyOpponentRequest, OpponentListing } from "../../src/lib/opponents";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * Finding an opponent on screen (docs/features/matchmaking.md#finding-an-opponent): the Play page's list for adults signed
 * in (signed out asked to sign in, a minor told why), asking with a team name, the captain's own requests with the match,
 * the half to pay and the conversation; the booker's panel on their booking: listing, the requests, accepting, the
 * WhatsApp link, refusals in words, and stopping.
 */

type Reply = { status?: number; body: unknown };
let routes: Record<string, Reply | ((init?: RequestInit) => Reply)>;
let calls: { url: string; method: string; body: unknown }[];

beforeEach(() => {
  calls = [];
  routes = {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const path = url.split("?")[0];
      const route = routes[`${method} ${url}`] ?? routes[`${method} ${path}`] ?? routes[path];
      const reply = typeof route === "function" ? route(init) : (route ?? { status: 404, body: {} });
      const status = reply.status ?? 200;
      return { ok: status < 300, status, json: async () => reply.body, text: async () => JSON.stringify(reply.body), headers: new Headers({ "content-type": "application/json" }) };
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const settle = async () => {
  for (let i = 0; i < 4; i++) await act(async () => {});
};
const day = addDays(todayISO(), 3);

function listing(over: Partial<OpponentListing> = {}): OpponentListing {
  return {
    id: 7,
    sport: "futsal",
    venueId: 1,
    venueName: "Arena PJ",
    area: "Petaling Jaya",
    courtName: "Pitch 2",
    date: day,
    startHour: 20,
    endHour: 22,
    timeZone: "Asia/Kuala_Lumpur",
    teamName: "Harimau FC",
    level: "intermediate",
    note: "Friendly, bring bibs",
    money: "half",
    half: 60,
    status: "open",
    myRequest: null,
    ...over,
  };
}

function bookerListing(over: Partial<BookerListing> = {}): BookerListing {
  return { ...listing(), bookingCode: "MS-PITCH1", requests: [], share: null, ...over };
}

describe("the Play page's Find an opponent", () => {
  it("asks anybody signed out to sign in, coming back to the shared request", async () => {
    routes["/api/opponents"] = { status: 401, body: { error: "Please sign in." } };
    render(<OpponentFinder sharedId={7} sports={["futsal", "badminton"]} />);
    await settle();
    const prompt = screen.getByTestId("opp-sign-in");
    expect(prompt.textContent).toContain("A team is looking for an opponent. Sign in to see it.");
    expect(within(prompt).getByRole("link").getAttribute("href")).toBe(`/login?next=${encodeURIComponent("/play?opponent=7")}`);
    expect(screen.queryByTestId("opp-listing-7")).toBeNull();
  });

  it("asks nothing of the server when the page knows nobody is signed in, and asks them to sign in (B232)", async () => {
    render(<OpponentFinder sharedId={7} sports={["futsal"]} signedIn={false} />);
    await settle();
    expect(calls.filter((c) => c.url.startsWith("/api/opponents"))).toEqual([]);
    expect(screen.getByTestId("opp-sign-in").textContent).toContain("Sign in to see it.");
  });

  it("tells an account not declared 18 or over that it is for adults, and shows nothing", async () => {
    routes["/api/opponents"] = { status: 403, body: { code: "OPP_ADULT" } };
    render(<OpponentFinder sports={["futsal"]} />);
    await settle();
    expect(screen.getByTestId("opp-adults").textContent).toContain("18 or over");
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("lists team sports' requests, filters by activity, area and date, and asks to play with a team name", async () => {
    routes["/api/opponents"] = { body: { listings: [listing()] } };
    routes["/api/opponents/mine"] = { body: { listings: [], requests: [] } };
    routes["POST /api/opponents/7"] = { status: 201, body: { request: { id: 3 } } };
    render(<OpponentFinder sports={["futsal", "badminton", "football"]} />);
    await settle();
    const card = screen.getByTestId("opp-listing-7");
    expect(card.textContent).toContain("Harimau FC");
    expect(card.textContent).toContain("Intermediate");
    expect(within(card).getByTestId("opp-money").textContent).toBe("You pay half the court: RM60, to the venue");
    // Only team sports to choose from.
    const select = screen.getByLabelText("Activity") as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(["", "futsal", "football"]);
    fireEvent.change(select, { target: { value: "futsal" } });
    fireEvent.change(screen.getByLabelText("Area"), { target: { value: "Petaling Jaya" } });
    await settle();
    expect(calls.some((c) => c.url === "/api/opponents?sport=futsal&area=Petaling+Jaya")).toBe(true);

    fireEvent.click(within(screen.getByTestId("opp-listing-7")).getByTestId("opp-ask-7"));
    const form = screen.getByTestId("opp-ask-form-7");
    expect(form.textContent).toContain("you pay RM60 online to the venue");
    fireEvent.change(within(form).getByRole("textbox"), { target: { value: "Singa United" } });
    fireEvent.submit(form);
    await settle();
    expect(calls.find((c) => c.method === "POST")).toEqual({ url: "/api/opponents/7", method: "POST", body: { teamName: "Singa United" } });
  });

  it("shows where a request stands, and once matched the other team, the half to pay and the conversation", async () => {
    const accepted: MyOpponentRequest = {
      id: 3,
      status: "accepted",
      teamName: "Singa United",
      listing: listing({ myRequest: { id: 3, status: "accepted" } }),
      opponent: { teamName: "Harimau FC", captain: "Aina L.", userId: 5 },
      share: { amount: 60, path: "/split/abcdefghijklmnopqrst", paid: false },
    };
    routes["/api/opponents"] = { body: { listings: [listing({ id: 8, myRequest: { id: 4, status: "requested" } })] } };
    routes["/api/opponents/mine"] = { body: { listings: [], requests: [accepted] } };
    routes["/api/opponents/7"] = { body: { listing: listing() } };
    routes["POST /api/opponents/requests/3"] = { body: { ok: true } };
    render(<OpponentFinder sharedId={7} sports={["futsal"]} />);
    await settle();
    expect(screen.getByTestId("opp-shared").textContent).toContain("Harimau FC");
    expect(screen.getByTestId("opp-mine-8").textContent).toBe("Asked: waiting for their answer");
    const card = screen.getByTestId("opp-request-3");
    expect(within(card).getByTestId("opp-matched").textContent).toContain("Playing against Harimau FC (captain Aina L.)");
    expect(within(card).getByTestId("opp-pay-half").getAttribute("href")).toBe("/split/abcdefghijklmnopqrst");
    expect(within(card).getByRole("link", { name: /Messages/ }).getAttribute("href")).toBe("/messages?open=opponent-match:3");
    // Never a phone number.
    expect(card.textContent).not.toMatch(/\d{7,}/);
    // Blocking and reporting the other captain, each asked in the page's own dialog.
    routes["POST /api/players/blocks"] = { body: { ok: true } };
    routes["POST /api/players/reports"] = { body: { ok: true } };
    fireEvent.click(within(card).getByRole("button", { name: "Block" }));
    await settle();
    let dialog = screen.getByRole("dialog", { name: "Block this player?" });
    expect(dialog.textContent).toContain("Neither of you will see or ask the other here.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Not now" }));
    await settle();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    fireEvent.click(within(card).getByRole("button", { name: "Report" }));
    await settle();
    dialog = screen.getByRole("dialog", { name: "Report this player" });
    fireEvent.change(within(dialog).getByLabelText("What happened? Reports are read by the platform's owners."), { target: { value: "Rough play" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Send" }));
    await settle();
    expect(calls.filter((c) => c.method === "POST")).toEqual([{ url: "/api/players/reports", method: "POST", body: { userId: 5, reason: "other", note: "Rough play" } }]);
    calls.length = 0;
    // Withdrawing from a match says the other team is told and a half paid comes back; closing it sends nothing.
    fireEvent.click(within(card).getByTestId("opp-withdraw-3"));
    await settle();
    dialog = screen.getByRole("dialog", { name: "Withdraw from this match?" });
    expect(dialog.textContent).toContain("The other team is told, and any half you paid is refunded by the venue.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Not now" }));
    await settle();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    fireEvent.click(within(card).getByTestId("opp-withdraw-3"));
    await settle();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Withdraw from this match" }));
    await settle();
    expect(calls.find((c) => c.method === "POST")).toEqual({ url: "/api/opponents/requests/3", method: "POST", body: { action: "withdraw" } });
  });

  it("says when a shared request is no longer open", async () => {
    routes["/api/opponents"] = { body: { listings: [] } };
    routes["/api/opponents/mine"] = { body: { listings: [], requests: [] } };
    routes["/api/opponents/9"] = { status: 404, body: { code: "OPP_NOT_FOUND" } };
    render(<OpponentFinder sharedId={9} sports={[]} />);
    await settle();
    expect(screen.getByTestId("opp-shared").textContent).toContain("no longer looking for an opponent");
    expect(screen.getByTestId("opp-none")).toBeTruthy();
  });
});

describe("the booker's panel on their booking", () => {
  it("is not offered for a sport that is not a team sport", async () => {
    routes["/api/opponents/mine"] = { body: { listing: null } };
    const { container } = render(<OpponentPanel code="MS-COURT1" sport="badminton" />);
    await settle();
    expect(container.textContent).toBe("");
  });

  it("lists the booking with a team, level, note and who pays, and says a refusal in words", async () => {
    routes["/api/opponents/mine"] = { body: { listing: null } };
    let reply: Reply = { status: 409, body: { error: "x", code: "OPP_HALF_OFFLINE" } };
    routes["POST /api/opponents"] = () => reply;
    render(<OpponentPanel code="MS-PITCH1" sport="futsal" />);
    await settle();
    fireEvent.click(screen.getByTestId("opp-list-open"));
    const form = screen.getByTestId("opp-list-form");
    fireEvent.change(within(form).getByLabelText("Your team's name"), { target: { value: "Harimau FC" } });
    fireEvent.change(within(form).getByLabelText("Level"), { target: { value: "advanced" } });
    expect(within(form).getByTestId("level-hint").textContent).toBe("Plays regularly, with good fitness and teamwork");
    fireEvent.change(within(form).getByLabelText("Note (optional)"), { target: { value: "Five a side" } });
    fireEvent.click(within(form).getByLabelText("They pay half the court (online, to the venue)"));
    expect(form.textContent).toContain("No phone numbers or email addresses");
    fireEvent.submit(form);
    await settle();
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({ bookingCode: "MS-PITCH1", teamName: "Harimau FC", level: "advanced", note: "Five a side", money: "half" });
    // English shows the server's own words; the code is there for the other languages.
    expect(screen.getByRole("alert").textContent).toBe("x");

    reply = { status: 201, body: { listing: bookerListing({ requests: [{ id: 3, userId: 9, teamName: "Singa United", status: "requested", createdAt: "", captain: null }] }) } };
    fireEvent.submit(screen.getByTestId("opp-list-form"));
    await settle();
    const panel = screen.getByTestId("opp-panel");
    expect(panel.textContent).toContain("Looking for an opponent");
    const wa = within(panel).getByTestId("opp-whatsapp").getAttribute("href")!;
    expect(wa.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(wa)).toContain("/play?opponent=7");
    expect(decodeURIComponent(wa)).toContain("Harimau FC is looking for an opponent");
    expect(within(panel).getByTestId("opp-req-3").textContent).toContain("Singa United");
  });

  it("accepts one request, then shows the match, the half the other team owes, and the conversation", async () => {
    const waiting = bookerListing({
      requests: [
        { id: 3, userId: 9, teamName: "Singa United", status: "requested", createdAt: "", captain: null },
        { id: 4, userId: 10, teamName: "Rusa FC", status: "requested", createdAt: "", captain: null },
      ],
    });
    routes["/api/opponents/mine"] = { body: { listing: waiting } };
    routes["POST /api/opponents/requests/3"] = {
      body: {
        listing: bookerListing({
          status: "matched",
          share: { amount: 60, paid: false },
          requests: [
            { id: 3, userId: 9, teamName: "Singa United", status: "accepted", createdAt: "", captain: "Ravi K." },
            { id: 4, userId: 10, teamName: "Rusa FC", status: "taken", createdAt: "", captain: null },
          ],
        }),
      },
    };
    render(<OpponentPanel code="MS-PITCH1" sport="futsal" />);
    await settle();
    fireEvent.click(screen.getByTestId("opp-accept-3"));
    await settle();
    expect(calls.find((c) => c.method === "POST")).toEqual({ url: "/api/opponents/requests/3", method: "POST", body: { action: "accept" } });
    const matched = screen.getByTestId("opp-matched");
    expect(matched.textContent).toContain("Playing against Singa United (captain Ravi K.)");
    expect(matched.textContent).toContain("Their half (RM60) is not paid yet.");
    expect(within(matched).getByRole("link", { name: /Messages/ }).getAttribute("href")).toBe("/messages?open=opponent-match:3");
    expect(screen.queryByTestId("opp-accept-4")).toBeNull();
    expect(screen.getByTestId("opp-panel").textContent).toContain("The booking stays yours");
  });

  it("stops looking only once confirmed", async () => {
    routes["/api/opponents/mine"] = { body: { listing: bookerListing() } };
    routes["DELETE /api/opponents/7"] = { body: { ok: true } };
    render(<OpponentPanel code="MS-PITCH1" sport="futsal" />);
    await settle();
    fireEvent.click(screen.getByTestId("opp-withdraw-listing"));
    await settle();
    const dialog = screen.getByRole("dialog", { name: "Stop looking for an opponent?" });
    expect(dialog.textContent).toContain("Any team waiting or matched is told, and a half they paid is refunded by the venue. The booking stays yours.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Not now" }));
    await settle();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(screen.getByTestId("opp-withdraw-listing"));
    await settle();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Stop looking" }));
    await settle();
    expect(calls.some((c) => c.method === "DELETE" && c.url === "/api/opponents/7")).toBe(true);
  });
});
