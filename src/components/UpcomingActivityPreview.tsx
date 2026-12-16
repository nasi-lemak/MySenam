"use client";

import { PLAYER_LIST, PLAYER_LINK, PLAYER_SECTION_TITLE } from "@/components/ui/player-surface";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ActivityGlyph } from "@/components/Glyph";
import { StatusPill } from "@/components/StatusPill";
import { useT } from "@/components/Language";
import { useMarketplaceJourney } from "@/components/PlayerJourneyLinks";
import { signedInUser } from "@/components/signed-in";
import { readJson } from "@/lib/read-response";
import type { UpcomingPreviewRow } from "@/lib/upcoming-preview";

export function UpcomingActivityPreview({ rows, learning = false }: { rows: UpcomingPreviewRow[]; learning?: boolean }) {
  const t = useT();
  if (!rows.length) return null;
  return (
    <section aria-labelledby="upcoming-preview-title" className="space-y-2" data-testid="upcoming-activity-preview">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 id="upcoming-preview-title" className={PLAYER_SECTION_TITLE}>{t(learning ? "journey.nextClasses" : "journey.nextActivities")}</h2>
        <Link href="/account#coming-up" prefetch={false} className={PLAYER_LINK}>{t("hub.activities")} →</Link>
      </div>
      <ul className={PLAYER_LIST}>
        {rows.map((row) => (
          <li key={row.key}>
            <Link href={row.link} prefetch={false} className="flex min-h-11 flex-wrap items-start gap-3 px-4 py-3 hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus">
              {row.sport && <ActivityGlyph sport={row.sport} size="1.25em" className="mt-0.5 shrink-0" />}
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-fg">{row.title}</span>
                <span className="block text-sm text-fg-muted">{row.when}</span>
                <span className="block text-sm text-fg-muted">{row.venue} · {row.who}</span>
              </span>
              {row.clash && <StatusPill tone="warning">{t("agenda.clash")}</StatusPill>}
              <span aria-hidden="true" className="text-fg-muted">›</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Only called on the class discovery page. Do not request private data for guests or storefronts.
 * Refresh after an enrolment dialog closes, as a new booking may have been made. */
export function UpcomingLearning({ enrolling }: { enrolling: boolean }) {
  const enabled = useMarketplaceJourney();
  const path = usePathname() ?? "";
  const t = useT();
  const [rows, setRows] = useState<UpcomingPreviewRow[]>([]);
  useEffect(() => {
    if (!enabled) { setRows([]); return; }
    if (enrolling) return;
    let active = true;
    const controller = new AbortController();
    signedInUser(path).then(async (user) => {
      if (!active || !user) { if (active) setRows([]); return; }
      const res = await fetch("/api/my/upcoming-preview", { cache: "no-store", signal: controller.signal });
      const data = res.ok ? await readJson(res) : null;
      if (active) setRows(Array.isArray(data?.rows) ? data.rows : []);
    }).catch(() => { if (active) setRows([]); });
    return () => { active = false; controller.abort(); };
  }, [enabled, path, enrolling, t.locale]);
  return enabled ? <UpcomingActivityPreview rows={rows} learning /> : null;
}
