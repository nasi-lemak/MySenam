"use client";

import { useEffect, useRef } from "react";

/** Where a count goes (app/api/venue-sales/count): today's total for the event and subject, and nothing about who. */
export const COUNT_URL = "/api/venue-sales/count";

export interface SalesBeacon {
  event: string;
  subject: string;
}

/** A browser asking not to be tracked (Global Privacy Control, Do Not Track) sends nothing; the server would not count it either. */
function declined(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  const win = window as Window & { doNotTrack?: string };
  return nav.globalPrivacyControl === true || nav.doNotTrack === "1" || win.doNotTrack === "1";
}

/**
 * One count by `navigator.sendBeacon`, as plain text so no browser asks first, and a page being left does not stop it.
 * A browser without it counts nothing. Never an error on the page.
 */
export function sendCount(beacon: SalesBeacon): void {
  try {
    if (declined() || typeof navigator.sendBeacon !== "function") return;
    navigator.sendBeacon(COUNT_URL, JSON.stringify({ event: beacon.event, subject: beacon.subject }));
  } catch {
    // Counting is never worth a broken page.
  }
}

/** A click on anything marked `data-count="cta:<id>"`, or inside it. */
function countClick(e: MouseEvent): void {
  const target = e.target instanceof Element ? e.target : null;
  const value = target?.closest("[data-count]")?.getAttribute("data-count");
  if (!value) return;
  const at = value.indexOf(":");
  if (at > 0) sendCount({ event: value.slice(0, at), subject: value.slice(at + 1) });
}

/**
 * The venue sales pages counting themselves (ADR 0100, docs/features/venue-guide.md#counting-the-sales-page): the
 * `beacons` the server drew the page with (the view, and a fit result for each kind chosen) once for each page shown,
 * and every click on a call to action marked `data-count`, by one listener on the document. Draws nothing, sets no
 * cookie, stores nothing in the browser. Without script nothing is counted, and drawing the page writes nothing.
 */
export default function SalesCount({ beacons }: { beacons: SalesBeacon[] }) {
  const key = beacons.map((b) => `${b.event}:${b.subject}`).join("|");
  const sent = useRef<string | null>(null);

  useEffect(() => {
    // Once for each page shown: an effect run twice in development, or the same props drawn again, sends nothing more.
    if (sent.current === key) return;
    sent.current = key;
    for (const part of key.split("|")) {
      const at = part.indexOf(":");
      if (at > 0) sendCount({ event: part.slice(0, at), subject: part.slice(at + 1) });
    }
  }, [key]);

  useEffect(() => {
    document.addEventListener("click", countClick, true);
    return () => document.removeEventListener("click", countClick, true);
  }, []);

  return null;
}
