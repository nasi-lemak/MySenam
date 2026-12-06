import { ImageResponse } from "next/og";
import { BRAND } from "@/lib/brand-colours";
import { SHARE_IMAGE } from "@/lib/for-venues-seo";

/**
 * The picture a shared link to the sales page or a type page shows
 * (docs/features/venue-guide.md#sharing-and-search): the site's name, the
 * page's own heading and the line under it, and the page's address, in ink on
 * the sky field with the address on lime (ADR 0081). It states no price and no
 * claim the page does not make. Drawn with the font Next bundles, so nothing is
 * fetched to draw it; the text is in a language that font can write
 * (`shareLocale`).
 */
export function shareImage(p: { site: string; eyebrow: string; heading: string; sub: string; address: string }): ImageResponse {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: BRAND.field,
          color: BRAND.ink,
          padding: "64px 72px",
        }}
      >
        <div style={{ display: "flex", fontSize: 44, letterSpacing: -0.5 }}>{p.site}</div>
        <div style={{ display: "flex", flexDirection: "column", maxWidth: 1020 }}>
          <div style={{ display: "flex", fontSize: 30, textTransform: "uppercase", letterSpacing: 1.5 }}>{p.eyebrow}</div>
          <div style={{ display: "flex", marginTop: 18, fontSize: p.heading.length > 48 ? 60 : 76, lineHeight: 1.1, letterSpacing: -1 }}>{p.heading}</div>
          <div style={{ display: "flex", marginTop: 24, fontSize: 32, lineHeight: 1.3 }}>{p.sub}</div>
        </div>
        <div style={{ display: "flex" }}>
          <div style={{ display: "flex", background: BRAND.accent, color: BRAND.ink, borderRadius: 999, padding: "12px 28px", fontSize: 28 }}>{p.address}</div>
        </div>
      </div>
    ),
    // The picture follows the site's name and settings, so it is kept a day, not for good.
    { ...SHARE_IMAGE, headers: { "cache-control": "public, max-age=86400" } }
  );
}
