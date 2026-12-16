import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, getUserByToken } from "@/lib/auth";
import { accountSummary } from "@/lib/account-summary";
import AccountHub from "./AccountHub";
import { ADMIN_SESSION_COOKIE, getAdminByToken } from "@/lib/admin-auth";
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
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const user = token ? await getUserByToken(token).catch(() => null) : null;
  if (!user) redirect("/login?next=%2Faccount");
  // Staff and customer identities are separate. Only a valid staff session offers the workspace shortcut.
  const staffToken = jar.get(ADMIN_SESSION_COOKIE)?.value;
  const [initial, staff, storefront] = await Promise.all([
    accountSummary(user),
    staffToken ? getAdminByToken(staffToken).catch(() => null) : null,
    currentStorefront(),
  ]);
  return <AccountHub initial={initial} playIntentEnabled={isMarketplace() && !storefront} listVenue={isMarketplace() && !storefront} staffWorkspace={!!staff} />;
}
