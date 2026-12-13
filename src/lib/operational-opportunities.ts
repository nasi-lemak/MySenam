/** Aggregate observations for manager review, not forecasts, debt due dates,
 * or automatic actions. The caller provides venue-local dates and capacity. */
export interface CollectionDay { date: string; amount: number; bookings: number }
export interface CollectionOpportunity { amount: number; bookings: number; reviewDate: string }
export interface ResourceObservation {
  id: number;
  name: string;
  sport: string;
  capacity: number;
  used: number;
  available: number;
  fraction: number;
  peerCount: number;
  peerFraction: number;
}
export interface OperationalOpportunities {
  asOf: string;
  expiryThrough: string;
  collections: CollectionOpportunity | null;
  membershipsExpiring: number;
  passes: { passes: number; minutes: number; entries: number };
  resource: ResourceObservation | null;
}
export function completedCollections(days: readonly CollectionDay[], today: string): CollectionOpportunity | null {
  const past = days.filter((d) => d.date < today && Number.isFinite(d.amount) && d.amount > 0 && Number.isInteger(d.bookings) && d.bookings > 0);
  if (!past.length) return null;
  const top = [...past].sort((a,b) => b.amount - a.amount || a.date.localeCompare(b.date))[0];
  return { amount: Math.round(past.reduce((n,d) => n+d.amount,0)*100)/100, bookings: past.reduce((n,d)=>n+d.bookings,0), reviewDate: top.date };
}
interface ResourceUse {
  id: number; name: string; sport: string; capacity: number;
  soldHours: number; inUseHours: number; sellableHours: number;
}
/** Same configured primary sport, capacity and approximately comparable
 * availability (within 25%). At least two peers, at least 20 available hours
 * each and a 20 percentage-point gap against weighted peers. Never compare
 * combined exclusive offers or classify low bookings on occupied linked floor.
 */
export function resourceOpportunity(resources: readonly ResourceUse[], floor: ReadonlySet<number>): ResourceObservation | null {
  const eligible = resources.filter((r) => (r.capacity > 1 || floor.has(r.id)) && Number.isFinite(r.sellableHours) && r.sellableHours >= 20)
    .map((r) => ({ ...r, used: r.capacity > 1 ? r.soldHours : r.inUseHours }))
    .filter((r) => Number.isFinite(r.used) && r.used >= 0 && r.used <= r.sellableHours);
  const candidates: ResourceObservation[] = [];
  for (const r of eligible) {
    const peers = eligible.filter((p) => p.id !== r.id && p.sport === r.sport && p.capacity === r.capacity && Math.min(p.sellableHours, r.sellableHours) / Math.max(p.sellableHours, r.sellableHours) >= 0.75);
    if (peers.length < 2) continue;
    const peerFraction = peers.reduce((s,p)=>s+p.used,0)/peers.reduce((s,p)=>s+p.sellableHours,0);
    const fraction = r.used/r.sellableHours;
    if (peerFraction - fraction < 0.2 - 1e-9 || fraction > 0.4) continue;
    candidates.push({ id:r.id, name:r.name, sport:r.sport, capacity:r.capacity, used:r.used, available:r.sellableHours, fraction, peerCount:peers.length, peerFraction });
  }
  return candidates.sort((a,b)=>(b.peerFraction-b.fraction)-(a.peerFraction-a.fraction) || a.id-b.id)[0] ?? null;
}
