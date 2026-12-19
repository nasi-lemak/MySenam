import { logAction } from "@/lib/activity";
import { NextRequest, NextResponse } from "next/server";
import { readMinute } from "@/lib/api";
import { isMinute } from "@/lib/interval";
import { requireAdmin, requireOwner } from "@/lib/admin-auth";
import { createVenue, getVenue, setVenuePin } from "@/lib/store";
import { inCountry, readPoint } from "@/lib/geo";
import { region } from "@/lib/region";

export const dynamic = "force-dynamic";

const FIELDS = ["name", "area", "address", "phone"] as const;

export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin instanceof NextResponse) return admin;
  const denied = requireOwner(admin);
  if (denied) return denied;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const input = (body ?? {}) as Record<string, unknown>;

  for (const field of FIELDS) {
    const value = input[field];
    if (typeof value !== "string" || value.trim().length < 2)
      return NextResponse.json({ error: `A valid ${field} is required.` }, { status: 400 });
  }

  // Usual hours: minutes of the day or HH:MM (openHour and closeHour, the older form); checked in lib/week-hours.ts.
  const hours: { openMin?: number; closeMin?: number } = {};
  for (const [field, older] of [["openMin", "openHour"], ["closeMin", "closeHour"]] as const) {
    if (input[field] === undefined && input[older] === undefined) continue;
    const value = readMinute(input, field, older);
    if (!isMinute(value))
      return NextResponse.json({ error: "Opening hours are times of day, from midnight to 4 AM the next morning." }, { status: 400 });
    hours[field] = value;
  }

  // Where it is on the map, if it was put in as it was added: both, or neither, and inside the country (as a venue's own pin).
  let pin: { lat: number; lng: number } | null = null;
  if (input.lat !== undefined || input.lng !== undefined) {
    pin = readPoint(input.lat, input.lng);
    if (!pin) return NextResponse.json({ error: "Drop the pin on the map where the venue is." }, { status: 400 });
    if (!inCountry(pin)) return NextResponse.json({ error: `The pin is outside ${region().name}.` }, { status: 400 });
  }

  const result = await createVenue({
    name: input.name as string,
    area: input.area as string,
    address: input.address as string,
    phone: input.phone as string,
    ...hours,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409 });
  if (pin) await setVenuePin(result.venue.id, pin);
  await logAction(admin, { venueId: result.venue.id, action: "venue.added", detail: `Added the venue ${result.venue.name} (platform)` });
  return NextResponse.json({ venue: pin ? ((await getVenue(result.venue.id)) ?? result.venue) : result.venue }, { status: 201 });
}
