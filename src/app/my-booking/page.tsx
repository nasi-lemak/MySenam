import type { Metadata } from "next";
import { cookies } from "next/headers";
import { SESSION_COOKIE, getUserByToken } from "@/lib/auth";
import { myBookingStart } from "@/lib/my-booking-view";
import MyBookingClient from "./MyBookingClient";

// Drawn for each request from who asks and the link they hold: never kept by any cache (next.config.ts also sends
// `Cache-Control: private, no-store` and `Referrer-Policy: no-referrer` for this page, lib/security-headers.ts).
export const dynamic = "force-dynamic";
// The address may carry the booking's link: never passed on to another site, and never in a search engine's index.
export const metadata: Metadata = { referrer: "no-referrer", robots: { index: false, follow: false } };

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : null);

/**
 * My Booking (`/my-booking`, B98): the booking drawn on the server where the request proves the page may show it, by
 * the booking's own link or by the signed-in account whose booking it is (lib/my-booking-view.ts), and the account's
 * bookings drawn for an account, so the page arrives with them rather than asking after its JavaScript. Anybody else
 * gets the lookup by code and phone, as before (./MyBookingClient.tsx).
 */
export default async function MyBookingPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = token ? await getUserByToken(token).catch(() => null) : null;
  const code = one(params.code);
  const link = one(params.t);
  const start = await myBookingStart({ user, code, token: link, renew: one(params.renew) === "1" });
  // Another booking, or another proof of it, starts the page afresh rather than keeping what the last one showed (the key
  // names no token: the page adds none to what it sends).
  return <MyBookingClient key={`${start.code ?? ""}:${start.via ?? ""}:${link ? "t" : ""}`} start={start} />;
}
