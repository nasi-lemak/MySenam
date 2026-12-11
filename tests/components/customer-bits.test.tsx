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

describe("a place in a queue", () => {
  it("says nothing when you are not waiting for anything", async () => {
    fetchMock.mockImplementation(async () => json({ entries: [] }));
    const { container } = show(<MyWaitlist phone="0191234567" />);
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
    show(<MyWaitlist phone="0191234567" />);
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
    show(<MyWaitlist phone="0191234567" />);
    await act(async () => {});
    expect(screen.getByText("Waiting for a place")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Claim place" })).toBeNull();
    expect(screen.getByRole("button", { name: "Leave" })).toBeTruthy();
  });

  it("asks before taking you out of the queue, in the page's own dialog", async () => {
    fetchMock.mockImplementation(async () =>
      json({ entries: [{ id: 4, label: "Yoga Flow", status: "waiting" }] })
    );
    show(<MyWaitlist phone="0191234567" />);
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
