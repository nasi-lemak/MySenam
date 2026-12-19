import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isMarketplace } from "@/lib/mode";
import { serverT } from "@/lib/locale";
import { venueOffer } from "@/lib/venue-offer";
import { gatewayUnverified } from "@/components/fit/offer-text";
import ApplyForm from "./ApplyForm";
import { quickFillEnabled } from "@/lib/independent-quick-fill";
import { googleDiscoveryEnabled } from "@/lib/google-venue-discovery";
import { twoFactorRequired } from "@/lib/two-factor";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return { title: t("apply.title") };
}

/**
 * Where a venue asks to join. A business's own copy has no such page. Online payment is said with the sales page's
 * note while this country's gateway is not live-verified (docs/features/venue-guide.md#the-sales-page). Where the install asks
 * a venue's manager for two-factor authentication (every marketplace in production), the form says so before sign-up,
 * so the authenticator app is not a surprise at the first sign-in (docs/product/marketplace.md#running-the-marketplace).
 */
export default async function ListYourVenuePage() {
  if (!isMarketplace()) notFound();
  return <ApplyForm paymentUnverified={gatewayUnverified(await venueOffer())} googleDiscovery={googleDiscoveryEnabled()} reverseEnabled={quickFillEnabled()}
    // A venue's own manager, as the sign-up makes them: whether this install asks them for a code from an app.
    twoFactor={twoFactorRequired({ venueId: 0, businessId: 0, role: "manager" })} />;
}
