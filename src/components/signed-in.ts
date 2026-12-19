import { readJson } from "@/lib/read-response";
import type { User } from "@/lib/auth";

/**
 * Who is signed in, asked of the server once for the page (mobile audit, 25 November 2026; B133): the header's chip
 * asks it for the page it is on (`AuthNav`, by path), and every form on that page that needs the account (the booking
 * sheet, the classes page's enrolment, a coach's booking form) takes the same answer rather than asking again. A new
 * page (another path) asks afresh, which is how signing in or out shows: both leave the page they were done from.
 * A request that failed is asked again by the next one to want it.
 */
let page: { path: string | null; answer: Promise<User | null> } | null = null;

/**
 * The page's answer. `path` is the header's (it asks again for each page); a form leaves it out and takes whatever
 * the page has asked, asking itself only where nothing has.
 */
export function signedInUser(path?: string | null): Promise<User | null> {
  if (page && (path === undefined || page.path === path || page.path === null)) {
    // A form asked before the header knew its path: the header adopts that answer for the page it is on.
    if (path !== undefined && page.path === null) page.path = path;
    return page.answer;
  }
  const answer = fetch("/api/auth/me", { cache: "no-store" })
    .then(async (res) => {
      const data = await readJson(res);
      // A refusal or an incomplete response does not establish a guest session.
      if (res.ok === false || !data || !Object.prototype.hasOwnProperty.call(data, "user") ||
          (data.user !== null && (typeof data.user !== "object" || typeof data.user.name !== "string"))) {
        throw new Error("Unable to determine customer session");
      }
      return data.user as User | null;
    });
  // A failed ask is not kept: the next one to want it asks again.
  answer.catch(() => {
    if (page?.answer === answer) page = null;
  });
  page = { path: path ?? null, answer };
  return answer;
}

/** Forgets the page's answer (between tests; nothing in the app needs it, as signing in or out moves to another page). */
export function forgetSignedInUser(): void {
  page = null;
}

/**
 * The path of the page a component is on, for asking `signedInUser` for that page: read from the browser (empty while
 * drawn on the server, where nothing that asks is shown yet). Used where `usePathname` would tie a card shown on many
 * pages to the router.
 */
export function pagePath(): string {
  return typeof window === "undefined" ? "" : window.location.pathname;
}

/**
 * Signing out, from wherever it is offered (the header's menu, the account page): the session ended on the server, the
 * page's answer forgotten, and the home page opened, as a signed-out visitor sees it. Where the server could not be
 * reached the session may stand; the home page then still shows the name in the header, so it is not hidden.
 */
export async function signOut(): Promise<void> {
  try {
    await fetch("/api/auth/logout", { method: "POST" });
  } finally {
    forgetSignedInUser();
    window.location.href = "/";
  }
}
