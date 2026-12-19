"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { User } from "@/lib/auth";
import { useT } from "@/components/Language";
import { safePath } from "@/lib/safe-path";
import { signOut, signedInUser } from "@/components/signed-in";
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

/** `menu`: the wide screen's chip, a menu with signing out; else a link to the account (signing out is in the phone's menu). */
export default function AuthNav({ menu = false }: { menu?: boolean }) {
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

  const first = user.name.split(" ")[0];
  const chip = `inline-flex ${TAP_NAV} items-center rounded-full bg-brand-50 px-3 font-semibold text-brand-700 transition hover:bg-brand-100`;
  // On a phone the chip opens the account, and signing out is in the header's menu (SiteNav); on a wide screen, where
  // there is no such menu, the chip is one: the account, and signing out.
  if (!menu)
    return (
      <Link href="/account" className={chip}>
        👤 {first}
      </Link>
    );
  return <AccountMenu label={t("nav.accountMenu", { name: first })} first={first} chip={chip} />;
}

/** The signed-in chip on a wide screen: *Your account* and *Sign out*, closed by Escape, a click elsewhere or a choice. */
function AccountMenu({ label, first, chip }: { label: string; first: string; chip: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const item = `flex ${TAP_NAV} w-full items-center rounded-md px-3 text-left text-slate-700 hover:bg-slate-100 hover:text-brand-700`;
  return (
    <div ref={box} className="relative">
      <button ref={button} type="button" aria-expanded={open} aria-controls="account-menu" aria-label={label} onClick={() => setOpen((o) => !o)} className={chip}>
        <span aria-hidden>👤 {first} ▾</span>
      </button>
      {open && (
        <div id="account-menu" className="absolute right-0 top-full z-30 mt-1 w-48 rounded-lg border border-slate-200 bg-white p-1 shadow-md" data-testid="account-menu">
          <Link href="/account" onClick={() => setOpen(false)} className={item}>
            {t("nav.account")}
          </Link>
          <button type="button" onClick={() => void signOut()} className={item} data-testid="sign-out">
            {t("nav.signOut")}
          </button>
        </div>
      )}
    </div>
  );
}
