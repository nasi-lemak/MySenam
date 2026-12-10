/**
 * One request for screens that ask the same thing at once (SYS-P1): two panels of the staff dashboard that read the
 * same address while the first answer is still on its way share that answer, each given its own copy, rather than
 * asking the server twice (the waiting applications and the bookings flagged after an approval was taken back both
 * read `GET /api/admin/approvals?venueId=&waiting=1`). Once the answer is in, the next request asks again: this is not
 * a cache, and nothing stale is ever served. Browser only; GET only, never stored.
 */
const inFlight = new Map<string, Promise<Response>>();

export function sharedGet(url: string): Promise<Response> {
  let pending = inFlight.get(url);
  if (!pending) {
    pending = fetch(url, { cache: "no-store" });
    inFlight.set(url, pending);
    const forget = () => {
      if (inFlight.get(url) === pending) inFlight.delete(url);
    };
    pending.then(forget, forget);
  }
  // Each caller reads its own copy of the body.
  return pending.then((res) => (typeof res.clone === "function" ? res.clone() : res));
}
