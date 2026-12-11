// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import MembershipFreeze from "../../src/components/MembershipFreeze";
import { MembershipFreezeQueue } from "../../src/components/admin/MembershipFreezeQueue";
import { PlanFreezeDays } from "../../src/components/admin/PlanFreezeDays";
import { StaffMayProvider } from "../../src/components/admin/StaffMay";
import { LanguageProvider } from "../../src/components/Language";
import { staffTranslator } from "../../src/lib/staff-i18n";
import { addDays, todayISO } from "../../src/lib/time";
import { goAhead, keepAsIs } from "./site-dialog";

/**
 * Asking to freeze a membership (components/MembershipFreeze.tsx) and the manager's queue of requests
 * (components/admin/MembershipFreezeQueue.tsx; docs/features/pricing.md#a-member-asks-to-freeze-their-membership): the form
 * with its limits sends the dates and reason; an open request is withdrawn; a refusal is said in the reader's language; the
 * manager approves (asked first) or declines with a reason; the desk reads the queue with no buttons; a plan's freeze limits.
 */

let calls: { url: string; method: string; body: Record<string, unknown> | null }[];
type Route = (url: string, method: string) => unknown;
let route: Route = () => undefined;
const json = (body: unknown, ok = true, status = ok ? 200 : 409) => ({ ok, status, headers: new Headers({ "content-type": "application/json" }), json: async () => body, text: async () => JSON.stringify(body) });

