/** Submission channel, NOT the original data licence or proof of location. */
export type VenuePinSource = "unknown" | "venue-submitted" | "application-submitted";
export type ArrivalCoordinateOrigin = {
  source: "unknown" | "venue-submitted";
  /** Editing control reported by the client; not a verified data source. */
  reportedMethod?: "map" | "manual";
};

export function readVenuePinSource(value: unknown): VenuePinSource {
  return value === "venue-submitted" || value === "application-submitted" ? value : "unknown";
}

export function readArrivalCoordinateOrigin(value: unknown): ArrivalCoordinateOrigin | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  if (Object.keys(raw).some(k => k !== "source" && k !== "reportedMethod")) return undefined;
  if (raw.source !== "unknown" && raw.source !== "venue-submitted") return undefined;
  if (raw.reportedMethod !== undefined && raw.reportedMethod !== "map" && raw.reportedMethod !== "manual") return undefined;
  return { source: raw.source, ...(raw.reportedMethod === "map" || raw.reportedMethod === "manual" ? { reportedMethod: raw.reportedMethod } : {}) };
}
