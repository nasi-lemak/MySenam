import type { RealScreen } from "@/lib/guide/public/model";
import { SHOTS } from "./shots";

/**
 * A journey step's real screen: the application at the demo venue, its data invented, in place of the illustration
 * where one was taken (`real` on the step, docs/features/venue-guide.md#the-screens). Labelled as such, never as the
 * reader's own venue. Loaded only when the step is open and near the screen.
 */
export default function RealScreenFigure({ name, alt, label }: { name: RealScreen; alt: string; label: string }) {
  const shot = SHOTS[name];
  return (
    <figure className="m-0 overflow-hidden rounded-xl border border-slate-300 bg-slate-50 shadow-sm">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={shot.src} width={shot.width} height={shot.height} alt={alt} loading="lazy" decoding="async" className="block h-auto w-full" />
      <figcaption className="border-t border-slate-200 bg-white px-3 py-2 text-xs">
        <span className="rounded-full border border-slate-300 px-2 py-0.5 text-slate-600">{label}</span>
      </figcaption>
    </figure>
  );
}
