// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";

import AuthNav from "../../src/components/AuthNav";
import CheckInQr from "../../src/components/CheckInQr";
import LiveOccupancy from "../../src/components/LiveOccupancy";
import MyPasses from "../../src/components/MyPasses";
import MyMemberships, { benefitWords } from "../../src/components/MyMemberships";
import MyWaitlist from "../../src/components/MyWaitlist";
import Wallet from "../../src/components/Wallet";
import { LanguageProvider } from "../../src/components/Language";
import { translator } from "../../src/lib/i18n";
import { addDays, todayISO } from "../../src/lib/time";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

let fetchMock: ReturnType<typeof vi.fn>;
const json = (body: unknown, ok = true) => ({ ok, json: async () => body });

beforeEach(() => {
  fetchMock = vi.fn(async () => json({}));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function show(node: React.ReactNode, locale: "en" | "ms" = "en") {
  return render(<LanguageProvider locale={locale}>{node}</LanguageProvider>);
}

describe("the sign-in chip", () => {
  it("invites a stranger to sign in", async () => {
    fetchMock.mockImplementation(async () => json({ user: null }));
    show(<AuthNav />);
    await act(async () => {});
    const link = screen.getByRole("link", { name: "Sign in" });
    expect(link.getAttribute("href")).toBe("/login");
  });

  it("greets a customer by their first name only", async () => {
    fetchMock.mockImplementation(async () =>
      json({ user: { id: 1, name: "Nurul Hana binti Ismail", email: "n@e.com", phone: "01" } })
    );
    show(<AuthNav />);
    await act(async () => {});
    const link = screen.getByRole("link", { name: /Nurul/ });
    expect(link.getAttribute("href")).toBe("/account");
    expect(link.textContent).not.toContain("binti");
  });

  it("on a wide screen opens a menu with the account and signing out, which ends the session there", async () => {
    fetchMock.mockImplementation(async () =>
      json({ user: { id: 1, name: "Nurul Hana binti Ismail", email: "n@e.com", phone: "01" } })
    );
    show(<AuthNav menu />);
    await act(async () => {});
    const chip = screen.getByRole("button", { name: "Your account: Nurul" });
    expect(chip.getAttribute("aria-expanded")).toBe("false");
    await act(async () => void chip.click());
    const menu = screen.getByTestId("account-menu");
    expect(within(menu).getByRole("link", { name: "Your account" }).getAttribute("href")).toBe("/account");
    await act(async () => void within(menu).getByRole("button", { name: "Sign out" }).click());
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/logout", { method: "POST" });
  });

  it("closes the account menu on Escape, back on its button", async () => {
    fetchMock.mockImplementation(async () => json({ user: { id: 1, name: "Nurul Hana", email: "n@e.com", phone: "01" } }));
    show(<AuthNav menu />);
    await act(async () => {});
    const chip = screen.getByRole("button", { name: "Your account: Nurul" });
    await act(async () => void chip.click());
    await act(async () => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(screen.queryByTestId("account-menu")).toBeNull();
    expect(document.activeElement).toBe(chip);
  });

  it("says it in Malay", async () => {
    fetchMock.mockImplementation(async () => json({ user: null }));
    show(<AuthNav />, "ms");
    await act(async () => {});
    expect(screen.getByRole("link", { name: "Log masuk" })).toBeTruthy();
  });
});

describe("the check-in code", () => {
  it("keeps the code hidden until it is asked for", async () => {
    show(<CheckInQr token="abc123" />);
    expect(screen.queryByRole("img")).toBeNull();
    await act(async () => screen.getByRole("button").click());
    const img = screen.getByRole("img");
    expect(img.getAttribute("src")).toContain("token=abc123");
    expect(img.getAttribute("alt")).toBe("Scan this code at the venue to check in");
  });

  it("hides it again", async () => {
    show(<CheckInQr token="abc123" />);
    await act(async () => screen.getByRole("button").click());
    await act(async () => screen.getByRole("button", { name: /Hide/ }).click());
    expect(screen.queryByRole("img")).toBeNull();
  });
});

describe("how busy it is", () => {
  const live = (over: Record<string, unknown> = {}) => ({
    occupancy: [
      {
        courtId: 2,
        courtName: "Gym Floor",
        sport: "gym",
        capacity: 40,
        present: 9,
        level: "quiet",
        ...over,
      },
    ],
    asOf: "2026-10-01T02:30:00Z",
  });

  it("says nothing when there is no shared facility to count", async () => {
    fetchMock.mockImplementation(async () => json(live({ capacity: 1, present: 0 })));
    const { container } = show(<LiveOccupancy venueId={1} />);
    await act(async () => {});
    expect(container.textContent).toBe("");
  });

  it("shows the headcount and how full that is", async () => {
    fetchMock.mockImplementation(async () => json(live()));
    show(<LiveOccupancy venueId={1} />);
    await act(async () => {});
    expect(screen.getByText("Here right now")).toBeTruthy();
    expect(screen.getByText("9/40 in")).toBeTruthy();
    expect(screen.getByText("Quiet")).toBeTruthy();
  });

  it("names the crowd level in Malay too", async () => {
    fetchMock.mockImplementation(async () => json(live({ level: "full", present: 40 })));
    show(<LiveOccupancy venueId={1} />, "ms");
    await act(async () => {});
    expect(screen.getByText("Penuh")).toBeTruthy();
    expect(screen.getByText("40/40 masuk")).toBeTruthy();
  });

  it("leaves the last reading up when a refresh fails", async () => {
    fetchMock.mockImplementationOnce(async () => json(live()));
    show(<LiveOccupancy venueId={1} />);
    await act(async () => {});
    fetchMock.mockImplementation(async () => {
      throw new Error("offline");
    });
    await act(async () => {});
    expect(screen.getByText("9/40 in")).toBeTruthy();
  });
});

describe("stored credit", () => {
  it("stays out of the way for somebody who holds none", async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, json: async () => ({}) }));
    const { container } = show(<Wallet />);
    await act(async () => {});
    expect(container.textContent).toBe("");
  });

  it("stays hidden, rather than breaking the page, on an answer with no balance in it", async () => {
    fetchMock.mockImplementation(async () => json({}));
    const { container } = show(<Wallet />);
    await act(async () => {});
    expect(container.textContent).toBe("");
  });

  it("shows the balance, and the history only on request", async () => {
    fetchMock.mockImplementation(async () =>
      json({
        balance: 80,
        entries: [
          { id: 1, amount: 100, reason: "Counter top-up" },
          { id: 2, amount: -20, reason: "Booking MS-1" },
        ],
      })
    );
    show(<Wallet />);
    await act(async () => {});
    expect(screen.getByText("RM80")).toBeTruthy();
    expect(screen.queryByText("Counter top-up")).toBeNull();

    await act(async () => screen.getByRole("button", { name: "Show history" }).click());
    expect(screen.getByText("Counter top-up")).toBeTruthy();
    // A spend reads as a spend, not as a negative number.
    expect(screen.getByText("−RM20")).toBeTruthy();
    expect(screen.getByText("+RM100")).toBeTruthy();
  });
});

