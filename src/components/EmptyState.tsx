import Link from "next/link";
import { ActivityTile, GlyphTile } from "@/components/Glyph";
import { MASCOT, type MascotMood } from "@/lib/mascots";

export type EmptyAction = { label: string; href?: string; onClick?: () => void };

/**
 * A list that came back empty, the same on every screen (docs/development/images.md#the-mascot):
 * the mascot in its mood (or, until its artwork exists, the activity's tile or
 * a glyph), what was not found, and where to go instead. The first way on is
 * the main one. The picture is decoration: the words say it all.
 */
export function EmptyState({
  title,
  body,
  sport,
  glyph = "generic/court",
  mood = "disappointed",
  actions = [],
}: {
  title: string;
  body?: string;
  /** The activity searched for: its tile stands in for the mascot. */
  sport?: string;
  /** A glyph to stand in for the mascot where there is no activity. */
  glyph?: string;
  mood?: MascotMood;
  actions?: EmptyAction[];
}) {
  const mascot = MASCOT[mood];
  const button = (primary: boolean) =>
    `inline-flex min-h-10 pointer-coarse:min-h-11 items-center rounded-xl px-4 text-sm font-semibold transition ${
      primary ? "bg-primary text-white hover:bg-primary-hover" : "border border-slate-300 bg-white text-slate-800 hover:border-brand-500"
    }`;
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-200 bg-white px-6 py-8 text-center" data-testid="empty-state">
      {mascot ? (
        // eslint-disable-next-line @next/next/no-img-element -- a small local picture, sized here
        <img src={mascot} alt="" width={140} height={140} className="h-32 w-auto sm:h-36" data-testid="mascot" />
      ) : sport ? (
        <ActivityTile sport={sport} size={64} />
      ) : (
        <GlyphTile name={glyph} tone="neutral" size={64} />
      )}
      <p className="max-w-md font-semibold text-slate-800">{title}</p>
      {body && <p className="max-w-md text-sm text-slate-600">{body}</p>}
      {actions.length > 0 && (
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          {actions.map((a, i) =>
            a.href ? (
              <Link key={a.label} href={a.href} className={button(i === 0)}>
                {a.label}
              </Link>
            ) : (
              <button key={a.label} type="button" onClick={a.onClick} className={button(i === 0)}>
                {a.label}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
