import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, getUserByToken } from "@/lib/auth";
import { accountSummary } from "@/lib/account-summary";
import AccountHub from "./AccountHub";
import { isMarketplace } from "@/lib/mode";
import { currentStorefront } from "@/lib/storefront";

export const dynamic = "force-dynamic";
// The account's own page: never in a search engine's index.
export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * The personal hub (`/account`, components in ./AccountHub.tsx). Who is signed in and the first screen's figures are
 * read here, on the server, in one go (lib/account-summary.ts): the page arrives with its bookings and headlines drawn,
 * rather than asking "who is signed in?", then the bookings, then everything else, one after another (FAM-15, SYS-P2).
 * Signed out, it goes to sign in.
 */
export default async function AccountPage() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = token ? await getUserByToken(token).catch(() => null) : null;
  if (!user) redirect("/login?next=%2Faccount");
  return <AccountHub initial={await accountSummary(user)} playIntentEnabled={isMarketplace() && !(await currentStorefront())} />;
}
