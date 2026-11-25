/**
 * Where each booking came from (docs/features/reporting.md#where-bookings-came-from; migration 0386).
 *
 * Each booking keeps the channel it came through and, from the venue's own link, an optional campaign tag. The
 * channel is set where it is known for certain: the counter and the API by who is booking, server-side; a booking
 * online by what the page that started it says (`?via=` on the links MySenam's own pages and the venue's own link
 * carry, or the venue's storefront host), checked against the list here, and `other` when nothing is said or what is
 * said is not on it. Nothing here sets a cookie, loads a script or reads anything about the person: a link says where
 * it is from, and that is all. A channel or a tag changes no price and no permission, so a customer gains nothing
 * by changing one.
 */

/** Every channel a booking can be recorded with. */
export const BOOKING_CHANNELS = ["marketplace", "venue_link", "shared", "counter", "api", "other"] as const;
export type BookingChannel = (typeof BOOKING_CHANNELS)[number];

/** Each channel in English, for the spreadsheet export (lib/export.ts); a booking with none is "Not recorded". */
export const CHANNEL_LABELS: Record<BookingChannel, string> = {
  marketplace: "Marketplace search",
  venue_link: "Venue's own link",
  shared: "Shared link",
  counter: "Counter",
  api: "API",
  other: "Other",
};
export const NOT_RECORDED = "Not recorded";

/** The channels a link may say (`?via=`): the counter and the API are known server-side, never taken from a request. */
export const LINK_CHANNELS = ["marketplace", "venue_link", "shared"] as const;
export type LinkChannel = (typeof LINK_CHANNELS)[number];

/** The query keys: the channel a link says, and the venue's own campaign tag. */
export const VIA_PARAM = "via";
export const TAG_PARAM = "c";

/** A campaign tag: letters, digits, dashes and underscores, up to 40 characters, once lower-cased. */
const TAG = /^[a-z0-9_-]{1,40}$/;

/** What a booking records of where it came from. */
export interface BookingSource {
  channel: BookingChannel;
  /** The venue's own campaign tag, with a `venue_link` booking only. */
  tag: string | null;
}

/** The first value of a query parameter, or the value itself. */
function one(raw: unknown): unknown {
  return Array.isArray(raw) ? raw[0] : raw;
}

/** A link's `via`, if it is one a link may say; null for anything else. */
export function readVia(raw: unknown): LinkChannel | null {
  const v = one(raw);
  return typeof v === "string" && (LINK_CHANNELS as readonly string[]).includes(v) ? (v as LinkChannel) : null;
}

/** A campaign tag, lower-cased, if it is one; null for anything else (dropped, never trimmed into shape). */
export function readTag(raw: unknown): string | null {
  const v = one(raw);
  if (typeof v !== "string") return null;
  const tag = v.toLowerCase();
  return TAG.test(tag) ? tag : null;
}

/**
 * Where a booking made online came from: the venue's storefront host is its own link whatever the link says;
 * otherwise what the link says, or `other`. The tag is kept with a `venue_link` booking only.
 */
export function onlineSource(input: { via?: unknown; tag?: unknown; onStorefront?: boolean }): BookingSource {
  const channel: BookingChannel = input.onStorefront ? "venue_link" : (readVia(input.via) ?? "other");
  return { channel, tag: channel === "venue_link" ? readTag(input.tag) : null };
}

/**
 * The source written with a booking. The API's and the counter's are known by who is booking, whatever else is
 * said, bar `other` from staff (bookings brought across by an import, made at no counter). Online, the caller's
 * (checked by `onlineSource`), or `other` where it gives none.
 */
export function sourceFor(madeOn: "customer" | "staff" | "api", given?: BookingSource | null): BookingSource {
  if (madeOn === "api") return { channel: "api", tag: null };
  if (madeOn === "staff") return { channel: given?.channel === "other" ? "other" : "counter", tag: null };
  if (!given || !(BOOKING_CHANNELS as readonly string[]).includes(given.channel) || given.channel === "counter" || given.channel === "api")
    return { channel: "other", tag: null };
  return { channel: given.channel, tag: given.channel === "venue_link" ? readTag(given.tag) : null };
}

/** The query to add to a link to say where it is from (`via=…`, and `c=…` for a tag): empty for `other`. */
export function sourceQuery(channel: LinkChannel, tag?: string | null): string {
  const q = new URLSearchParams({ [VIA_PARAM]: channel });
  const kept = channel === "venue_link" ? readTag(tag) : null;
  if (kept) q.set(TAG_PARAM, kept);
  return q.toString();
}

/** A path with the source's query added, after any query it already has. */
export function withSource(path: string, channel: LinkChannel, tag?: string | null): string {
  const hash = path.indexOf("#");
  const [base, frag] = hash === -1 ? [path, ""] : [path.slice(0, hash), path.slice(hash)];
  return `${base}${base.includes("?") ? "&" : "?"}${sourceQuery(channel, tag)}${frag}`;
}
