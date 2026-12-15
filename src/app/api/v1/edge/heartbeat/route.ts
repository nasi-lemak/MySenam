import { NextRequest, NextResponse } from "next/server";
import { apiCaller } from "@/lib/api-keys";
import { parseEdgeReport, receiveEdgeReport } from "@/lib/edge-health";

export const dynamic = "force-dynamic";
const reply = (body: object, status = 200, retry?: string) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "no-store", ...(retry ? { "Retry-After": retry } : {}) },
});
/**
 * A gateway's latest cycle (docs/integrations/external-api.md#edge-gateway-monitoring): from the gateway's own health key
 * (scope `health`, ADR 0106), or from the venue-wide occupancy key a gateway was registered with before gateways had keys of
 * their own (still accepted, listed as broad). No other key reports, and nothing is sent back but whether it was taken.
 */
export async function POST(req: NextRequest) {
  const caller = await apiCaller(req, "health");
  if (caller instanceof NextResponse) return caller;
  // Higher-scope keys cannot impersonate a dedicated gateway (apiCaller lets only a health or occupancy key through).
  if ((caller.scope !== "health" && caller.scope !== "occupancy") || caller.suspended) return reply({ error: "Registered occupancy key required." }, 403);
  if (Number(req.headers.get("content-length")) > 8192) return reply({ error: "Report too large." }, 413);
  // Read a bounded stream, including requests with no Content-Length.
  const reader = req.body?.getReader();
  if (!reader) return reply({ error: "Report required." }, 400);
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 8192) { await reader.cancel(); return reply({ error: "Report too large." }, 413); }
      chunks.push(value);
    }
  } catch { return reply({ error: "Invalid report." }, 400); }
  finally { reader.releaseLock(); }
  let raw: unknown;
  try { raw = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return reply({ error: "Invalid report." }, 400); }
  const report = parseEdgeReport(raw);
  if (!report) return reply({ error: "Invalid report." }, 400);
  const result = await receiveEdgeReport(caller.venueId, caller.keyId, report);
  if (result === "missing") return reply({ error: "Gateway not registered." }, 403);
  if (result === "limited") return reply({ error: "Report too soon." }, 429, "10");
  return reply({ ok: true });
}