beforeEach(() => {
  calls = [];
  route = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? "GET";
      calls.push({ url: String(url), method, body: init?.body ? JSON.parse(init.body) : null });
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
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const tomorrow = addDays(todayISO(), 1);
const freezable = (request: unknown = null) => ({
  memberships: [{ membershipId: 4, code: "MB-AB12", venueName: "Freeze Gym", startsOn: "2026-01-01", expiresOn: "2027-06-30", forName: null, limits: { min: 7, max: 90 }, request }],
});

describe("the member's form", () => {
  it("shows the limits, sends the dates and the reason, and says it was sent", async () => {
    let sent = false;
    route = (u, m) => {
      if (u === "/api/my/membership/freeze" && m === "GET") return json(freezable(sent ? { id: 9, from: tomorrow, until: addDays(tomorrow, 9), status: "open", declineReason: null } : null));
      if (u === "/api/my/membership/freeze" && m === "POST") {
        sent = true;
        return json({ request: { id: 9 } }, true, 201);
      }
      return undefined;
    };
    await show(<MembershipFreeze />);
    fireEvent.click(screen.getByText("Ask to freeze"));
    expect(screen.getByText("From 7 to 90 days, starting tomorrow at the earliest. The venue decides; there is no fee.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Last day"), { target: { value: addDays(tomorrow, 9) } });
    fireEvent.change(screen.getByLabelText("Reason (optional)"), { target: { value: "Knee surgery" } });
    fireEvent.click(screen.getByText("Send the request"));
    await settle();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ membershipId: 4, from: tomorrow, until: addDays(tomorrow, 9), reason: "Knee surgery" });
    expect(screen.getByText("Sent. The venue will tell you its decision by email.")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain(`You asked to freeze it from ${tomorrow} until ${addDays(tomorrow, 9)}.`);
  });

  it("withdraws an open request; says a refusal in Malay; shows a declined one with the venue's reason", async () => {
    route = (u, m) => {
      if (u === "/api/my/membership/freeze" && m === "GET") return json(freezable({ id: 9, from: "2026-12-01", until: "2026-12-10", status: "open", declineReason: null }));
      if (u === "/api/my/membership/freeze?id=9" && m === "DELETE") return json({ request: { id: 9, status: "withdrawn" } });
      return undefined;
    };
    await show(<MembershipFreeze />);
    fireEvent.click(screen.getByText("Withdraw the request"));
    await settle();
    expect(calls.some((c) => c.method === "DELETE" && c.url === "/api/my/membership/freeze?id=9")).toBe(true);
    expect(screen.getByText("Request withdrawn.")).toBeTruthy();
  });

  it("a refusal in the reader's language, and a declined request", async () => {
    route = (u, m) => {
      if (u === "/api/my/membership/freeze" && m === "GET") return json(freezable({ id: 8, from: "2026-12-01", until: "2026-12-10", status: "declined", declineReason: "Musim puncak" }));
      if (u === "/api/my/membership/freeze" && m === "POST") return json({ error: "A freeze here is 7 to 90 days long.", code: "FRZ_LENGTH", vars: { min: 7, max: 90 } }, false, 400);
      return undefined;
    };
    await show(<MembershipFreeze />, "ms");
    expect(screen.getByText("Pusat menolak permintaan pembekuan dari 2026-12-01 hingga 2026-12-10: Musim puncak")).toBeTruthy();
    fireEvent.click(screen.getByText("Minta pembekuan"));
    fireEvent.click(screen.getByText("Hantar permintaan"));
    await settle();
    expect(screen.getByRole("alert").textContent).toBe("Pembekuan di sini selama 7 hingga 90 hari.");
  });

  it("shows nothing where there is no membership to ask about", async () => {
    route = (u) => (u === "/api/my/membership/freeze" ? json({ memberships: [] }) : undefined);
    await show(<MembershipFreeze />);
    expect(screen.queryByTestId("membership-freeze")).toBeNull();
  });
});

const request = { id: 3, membershipId: 4, membershipCode: "MB-AB12", venueId: 1, venueName: "Freeze Gym", holderName: "Siti", holderParticipantName: null, requestedAs: "holder", requestedBy: "Siti Aminah", from: "2026-12-01", until: "2026-12-10", days: 10, reason: "Knee surgery", status: "open", createdAt: "", closedAt: null, decidedBy: null, declineReason: null, suspensionId: null };

describe("the manager's queue", () => {
  it("lists a request with who asked and why; approve is asked first; decline sends the reason", async () => {
    let open = [request];
    let recent: unknown[] = [];
    route = (u, m) => {
      if (u === "/api/admin/membership-freezes?venueId=1") return json({ open, recent });
      if (u === "/api/admin/membership-freezes/3" && m === "POST") {
        open = [];
        recent = [{ ...request, status: "declined", decidedBy: "Manager Lee", declineReason: "Peak season" }];
        return json({ request: { ...request, status: "declined" } });
      }
      return undefined;
    };
    await show(<MembershipFreezeQueue venueId={1} />);
    expect(screen.getByText("MB-AB12 · Siti · 2026-12-01 to 2026-12-10 (10 days)")).toBeTruthy();
    expect(screen.getByText("asked by Siti Aminah")).toBeTruthy();
    expect(screen.getByText("Their reason: Knee surgery")).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByText("Approve")));
    // Asked first, in the page's own dialog, saying what it does to bookings already made; kept, nothing is sent.
    expect(await keepAsIs()).toContain("Bookings already made for those days are flagged for you, never cancelled.");
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    fireEvent.click(screen.getByText("Decline"));
    fireEvent.change(screen.getByLabelText("Why it is declined (the member is told)"), { target: { value: "Peak season" } });
    fireEvent.click(screen.getByText("Decline"));
    await settle();
    expect(calls.find((c) => c.method === "POST")).toMatchObject({ url: "/api/admin/membership-freezes/3", body: { decision: "decline", reason: "Peak season" } });
    expect(screen.getByText("Declined. The member is told.")).toBeTruthy();
    expect(screen.getByText(/declined by Manager Lee: Peak season/)).toBeTruthy();
  });

  it("approves only once the manager goes ahead in the dialog, with the same request as before", async () => {
    let open = [request];
    route = (u, m) => {
      if (u === "/api/admin/membership-freezes?venueId=1") return json({ open, recent: [] });
      if (u === "/api/admin/membership-freezes/3" && m === "POST") {
        open = [];
        return json({ request: { ...request, status: "approved" } });
      }
      return undefined;
    };
    await show(<MembershipFreezeQueue venueId={1} />);
    await act(async () => void fireEvent.click(screen.getByText("Approve")));
    expect(await goAhead()).toContain("Suspend MB-AB12 from 2026-12-01 until 2026-12-10?");
    await settle();
    expect(calls.filter((c) => c.method === "POST")).toEqual([expect.objectContaining({ url: "/api/admin/membership-freezes/3", body: { decision: "approve" } })]);
  });

  it("front desk reads it, with no buttons", async () => {
    route = (u) => (u === "/api/admin/membership-freezes?venueId=1" ? json({ open: [request], recent: [] }) : undefined);
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <StaffMayProvider may={{ membershipFreezeDecide: false }}>
            <MembershipFreezeQueue venueId={1} />
          </StaffMayProvider>
        </LanguageProvider>
      )
    );
    await settle();
    expect(screen.getByText("Their reason: Knee surgery")).toBeTruthy();
    expect(screen.getByText("Approve").closest("fieldset")?.disabled).toBe(true);
  });

  it("a plan's freeze limits are saved when a field is left", async () => {
    const onChange = vi.fn();
    render(
      <LanguageProvider locale="en">
        <PlanFreezeDays t={staffTranslator("en")} min={null} max={null} onChange={onChange} />
      </LanguageProvider>
    );
    const lo = screen.getByLabelText("Shortest freeze, in days (blank: 7)");
    fireEvent.change(lo, { target: { value: "14" } });
    fireEvent.blur(lo);
    expect(onChange).toHaveBeenLastCalledWith({ min: 14, max: null });
  });
});
