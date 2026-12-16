import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isMarketplace } from "@/lib/mode";
import { serverT } from "@/lib/locale";
import { venueOffer } from "@/lib/venue-offer";
import { gatewayUnverified } from "@/components/fit/offer-text";
import ApplyForm from "./ApplyForm";
import { quickFillEnabled } from "@/lib/independent-quick-fill";
import { googleDiscoveryEnabled } from "@/lib/google-venue-discovery";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return { title: t("apply.title") };
}

/**
 * Where a venue asks to join. A business's own copy has no such page. Online payment is said with the sales page's
 * note while this country's gateway is not live-verified (docs/features/venue-guide.md#the-sales-page).
 */
export default async function ListYourVenuePage() {
  if (!isMarketplace()) notFound();
  return <ApplyForm paymentUnverified={gatewayUnverified(await venueOffer())} googleDiscovery={googleDiscoveryEnabled()} reverseEnabled={quickFillEnabled()} />;
}
