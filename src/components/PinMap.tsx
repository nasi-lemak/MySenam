"use client";

import { useCallback, useState } from "react";
import dynamic from "next/dynamic";
import LeafletPinMap from "./LeafletPinMap";
import { VECTOR_MAP_ENABLED } from "@/lib/vector-map-config";
import type { MapPoint, MapDestination } from "./LeafletPinMap";

export type { MapPoint, MapDestination } from "./LeafletPinMap";
export { TILES, googleMapsLink, streetViewLink } from "./LeafletPinMap";
export interface PinMapProps {
  pin: MapPoint | null;
  onPin?: (p: MapPoint) => void;
  found?: MapPoint | null;
  focus?: MapPoint | null;
  height?: number;
  destinations?: readonly MapDestination[];
}

const VectorPinMap = dynamic(() => import("./VectorPinMap"), { ssr: false });

/** The existing application contract stays stable; fallback retains the same controlled pin. */
export default function PinMap(props: PinMapProps) {
  const [fallback, setFallback] = useState(false);
  const fail = useCallback(() => setFallback(true), []);
  if (!VECTOR_MAP_ENABLED || fallback) return <LeafletPinMap {...props} />;
  return <VectorPinMap {...props} onFailure={fail} />;
}
