"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { User } from "@/lib/auth";
import { useT } from "@/components/Language";
import { safePath } from "@/lib/safe-path";
import { signedInUser } from "@/components/signed-in";
import { TAP_NAV } from "@/components/ui/Button";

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

/** Who is signed in, asked once for the page and shared with its forms (components/signed-in.ts). */
export { signedInUser };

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

  if (!loaded) return <span className={`inline-block ${TAP_NAV} w-16`} />;

  if (!user) {
    return (
      <Link
        href={signInHref(pathname, typeof window === "undefined" ? "" : window.location.search)}
        className={`inline-flex ${TAP_NAV} items-center rounded-full bg-brand-600 px-3 text-white transition hover:bg-brand-700`}
      >
        {t("nav.signIn")}
      </Link>
    );
  }

  return (
    <Link
      href="/account"
      className={`inline-flex ${TAP_NAV} items-center rounded-full bg-brand-50 px-3 font-semibold text-brand-700 transition hover:bg-brand-100`}
    >
      👤 {user.name.split(" ")[0]}
    </Link>
  );
}