describe("passes", () => {
  const pass = {
    id: 1,
    code: "PS-ABC123",
    name: "10-hour badminton pass",
    venueId: 1,
    venueName: "Arena MySenam",
    sport: "badminton",
    entries: 10,
    remaining: 7,
    expiresOn: "2027-02-19",
    unusableReason: null,
  };

  /**
   * Silence would read as "the venue never sold it". A pass bought at a
   * counter and not linked to an account is invisible here by design, so the
   * page has to say how to get it linked.
   */
  it("explains an empty list rather than showing nothing", async () => {
    fetchMock.mockImplementation(async () => json({ passes: [] }));
    show(<MyPasses />);
    await act(async () => {});
    expect(screen.getByText(/Ask the venue to put your account email on it/)).toBeTruthy();
  });

  it("shows what is left, what is spent and when it runs out", async () => {
    fetchMock.mockImplementation(async () => json({ passes: [pass] }));
    show(<MyPasses />);
    await act(async () => {});
    expect(screen.getByText("7")).toBeTruthy();
    expect(screen.getByText("of 10 left")).toBeTruthy();
    expect(screen.getByText("3 used")).toBeTruthy();
    expect(screen.getByText("Valid until 19 Feb 2027")).toBeTruthy();
  });

  it("says why a pass cannot be used instead of its expiry date", async () => {
    fetchMock.mockImplementation(async () =>
      json({ passes: [{ ...pass, unusableReason: "This pass was cancelled." }] })
    );
    show(<MyPasses />);
    await act(async () => {});
    expect(screen.getByText("This pass was cancelled.")).toBeTruthy();
    expect(screen.queryByText(/Valid until/)).toBeNull();
  });

  it("calls a pass with no sport what it is", async () => {
    fetchMock.mockImplementation(async () => json({ passes: [{ ...pass, sport: null }] }));
    show(<MyPasses />, "ms");
    await act(async () => {});
    expect(screen.getByText(/apa-apa sukan/)).toBeTruthy();
  });
});

