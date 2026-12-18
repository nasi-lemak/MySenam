"use client";

import { useEffect, useState } from "react";

/** A display clock, not authority. The server still rejects expired requests
 * and grants. Render nothing time-dependent until the browser mounts. */
export function useRecruitmentClock(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export function recruitmentMinutesLeft(deadline: number | null, now: number | null): number | null {
  return deadline === null || now === null ? null : Math.max(0, Math.ceil((deadline - now) / 60_000));
}
