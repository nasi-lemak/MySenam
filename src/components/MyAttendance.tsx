"use client";

import { useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import { useT } from "@/components/Language";
import { formatMinute } from "@/lib/interval";
import { shortDate } from "@/lib/region";
import type { MyAttendanceLine } from "@/lib/attendance";
import "@/lib/phrases/account";

/** The child a link asked for (`#attendance-<participant id>`, from their row of the people the account manages), or null. */
function askedFor(): number | null {
  if (typeof window === "undefined") return null;
  const m = /^#attendance-(\d+)$/.exec(window.location.hash);
  return m ? Number(m[1]) : null;
}

/**
 * What the instructor and the venue's desk recorded about the signed-in customer at classes and lessons, and a guardian's about the people
 * they manage (lib/attendance.ts): the day, the class or coach, the venue and the mark. Never the instructor's note, never public, never
 * anybody else's. A mark is the instructor's own record, checked by nobody; an absence the customer told the venue of online says so.
 * A link from a child's row (`#attendance-<id>`) shows that child's alone, with a way back to everyone's. Nothing is shown to a customer
 * with nothing recorded, unless a child's was asked for; the place it would be (`#attendance`) is always on the page, and a child's
 * link scrolls to it once it is drawn, so the link is never dead (FAM-18).
 */
export default function MyAttendance() {
  const t = useT();
  const [rows, setRows] = useState<MyAttendanceLine[] | null>(null);
  const [only, setOnly] = useState<number | null>(null);

  useEffect(() => {
    fetch("/api/my/attendance", { cache: "no-store" })
      .then((res) => (res.ok ? readJson(res) : null))
      .then((data) => setRows(data?.attendance ?? []))
      .catch(() => setRows([]));
  }, []);

  // Which child the address asks for, read again when a child's link is followed.
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    const read = () => {
      setOnly(askedFor());
      setAsked((n) => n + 1);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  // Brought into view once it is drawn with that child's marks (or that there are none), not before.
  useEffect(() => {
    if (only !== null && rows !== null) document.getElementById("attendance")?.scrollIntoView?.({ block: "start" });
  }, [only, rows, asked]);

  // Nothing to show yet, or nothing recorded and nobody asked: only the place a link lands on.
  if (rows === null || (rows.length === 0 && only === null)) return <div id="attendance" data-testid="my-attendance-anchor" />;
  const shown = only === null ? rows : rows.filter((r) => r.participantId === only);
  return (
    <section id="attendance" data-testid="my-attendance">
      <h2 className="text-lg font-bold">{t("clsb.att.title")}</h2>
      <p className="mt-1 text-xs text-slate-600">{t("clsb.att.intro")}</p>
      {only !== null && (
        <p className="mt-2 text-xs text-slate-700">
          {t("fam.att.only")}{" "}
          <a href="#attendance" className="font-medium text-brand-700 underline" onClick={() => setOnly(null)}>
            {t("fam.att.all")}
          </a>
        </p>
      )}
      {shown.length === 0 ? (
        <p className="mt-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500">{t("fam.att.none")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm shadow-sm">
          {shown.slice(0, 60).map((r, i) => (
            <li key={i} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <span className="min-w-0">
                <span className="font-medium">{r.kind === "lesson" ? t("clsb.att.lesson", { coach: r.title }) : r.title}</span>
                {r.forName && <span className="text-slate-500"> · {t("clsb.att.for", { name: r.forName })}</span>}
                <span className="text-slate-500">
                  {" "}
                  · {shortDate(r.date, t.locale)}, {formatMinute(r.startMin, t.locale)} · {r.venue}
                </span>
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                {r.told && r.mark === "excused" ? t("abs.att.told") : t(`clsb.att.mark.${r.mark}`)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
