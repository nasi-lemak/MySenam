"use client";

import { readJson } from "@/lib/read-response";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { User } from "@/lib/auth";
import { useT } from "@/components/Language";
import { safePath } from "@/lib/safe-path";

/** Pages that are signing in, or where it ends anyway: sent to sign in from these, nothing to come back to. */
const NO_RETURN = ["/login", "/register", "/account", "/forgot-password", "/reset-password"];

/**
 * Sign in, and back to the page it was asked from (its path and query), as the
 * sign-in page reads `next` (lib/safe-path.ts guards it there). Nothing to come
 * back to from sign-in itself, sign-up or the account page, which is where it
 * ends without one.
 */
export function signInHref(pathname: string | null, search: string): string {
  const path = pathname ?? "/";
  if (path === "/" && !search) return "/login";
  if (NO_RETURN.includes(path)) return "/login";
  const next = safePath(`${path}${search}`, "");
  return next ? `/login?next=${encodeURIComponent(next)}` : "/login";
}

/** The question in flight: the header's chip and the phone's are both on the page, and ask together. */
let asking: { path: string | null; answer: Promise<User | null> } | null = null;

/**
 * Who is signed in, asked of the server once for every copy of the chip on the page (it asked twice on every page
 * load: mobile audit, 25 November 2026). Asked again on the next page, once this answer is in.
 */
export function signedInUser(path: string | null): Promise<User | null> {
  if (asking && asking.path === path) return asking.answer;
  const answer = fetch("/api/auth/me", { cache: "no-store" })
    .then((res) => readJson(res))
    .then((data) => (data.user ?? null) as User | null)
    .finally(() => {
      if (asking?.answer === answer) asking = null;
    });
  asking = { path, answer };
  return answer;
}

export default function AuthNav() {
  const pathname = usePathname();
  const t = useT();
  const [user, setUser] = useState<User | null>(null);
  const [loaded, setLoaded] = useState(false);

  // Refetch on every route change so the chip updates right after login/logout.
  useEffect(() => {
    signedInUser(pathname)
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoaded(true));
  }, [pathname]);

  if (!loaded) return <span className="inline-block min-h-9 w-16" />;

  if (!user) {
    return (
      <Link
        href={signInHref(pathname, typeof window === "undefined" ? "" : window.location.search)}
        className="inline-flex min-h-9 items-center rounded-full bg-brand-600 px-3 text-white transition hover:bg-brand-700"
      >
        {t("nav.signIn")}
      </Link>
    );
  }

  return (
    <Link
      href="/account"
      className="inline-flex min-h-9 items-center rounded-full bg-brand-50 px-3 font-semibold text-brand-700 transition hover:bg-brand-100"
    >
      👤 {user.name.split(" ")[0]}
    </Link>
  );
}
