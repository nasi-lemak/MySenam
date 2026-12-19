"use client";

import Link from "next/link";
import { ActivityGlyph } from "@/components/Glyph";
import { playSportCookie } from "@/lib/play-sport-cookie";

export interface PlaySportChip {
  /** The sport's id; null for all sports. */
  sport: string | null;
  name: string;
  href: string;
  on: boolean;
}

/**
 * The hub's sport chips (docs/features/matchmaking.md#play-the-hub): links, so they work without script and each view
 * is an address; the one shown is marked `aria-current` and drawn filled, not by colour alone. Which is shown is the
 * server's decision (the address, then the person's own recent play, then the sport last chosen by hand, then all), so
 * the page is drawn once and nothing switches after it loads. A chip chosen by hand also remembers the choice, with the
 * one cookie writer (`playSportCookie`), for the next visit to Play or Games.
 */
export function PlaySportChips({ label, chips }: { label: string; chips: PlaySportChip[] }) {
  const remember = (sport: string | null) => {
    try {
      document.cookie = playSportCookie(sport, { secure: window.location.protocol === "https:" });
    } catch {
      // No cookies: the choice is not remembered, and the link still goes where it says.
    }
  };
  return (
    <nav aria-label={label} data-testid="play-sport-chips">
      <ul className="flex flex-wrap gap-2">
        {chips.map((c) => (
          <li key={c.sport ?? "all"}>
            <Link
              href={c.href}
              scroll={false}
              onClick={() => remember(c.sport)}
              aria-current={c.on ? "true" : undefined}
              className={`inline-flex min-h-10 pointer-coarse:min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors motion-reduce:transition-none ${
                c.on ? "bg-brand-600 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:ring-brand-400"
              }`}
            >
              {c.sport && <ActivityGlyph sport={c.sport} />}
              {c.name}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
