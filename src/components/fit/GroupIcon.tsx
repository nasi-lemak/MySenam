import type { CapabilityGroup } from "@/lib/guide/capabilities";

/**
 * A line icon for each part of the business the capability registry groups by (the sales page's *Everything you need*
 * cards). Drawn on the same 24-unit grid and stroke as the app's glyphs (lib/icons/glyphs.ts); decoration only, as the
 * group's name is always written beside it.
 */
const PATHS: Record<CapabilityGroup, string[]> = {
  booking: ["M4 5h16v14H4z", "M12 5v14", "M4 12h16", "M8 2v3", "M16 2v3"],
  pricing: ["M3 12l9-9h8v8l-9 9z", "M15.5 8.5h.01"],
  memberships: ["M3 6h18v12H3z", "M3 10h18", "M7 15h4"],
  programmes: ["M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z"],
  access: ["M8 15a4 4 0 1 1 3.8-5.2H21v3h-2v2h-3v-2h-4.2A4 4 0 0 1 8 15z", "M7 11h.01"],
  people: ["M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z", "M2.5 20a6.5 6.5 0 0 1 13 0", "M16 4.3a3.5 3.5 0 0 1 0 6.4", "M18.5 14.5A6.5 6.5 0 0 1 21.5 20"],
  money: ["M3 7h18v12H3z", "M3 7l3-3h12l3 3", "M16 13h2"],
  communication: ["M4 5h16v11H9l-5 4z"],
  compliance: ["M6 3h9l4 4v14H6z", "M14 3v5h5", "M9 13h7", "M9 17h5"],
  "multi-branch": ["M3 21V9l6-4 6 4v12", "M15 21V12h6v9", "M2 21h20", "M7 13h4", "M7 17h4"],
  reporting: ["M4 20V10", "M10 20V4", "M16 20v-7", "M22 20H2"],
  integrations: ["M9 7V3", "M15 7V3", "M6 7h12v4a6 6 0 0 1-12 0z", "M12 17v4"],
  platform: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M3 12h18", "M12 3a14 14 0 0 1 0 18", "M12 3a14 14 0 0 0 0 18"],
};

export default function GroupIcon({ group, className = "" }: { group: CapabilityGroup; className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={`h-6 w-6 ${className}`}>
      {PATHS[group].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
