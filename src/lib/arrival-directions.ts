// Directions links, apart from lib/venue-arrival.ts's checks of what staff save, so the pages that draw them
// (components/GettingHere.tsx, on My Booking in the browser) carry only this. The next-session card's single button is
// lib/directions-url.ts.

function degrees(value: unknown, limit: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;
}

/**
 * Turn-by-turn links to one destination: its own pin when it has one, else the venue's address (never a guessed pin).
 * Google Maps' directions URL, Apple Maps' `daddr` (which every Apple Maps version opens as directions) and, for a
 * pin only, Waze's `ll` with `navigate=yes`; a pin is written as plain decimal degrees, which all three read.
 */
export function arrivalDirections(destination: { lat?: number | null; lng?: number | null; address?: string | null }) {
  const { lat, lng } = destination;
  const pin = degrees(lat, 90) && degrees(lng, 180) ? `${lat},${lng}` : null;
  const location = pin ?? destination.address?.trim();
  if (!location) return [];
  const encoded = pin ?? encodeURIComponent(location);
  return [
    { label: "Google Maps", href: `https://www.google.com/maps/dir/?api=1&destination=${encoded}` },
    { label: "Apple Maps", href: `https://maps.apple.com/?daddr=${encoded}` },
    ...(pin ? [{ label: "Waze", href: `https://waze.com/ul?ll=${pin}&navigate=yes` }] : []),
  ];
}
