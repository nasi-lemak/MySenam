import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";

const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: (name: string) => (name === "ms_session" && session.token ? { value: session.token } : undefined) }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {} }), redirect: () => {}, notFound: () => {} }));

// The account's next session, as the agenda would answer it: what Home is asked to show, whatever the install.
const NEXT = vi.hoisted(() => ({ row: { key: "booking:1" }, endsAt: Date.now() + 86_400_000 }));
const RECENT = vi.hoisted(() => ({ key: "recent:1" }));
vi.mock("../src/lib/upcoming-preview-read", () => ({
  readUpcomingHome: vi.fn(async () => ({ rows: [{ key: "booking:1" }, { key: "booking:2" }], next: NEXT, recent: RECENT })),
}));

import type { ReactElement, ReactNode } from "react";
import { createSession, registerUser, SESSION_COOKIE } from "../src/lib/auth";
import { readUpcomingHome } from "../src/lib/upcoming-preview-read";

/**
 * VP3 of the journey walk of 19 December 2026 (B308): signed in, Home shows the next session (and the compact upcoming
 * preview and the post-session card with it) on every install, as Play does, not only on the marketplace
 * (docs/features/discovery.md#proactive-pre-arrival-on-home-and-play-ux-017). Guests never get it.
 */

/** Every element in the page's tree whose props carry `key` with this value. */
function withProp(node: ReactNode, name: string, value: unknown): ReactElement[] {
  if (Array.isArray(node)) return node.flatMap((n) => withProp(n, name, value));
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const el = node as ReactElement<Record<string, unknown>>;
  const here = el.props[name] === value ? [el] : [];
  return [...here, ...withProp(el.props.children as ReactNode, name, value)];
}

function all(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(all);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const el = node as ReactElement<Record<string, unknown>>;
  return [el, ...all(el.props.children as ReactNode)];
}

beforeAll(() => {
  expect(SESSION_COOKIE).toBe("ms_session");
});

describe("Home's next session on an install of one business", () => {
  it("is shown to a signed-in customer, as on Play, with the upcoming preview and the post-session card", async () => {
    delete process.env.MYSENAM_MARKETPLACE;
    const made = await registerUser({ name: "Aina Home", email: "vp3@home.test", phone: "0123000308", password: "a long enough password" });
    if (!made.ok) throw new Error(made.error);
    session.token = (await createSession(made.user.id)).token;
    const { default: HomePage } = await import("../src/app/page");
    const page = (await HomePage({ searchParams: Promise.resolve({}) })) as ReactElement;
    expect(readUpcomingHome).toHaveBeenCalledWith(made.user.id, expect.anything(), expect.any(Boolean));
    expect(withProp(page, "next", NEXT)).toHaveLength(1);
    expect(withProp(page, "session", RECENT)).toHaveLength(1);
    // The compact preview, without the session the card already shows.
    const previews = all(page).filter((el) => Array.isArray(el.props.rows));
    expect(previews).toHaveLength(1);
    expect((previews[0].props.rows as { key: string }[]).map((r) => r.key)).toEqual(["booking:2"]);
  });

  it("is never shown to a guest", async () => {
    vi.mocked(readUpcomingHome).mockClear();
    session.token = undefined;
    const { default: HomePage } = await import("../src/app/page");
    const page = (await HomePage({ searchParams: Promise.resolve({}) })) as ReactElement;
    expect(readUpcomingHome).not.toHaveBeenCalled();
    expect(withProp(page, "next", NEXT)).toHaveLength(0);
  });
});
