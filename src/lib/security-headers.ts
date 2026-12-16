import { tileOrigins } from "./map-config";

/**
 * Headers sent with every response.
 *
 * The content security policy names where anything may come from: scripts
 * only those this response carries a fresh nonce for (and what they load),
 * styles and requests only from this site; images from here, the map's tile
 * provider (named from lib/map-config.ts, so a change of provider changes the
 * policy with it) and any HTTPS address (venue photos may sit in a bucket);
 * no plugins; and no other site may frame a page, which stops a booking or
 * payment screen being dressed up inside someone else's.
 *
 * The nonce is made per request in the middleware (src/middleware.ts), which
 * sends the policy; Next.js puts it on its own scripts, as every page already
 * renders on request (the root layout reads the language cookie). A script
 * injected into a page has no nonce, so the browser will not run it.
 * `'unsafe-inline'` and `https:` stay only for browsers too old for nonces
 * and `'strict-dynamic'`, which ignore them otherwise. Inline styles are still
 * allowed: a style cannot run code.
 */
import { VECTOR_MAP_ENABLED, vectorMapPolicy } from "./vector-map-config";
import { GOOGLE_EMBED_ENABLED } from "./google-embed";

export function contentSecurityPolicy(nonce: string, dev = process.env.NODE_ENV !== "production"): string {
  const vector = vectorMapPolicy(VECTOR_MAP_ENABLED);
  return [
    "default-src 'self'",
    // React in development evaluates code; production does not.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-inline' https:${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${tileOrigins().join(" ")} https:`,
    "font-src 'self' data:",
    `connect-src 'self'${vector.connect}${dev ? " ws: wss:" : ""}`,
    ...(vector.worker ? [vector.worker] : []),
    ...(GOOGLE_EMBED_ENABLED ? ["frame-src 'self' https://www.google.com"] : []),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** A nonce: 128 random bits, base64, from Web Crypto (the middleware runs at the edge). */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

/** The rest, the same on every response (next.config.ts); the policy above comes from the middleware. */
export function securityHeaders(): { key: string; value: string }[] {
  return [
    // Older browsers that do not read frame-ancestors.
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // Where it is near: the only device feature the site asks for (and the camera, on the staff dashboard only: below).
    { key: "Permissions-Policy", value: PERMISSIONS_POLICY },
    // A year of HTTPS only. Browsers ignore it over plain HTTP, so a local
    // install is unaffected. Not for sub-domains: a storefront may be a
    // venue's own domain, whose other sites are not ours to bind. Not
    // preloaded: that is a choice for the owner.
    { key: "Strict-Transport-Security", value: "max-age=31536000" },
  ];
}

/** Device features: where it is near (geolocation, for *near me*), and nothing else. */
const PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=(self), payment=()";

/** The staff dashboard's pages, where the desk scans a customer's QR code with the device's camera (ADR 0097). */
export const STAFF_CAMERA_SOURCE = "/admin/:path*";

/**
 * The same device features on the staff dashboard, with this site's own use of the camera added for *Scan to check in*;
 * every other page keeps the camera off. Sent after `securityHeaders`, so it replaces that one header there.
 */
export function staffCameraHeaders(): { key: string; value: string }[] {
  return [{ key: "Permissions-Policy", value: PERMISSIONS_POLICY.replace("camera=()", "camera=(self)") }];
}

/**
 * Pages drawn on the server for one person, or whose address is a link's secret: never kept by a browser's or a shared
 * cache, and their address never sent on as a referrer, not even to this site, where a proxy's log could keep it. Sent
 * after `securityHeaders`, so they replace that one header there.
 *
 * - My Booking (`/my-booking`, B98), for whoever proves the booking is theirs, by its signed link or by their account.
 * - A group plan (`/plan/:id`), a split's page (`/split/:token`) and a booking's check-in QR page (`/checkin/:token`):
 *   each address is the link's secret (docs/features/group-planning.md).
 * - The account's plans (`/my-plans`) and *Make it happen* (`/make-it-happen`), drawn with the signed-in account's own
 *   plans, saved searches and venue-demand consents.
 */
export const PRIVATE_PAGE_SOURCES = ["/my-booking", "/plan/:id", "/split/:token", "/checkin/:token", "/my-plans", "/make-it-happen"] as const;

/**
 * Pages whose own metadata asks for no referrer (`referrer: "no-referrer"`, a `<meta name="referrer">`), as their address
 * carries a sign-up, reset or invitation token; with the pages above, every page that sends no referrer (checked against
 * the pages' metadata by `tests/map-config.test.ts`). Each covers the pages under it.
 */
export const NO_REFERRER_META_PAGES = ["/register", "/reset-password", "/player-invitation", "/partner-invitation", "/guest-invitation"] as const;

/** A path pattern of `next.config.ts` (`/plan/:id`, `/admin/:path*`) as a test of a pathname. */
function sourcePattern(source: string): RegExp {
  const body = source
    .split("/")
    .map((part) => (part === ":path*" ? "(?:/.*)?" : part.startsWith(":") ? "/[^/]+" : part ? `/${part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}` : ""))
    .join("");
  return new RegExp(`^${body}/?$`);
}

/**
 * Whether a page sends no referrer at all: one drawn for one person or whose address is a link's secret. No such page
 * carries the map (components/PinMap.tsx, ADR 0114; tests/map-config.test.ts): its address must reach no other site,
 * and nor should the fact that its visitor looked at a place.
 */
export function sendsNoReferrer(pathname: string): boolean {
  return (
    PRIVATE_PAGE_SOURCES.some((source) => sourcePattern(source).test(pathname)) ||
    NO_REFERRER_META_PAGES.some((page) => pathname === page || pathname.startsWith(`${page}/`))
  );
}

export function privatePageHeaders(): { key: string; value: string }[] {
  return [
    { key: "Cache-Control", value: "private, no-store" },
    { key: "Referrer-Policy", value: "no-referrer" },
  ];
}

/**
 * The policy on a supporting document handed out by the app (an approval
 * application's PDF or image; lib/approval-documents.ts): nothing may load or
 * run, the document is sandboxed as if from another origin, and nothing may
 * frame it. A PDF is sent as an attachment besides, so the browser saves it
 * rather than opening it in this site's origin.
 */
export const DOCUMENT_POLICY = "default-src 'none'; img-src 'self'; sandbox; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

/** Where those documents are served (the customer's, the dashboard's and a coach's link). */
export const DOCUMENT_PATH = /^\/api\/(my\/approvals|admin\/approvals|my\/reviews)\/document$/;
