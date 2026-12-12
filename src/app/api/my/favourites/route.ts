import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { favouriteIds, favouriteVenues } from "@/lib/favourites";
import { coversFor } from "@/lib/photos";
import { storefrontForRequest } from "@/lib/storefront";

export const dynamic = "force-dynamic";

const PRIVATE = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/**
 * The signed-in account's favourite venues that it may still see (lib/favourites.ts), the latest saved first; on a
 * storefront, only its venues. `{ ids }` for the hearts on a page; with `?detail=1`, `{ venues, covers }` for their cards:
 * each venue's id, name, area, access, amenities and resources (what a venue card shows), and its cover photo by id.
 * 401 signed out. Private to the account, never cached.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401, headers: PRIVATE });
  const venueIds = (await storefrontForRequest(req))?.venueIds;
  if (req.nextUrl.searchParams.get("detail") !== "1") return NextResponse.json({ ids: await favouriteIds(user.id, { venueIds }) }, { headers: PRIVATE });
  const venues = await favouriteVenues(user.id, { venueIds });
  const covers = await coversFor(venues.map((v) => v.id));
  return NextResponse.json(
    {
      venues: venues.map((v) => ({ id: v.id, name: v.name, area: v.area, access: v.access, amenities: v.amenities, courts: v.courts })),
      covers: Object.fromEntries(covers),
    },
    { headers: PRIVATE }
  );
}
