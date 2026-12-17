"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PLAYER_LINK } from "@/components/ui/player-surface";
import { readJson } from "@/lib/read-response";
import { ActivityGlyph } from "@/components/Glyph";
import { CantCome } from "@/components/CantCome";
import { useT } from "@/components/Language";
import { bookingWhat } from "@/lib/booking-words";
import { formatMinute } from "@/lib/interval";
import { shortDate } from "@/lib/region";
import type { FamilySession } from "@/lib/family-bookings";
import type { Sport } from "@/lib/types";
import "@/lib/phrases/account";

/**
 * A family's sessions on My Booking, or links from the account agenda (lib/family-bookings.ts; docs/features/booking.md#a-familys-sessions): what is coming up
 * for the children this account is a live guardian of, whoever booked it, soonest first. Each names only this guardian's own
 * children on it, what it is (a class, a lesson with its coach, or a court), and whether this account booked it; never the booking's code, its price or who else made it. A class place
 * somebody else booked offers can't come as a notice, and before the cutoff moving it where the class allows (components/CantCome.tsx); the account's own bookings are acted on from
 * their cards above. Nothing is shown to an account that is nobody's guardian, or whose children have nothing coming up.
 */
export default function FamilySessions({ linksOnly = false }: { linksOnly?: boolean }) {
  const t = useT();
  const [sessions, setSessions] = useState<FamilySession[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/my/family", { cache: "no-store" });
      setSessions(res.ok ? (((await readJson(res)).sessions as FamilySession[]) ?? []) : []);
    } catch {
      setSessions([]);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  // The agenda can link here before the private session list has loaded.
  useEffect(() => {
    if (linksOnly || !sessions?.length) return;
    const scroll = () => {
      const hash = window.location.hash;
      if (!/^#family-session-\d+$/.test(hash)) return;
      if (!sessions.some(s => hash === `#family-session-${s.bookingId}`)) return;
      document.getElementById(hash.slice(1))?.scrollIntoView?.({ block: "start" });
    };
    scroll();
    window.addEventListener("hashchange", scroll);
    return () => window.removeEventListener("hashchange", scroll);
  }, [linksOnly, sessions]);

  if (!sessions || sessions.length === 0) return null;
  return (
    <section data-testid="family-sessions">
      <h2 className="text-lg font-bold">{t("fam.title")}</h2>
      <p className="mt-1 text-xs text-slate-600">{t("fam.intro")}</p>
      {notice && (
        <p role="status" className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
          {notice}
        </p>
      )}
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {sessions.map((s) => (
          <li key={s.bookingId} id={`family-session-${s.bookingId}`} className="scroll-mt-4 rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm" data-testid="family-session">
            <div className="font-semibold">{s.names.join(", ")}</div>
            <div className="mt-1">
              <ActivityGlyph sport={s.sport as Sport} /> {/* A class and its room, a lesson with its coach and court (B144), or the court. */}
              {bookingWhat(t, { classTitle: s.classTitle, coachName: s.coachName ?? null, courtName: s.where } as Parameters<typeof bookingWhat>[1])}
            </div>
            <div className="text-slate-600">{s.venueName}</div>
            <div className="text-slate-600">
              📅 {shortDate(s.date, t.locale, true)} · {formatMinute(s.startMin, t.locale)} – {formatMinute(s.endMin, t.locale)}
            </div>
            <div className="mt-1 text-xs text-slate-500">{t(s.bookedByYou ? "fam.byYou" : "fam.byOther")}</div>
            {linksOnly && (
              <Link href={`/my-booking#family-session-${s.bookingId}`} prefetch={false} className={PLAYER_LINK} data-testid="family-session-booking-link">
                {t("nav.myBooking")} <span aria-hidden="true">›</span>
              </Link>
            )}
            {!linksOnly && !s.bookedByYou && s.classTitle !== null && (
              <CantCome source={{ bookingId: s.bookingId }} who={s.names.join(", ")} onDone={(message) => {
                  setNotice(message);
                  // A place moved to another session (components/PlaceMover.tsx) shows at its new date.
                  void load();
                }} />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
