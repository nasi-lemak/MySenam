import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/rate-limit";
import { submitApplication, tellExistingApplicant } from "@/lib/applications";
import { isMarketplace } from "@/lib/mode";
import { countSalesEventQuietly } from "@/lib/venue-sales-counts";
import { normaliseFit } from "@/lib/guide/answer-schema";

export const dynamic = "force-dynamic";

/** Whether the application came with a choice from the public guide that the application kept. */
function carriesFit(raw: unknown): boolean {
  const fit = normaliseFit(raw);
  return fit.ok && fit.fit !== null;
}

/** A venue asking to join. Only a marketplace takes them. */
export async function POST(req: NextRequest) {
  if (!isMarketplace()) return NextResponse.json({ error: "Not found." }, { status: 404 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const input = (body ?? {}) as Record<string, unknown>;
  const fields = ["businessName", "area", "address", "venuePhone", "contactName", "email", "password"] as const;
  for (const f of fields)
    if (typeof input[f] !== "string")
      return NextResponse.json({ error: "Please fill in every field." }, { status: 400 });
  if (input.message !== undefined && typeof input.message !== "string")
    return NextResponse.json({ error: "The message must be text." }, { status: 400 });
  // A field no person sees: a form that fills it in is a script.
  if (typeof input.website === "string" && input.website !== "")
    return NextResponse.json({ ok: true, emailSent: true }, { status: 201 });

  const limited = await rateLimit(req, "register");
  if (limited) return limited;

  const result = await submitApplication({
    businessName: input.businessName as string,
    area: input.area as string,
    address: input.address as string,
    venuePhone: input.venuePhone as string,
    contactName: input.contactName as string,
    email: input.email as string,
    password: input.password as string,
    message: input.message as string | undefined,
    lat: input.lat,
    lng: input.lng,
    googlePlaceId: input.googlePlaceId,
    quickFillToken: input.quickFillToken,
    locationLater: input.locationLater,
    addressDetails: input.addressDetails,
    // What the visitor chose in the public guide, if they did: checked and kept by submitApplication.
    fit: input.fit,
  });
  // An address that is already a staff account, or has a sign-up waiting, gets the answer a new one does, and an email saying
  // what it can do: the page never says whether an address belongs to somebody who works at a venue.
  if (!result.ok && result.code === "EMAIL_KNOWN" && (await tellExistingApplicant(input.email as string, input.contactName as string)))
    return NextResponse.json({ ok: true, emailSent: true }, { status: 201 });
  if (!result.ok) return NextResponse.json({ error: result.error, ...(result.code === "LOCATION_LOOKUP_EXPIRED" ? { code: result.code } : {}) }, { status: 400 });
  // One more application in the sales pages' daily totals (ADR 0100), once it is made and apart from it: a count that
  // fails is logged and never refuses the application. Whether it carried a choice from the pages; nothing about who.
  await countSalesEventQuietly("register-done", carriesFit(input.fit) ? "fit" : "plain");
  // Whether to tell them to look for a link in their email.
  return NextResponse.json({ ok: true, emailSent: result.emailSent }, { status: 201 });
}
