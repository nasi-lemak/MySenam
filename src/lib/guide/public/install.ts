import { offeredGateways } from "../../gateways";
import { region } from "../../region";

/**
 * The capabilities this install does not offer, for the sales page (docs/features/venue-guide.md#the-sales-page):
 * paying online through a gateway the install does not let venues connect (`offeredGateways`), and what goes with it,
 * and MyInvois outside Malaysia. Server-only; the registry itself stays the same for every install.
 */
export function notOfferedHere(): Set<string> {
  const offered = new Set<string>(offeredGateways().map((g) => g.id));
  const out = new Set<string>();
  if (!offered.has("billplz")) for (const id of ["pay-online-billplz", "billplz-refunds"]) out.add(id);
  if (!offered.has("stripe")) out.add("pay-online-stripe");
  if (region().country !== "MY") out.add("e-invoicing");
  return out;
}
