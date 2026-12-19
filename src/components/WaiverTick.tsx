"use client";

import { readJson } from "@/lib/read-response";
import { useEffect, useState } from "react";
import { useT } from "@/components/Language";

/**
 * The box to tick for a venue's waiver (lib/waivers.ts), with the waiver a
 * click away. Nothing at all where the venue asks for none, or where everybody
 * the booking is for has agreed to it as it stands: the venue tells a
 * signed-in account that of itself and the people it manages, by a number it
 * has proved (`/api/venues/[id]/waiver`), never anybody else, so a stranger is
 * still shown the box. `self` is whether the account takes part itself;
 * `people` the people it manages who do. `asked`: the page already knows the
 * box is needed (the door's check-in says so, lib/entries.ts), so it is shown
 * without asking again, and never missing where the page waits for it.
 */
export default function WaiverTick({
  venueId,
  venueName,
  checked,
  onChange,
  self = true,
  people = [],
  asked = false,
}: {
  venueId: number;
  venueName: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  self?: boolean;
  people?: number[];
  asked?: boolean;
}) {
  const t = useT();
  const [found, setFound] = useState(false);
  const asks = asked || found;
  const who = `self=${self ? 1 : 0}${people.length > 0 ? `&people=${people.join(",")}` : ""}`;

  useEffect(() => {
    if (asked) return;
    let live = true;
    fetch(`/api/venues/${venueId}/waiver?${who}`, { cache: "no-store" })
      .then((res) => (res.ok ? readJson(res) : null))
      .then((data) => live && setFound(!!data?.waiver && data.agreed !== true))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [venueId, who, asked]);

  if (!asks) return null;
  return (
    <label className="mt-2 flex items-start gap-2 text-xs text-slate-700">
      <input type="checkbox" required checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 accent-brand-600" />
      <span>
        {t("form.waiverAgree", { venue: venueName })}{" "}
        <a href={`/venue/${venueId}/waiver`} target="_blank" rel="noreferrer" className="font-medium text-brand-700 underline">
          {t("form.waiverRead")}
        </a>
      </span>
    </label>
  );
}
