"use client";

import { lazy, Suspense } from "react";

/**
 * The customer's counter code card (CounterPromoCode.tsx), fetched when a venue page shows it: only a signed-in customer
 * who can still have a venue's first-time offer sees it, so the venue page's first load does not carry it
 * (tests/page-weight.test.ts).
 */
const CounterPromoCode = lazy(() => import("@/components/CounterPromoCode"));

export default function CounterPromoCodeLater({ venueId }: { venueId: number }) {
  return (
    <Suspense fallback={null}>
      <CounterPromoCode venueId={venueId} />
    </Suspense>
  );
}