describe("whose place a pass pays (FAM-11)", () => {
  const pass = { id: 2, code: "PS-FOR001", name: "Junior pass", venueId: 1, venueName: "Arena MySenam", sport: "badminton", entries: 10, remaining: 4, expiresOn: "2027-02-19", unusableReason: null };

  it("names the child a pass pays for, the holder's own place, or a whole booking", async () => {
    fetchMock.mockImplementation(async () =>
      json({
        passes: [
          { ...pass, id: 2, scope: "participant", holderParticipantName: "Arjun" },
          { ...pass, id: 3, scope: "participant", holderParticipantName: null },
          { ...pass, id: 4, scope: "booking" },
        ],
      })
    );
    show(<MyPasses />);
    await act(async () => {});
    expect(screen.getByTestId("pass-for-2").textContent).toBe("Pays Arjun's place only");
    expect(screen.getByTestId("pass-for-3").textContent).toBe("Pays your own place only");
    expect(screen.getByTestId("pass-for-4").textContent).toBe("Pays for a whole booking");
  });
});

describe("what a membership gives (FAM-12)", () => {
  const t = translator("en", "MySenam");

  it("lists its benefits in words, or says none are recorded", () => {
    expect(benefitWords(t, { benefits: undefined, ratePercent: 80, aheadDays: 14 })).toEqual(["20% off courts", "book 14 days ahead"]);
    expect(benefitWords(t, { benefits: undefined, ratePercent: null, aheadDays: null })).toEqual(["the venue's member prices"]);
    expect(
      benefitWords(t, {
        benefits: { ratePercent: 100, aheadDays: null, admitsEntry: true, classesIncluded: { kind: "monthly", perMonth: 4 } },
        ratePercent: 100,
        aheadDays: null,
      } as Parameters<typeof benefitWords>[1])
    ).toEqual(["entry without a booking", "4 classes a month included"]);
    expect(benefitWords(t, { benefits: { ratePercent: 100, aheadDays: null }, ratePercent: 100, aheadDays: null } as Parameters<typeof benefitWords>[1])).toEqual([
      "no benefits are recorded on it; ask the venue what it includes",
    ]);
  });

  it("says them on the membership, its dates in words with the year", async () => {
    const until = addDays(todayISO(), 90);
    fetchMock.mockImplementation(async () =>
      json({
        memberships: [
          { id: 6, code: "MB-0006", venueName: "Arena MySenam", status: "active", startsOn: "2026-01-05", expiresOn: until, ratePercent: 90, aheadDays: null, benefits: null, suspensions: [], covers: [] },
        ],
      })
    );
    show(<MyMemberships />);
    await act(async () => {});
    expect(screen.getByTestId("membership-benefits-6").textContent).toBe("It gives: 10% off courts");
    expect(document.body.textContent).toContain("5 Jan 2026");
    expect(document.body.textContent).not.toContain("2026-01-05");
  });
});

describe("where a membership stands on renewing (item 13)", () => {
  const base = { venueId: 3, venueName: "Arena MySenam", status: "active", startsOn: "2026-01-05", ratePercent: null, aheadDays: null, benefits: null, suspensions: [], covers: [] };

  it("says when one renewing by itself renews and for how much, what the next term gives where the plan changed, and never asks to renew it", async () => {
    const until = addDays(todayISO(), 10);
    fetchMock.mockImplementation(async () =>
      json({
        memberships: [{ ...base, id: 7, code: "MB-0007", expiresOn: until }],
        renewals: [{ membershipId: 7, state: { kind: "scheduled", on: addDays(until, 1), amount: 120, next: { ratePercent: 80, aheadDays: null, scope: "booking", admitsEntry: false, admitsEntrySport: null, extendOnSuspension: false, classesIncluded: { kind: "none", perMonth: null, activities: null } } } }],
      })
    );
    show(<MyMemberships />);
    await act(async () => {});
    const line = screen.getByTestId("membership-renewal-7");
    expect(line.textContent).toContain("Renews by itself on");
    expect(line.textContent).toContain("RM120 by card");
    // B169, ADR 0115: the next term takes the changed plan only after seven days' notice by email. Before any is sent it
    // says both outcomes, never that the next term will give them.
    expect(screen.getByTestId("membership-renewal-change").textContent).toMatch(
      /^The venue has changed this plan\. Your next term from [^ ]+ [^ ]+ [^ ]+ gives 20% off courts if we email you about it at least seven days before then; otherwise it keeps the benefits you have now\.$/
    );
    expect(line.textContent).not.toMatch(/Renew on the venue's page|renew online/);
    expect(screen.getByRole("link", { name: "Stop or change it on the venue's page" }).getAttribute("href")).toBe("/venue/3#membership");
  });

  it("says the changed benefits apply once the notice went in time, and that the next term keeps the old ones when it did not (ADR 0115)", async () => {
    const until = addDays(todayISO(), 10);
    const next = { ratePercent: 80, aheadDays: null, scope: "booking", admitsEntry: false, admitsEntrySport: null, extendOnSuspension: false, classesIncluded: { kind: "none", perMonth: null, activities: null } };
    fetchMock.mockImplementation(async () =>
      json({
        memberships: [{ ...base, id: 7, code: "MB-0007", expiresOn: until }, { ...base, id: 8, code: "MB-0008", expiresOn: until }],
        renewals: [
          { membershipId: 7, state: { kind: "scheduled", on: addDays(until, 1), amount: 120, next, change: { outlook: "applies", sentOn: todayISO() } } },
          { membershipId: 8, state: { kind: "scheduled", on: addDays(until, 1), amount: 120, next, change: { outlook: "kept", sentOn: null } } },
        ],
      })
    );
    show(<MyMemberships />);
    await act(async () => {});
    const [applies, kept] = screen.getAllByTestId("membership-renewal-change").map((n) => n.textContent ?? "");
    expect(applies).toMatch(/^The venue has changed this plan\. From [^:]+, your next term gives: 20% off courts\. We emailed you about it on .+, seven days or more before\.$/);
    expect(kept).toMatch(/^The venue has changed this plan \(20% off courts\), too close to your renewal to apply to it: your next term from .+ keeps the benefits you have now\.$/);
  });

  it("shows an ended term whose renewal was not paid, and offers renewing by hand where it does not renew by itself", async () => {
    const today = todayISO();
    fetchMock.mockImplementation(async () =>
      json({
        memberships: [
          { ...base, id: 8, code: "MB-0008", expiresOn: addDays(today, -3) },
          { ...base, id: 9, code: "MB-0009", expiresOn: addDays(today, 20) },
          { ...base, id: 10, code: "MB-0010", expiresOn: addDays(today, 200) },
          { ...base, id: 11, code: "MB-0011", expiresOn: addDays(today, -40) },
        ],
        renewals: [
          { membershipId: 8, state: { kind: "due", endedOn: addDays(today, -3) } },
          { membershipId: 9, state: { kind: "stopped", by: "you", renew: "/venue/3#membership", from: addDays(today, -25) } },
          { membershipId: 10, state: { kind: "manual", renew: "/venue/3#membership", from: addDays(today, 155) } },
        ],
      })
    );
    show(<MyMemberships />);
    await act(async () => {});
    expect(screen.getByTestId("membership-renewal-8").textContent).toContain("Renewal not paid yet");
    expect(within(screen.getByTestId("membership-renewal-9")).getByRole("link", { name: "Renew on the venue's page" }).getAttribute("href")).toBe("/venue/3#membership");
    expect(screen.getByTestId("membership-renewal-9").textContent).toContain("you stopped it renewing");
    expect(screen.getByTestId("membership-renewal-10").textContent).toContain("You can renew online from");
    // Long over and nothing owed on it: not shown.
    expect(screen.queryByTestId("membership-benefits-11")).toBeNull();
  });
});

describe("a pass nearly used up (item 13)", () => {
  it("links to buying another on the venue's page where it is still sold online", async () => {
    const pass = { id: 21, code: "PS-21", venueId: 3, venueName: "Arena MySenam", sport: null, name: "10 climbs", kind: "session", entryMinutes: null, maxMinutes: null, entries: 10, remaining: 1, price: 90, holderName: "A", holderPhone: "0123", expiresOn: addDays(todayISO(), 30), status: "active", createdAt: "" };
    fetchMock.mockImplementation(async () => json({ passes: [pass, { ...pass, id: 22, code: "PS-22" }], again: { 21: "/venue/3#passes" } }));
    show(<MyPasses />);
    await act(async () => {});
    expect(screen.getByTestId("pass-again-21").getAttribute("href")).toBe("/venue/3#passes");
    expect(screen.queryByTestId("pass-again-22")).toBeNull();
  });
});

describe("a place in a queue", () => {
  it("says nothing when you are not waiting for anything", async () => {
    fetchMock.mockImplementation(async () => json({ entries: [] }));
    const { container } = show(<MyWaitlist />);
    await act(async () => {});
    expect(container.textContent).toBe("");
  });

  it("offers the claim link, with how long is left", async () => {
    fetchMock.mockImplementation(async () =>
      json({
        entries: [
          {
            id: 4,
            label: "Yoga Flow",
            status: "offered",
            offerToken: "tok123",
            expiresInSeconds: 300,
          },
        ],
      })
    );
    show(<MyWaitlist />);
    await act(async () => {});
    expect(screen.getByText(/5 min left/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Claim place" }).getAttribute("href")).toBe(
      "/waitlist/tok123"
    );
  });

  it("offers to leave a queue you are only waiting in", async () => {
    fetchMock.mockImplementation(async () =>
      json({ entries: [{ id: 4, label: "Yoga Flow", status: "waiting" }] })
    );
    show(<MyWaitlist />);
    await act(async () => {});
    expect(screen.getByText("Waiting for a place")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Claim place" })).toBeNull();
    expect(screen.getByRole("button", { name: "Leave" })).toBeTruthy();
  });

  it("asks before taking you out of the queue, in the page's own dialog", async () => {
    // The entry's own number, as the account's list gives it (#109): one joined under another number leaves too.
    fetchMock.mockImplementation(async () =>
      json({ entries: [{ id: 4, label: "Yoga Flow", status: "waiting", phone: "0191234567" }] })
    );
    show(<MyWaitlist />);
    await act(async () => {});
    await act(async () => screen.getByRole("button", { name: "Leave" }).click());
    const dialog = screen.getByRole("dialog", { name: "Leave this waitlist?" });
    expect(dialog.textContent).toContain("You lose your place in the queue.");
    await act(async () => within(dialog).getByRole("button", { name: "Not now" }).click());
    expect(fetchMock.mock.calls.filter((c) => c[1]?.method === "DELETE")).toHaveLength(0);
    await act(async () => screen.getByRole("button", { name: "Leave" }).click());
    await act(async () => within(screen.getByRole("dialog")).getByRole("button", { name: "Leave" }).click());
    const sent = fetchMock.mock.calls.filter((c) => c[1]?.method === "DELETE");
    expect(sent).toHaveLength(1);
    expect(JSON.parse(String(sent[0][1].body))).toEqual({ entryId: 4, phone: "0191234567" });
  });
});
