"use client";

import { readJson } from "@/lib/read-response";
import { useCallback, useEffect, useState } from "react";
import type { Audience } from "@/lib/marketing";
import { EXPIRING_DAYS, LAPSED_DAYS, REGULAR_VISITS, REGULAR_WINDOW_DAYS } from "@/lib/marketing-segments";
import { sportLabel } from "@/lib/i18n";
import type { ManagedVenue } from "./shared";
import { useStaffClock, useStaffT } from "./StaffLanguage";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { announce } from "@/components/ui/Announcer";
import { useAnnounce } from "./useAnnounce";

/**
 * News and offers by email to customers who asked for them (lib/marketing.ts):
 * write it, send a copy to yourself, then send it, to all of them or to a group
 * of them (not back for a while, a membership ending soon, regulars of an
 * activity), counted before sending: a number, never who. The footer saying why
 * they get it and how to stop is added to every copy.
 */
export function MarketingPanel({ venues }: { venues: ManagedVenue[] }) {
  const t = useStaffT();
  const clock = useStaffClock();
  const [venueId, setVenueId] = useState(() => {
    const asked = typeof window === "undefined" ? 0 : Number(new URLSearchParams(window.location.search).get("venue"));
    return venues.some(v => v.id === asked) ? asked : venues[0]?.id ?? 0;
  });
  const [data, setData] = useState<(Audience & { activities?: string[] }) | null>(null);
  const [segment, setSegment] = useState("all");
  const [count, setCount] = useState<number | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useAnnounce(error);
  const [confirmDialog, ask] = useConfirm();

  const load = useCallback(async () => {
    if (!venueId) return;
    const res = await fetch(`/api/admin/marketing?venueId=${venueId}`, { cache: "no-store" });
    const d = await readJson(res);
    if (res.ok) setData(d);
    else setError(t.err(d, t("mkt.loadFailed")));
  }, [venueId, t]);

  useEffect(() => {
    load();
  }, [load]);

  // How many of those who agreed are in the group chosen, asked again whenever it changes: a count, never who.
  useEffect(() => {
    setCount(null);
    if (!venueId || segment === "all") return;
    let current = true;
    void fetch(`/api/admin/marketing?venueId=${venueId}&segment=${encodeURIComponent(segment)}`, { cache: "no-store" })
      .then((r) => (r.ok ? readJson(r) : null))
      .then((d) => {
        if (current && typeof d?.segmentCount === "number") setCount(d.segmentCount);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [venueId, segment, data]);

  async function post(action: "test" | "send") {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/marketing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venueId, action, subject, body, segment }),
      });
      const d = await readJson(res);
      if (!res.ok) throw new Error(t.err(d, t("mkt.sendFailed")));
      if (action === "test") {
        setNotice(t("mkt.testSent", { to: d.sentTo }));
        announce(t("mkt.testSent", { to: d.sentTo }));
      } else {
        setNotice(t("mkt.sending", { n: d.recipients }));
        announce(t("mkt.sending", { n: d.recipients }));
        setSubject("");
        setBody("");
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("mkt.sendFailed"));
    } finally {
      setBusy(false);
    }
  }

  // Who it goes to now: everybody who agreed, or the group's count once it is known.
  const reach = segment === "all" ? (data?.subscribed ?? 0) : count;
  const segmentName = (key: string) => {
    const [kind, value] = key.split(":");
    if (kind === "lapsed") return t("mkt.seg.lapsed", { days: value });
    if (kind === "expiring") return t("mkt.seg.expiring", { days: value });
    if (kind === "regulars") return t("mkt.seg.regulars", { activity: sportLabel(t.customer, value) });
    return t("mkt.seg.all");
  };
  const [kind, value] = segment.split(":");
  const hint =
    kind === "lapsed"
      ? t("mkt.seg.lapsedHint", { days: value })
      : kind === "expiring"
        ? t("mkt.seg.expiringHint", { days: value })
        : kind === "regulars"
          ? t("mkt.seg.regularsHint", { visits: REGULAR_VISITS, days: REGULAR_WINDOW_DAYS })
          : null;

  // "{n} now", split where the count goes so it can sit in its own element.
  const now = t("mkt.now", { n: "\u0000" }).split("\u0000");
  const input = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none";
  return (
    <section id="venue-marketing" className="scroll-mt-20">
      {confirmDialog}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">{t("mkt.title")}</h2>
        {venues.length > 1 && (
          <select value={venueId} onChange={(e) => setVenueId(Number(e.target.value))} aria-label={t("c.venue")} className="rounded-md border border-slate-300 px-2 py-1 text-sm">
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <p className="mt-1 text-sm text-slate-500">
        {t("mkt.intro")}
        {data && (
          <>
            {": "}
            {now[0]}
            <span className="font-medium text-slate-700">{data.subscribed}</span>
            {now[1]}
            {data.waiting > 0 && `, ${t("mkt.waiting", { n: data.waiting })}`}
            {data.withdrawn > 0 && `, ${t("mkt.stopped", { n: data.withdrawn })}`}
          </>
        )}
        .
      </p>
      <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        {t("mkt.rules")} {data ? t("mkt.limitLeft", { n: data.left }) : t("mkt.limit")} {t("mkt.noCopying")}
      </div>
      {error && <p className="mt-2 text-sm text-rose-700">{error}</p>}
      {notice && <p className="mt-2 text-sm text-emerald-700">{notice}</p>}
      <div className="mt-3 max-w-2xl space-y-2">
        <label className="block text-sm font-medium text-slate-700">
          {t("mkt.to")}
          <select
            value={segment}
            onChange={(e) => setSegment(e.target.value)}
            className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm sm:w-auto"
            data-testid="mkt-segment"
          >
            <option value="all">{t("mkt.seg.all")}</option>
            {LAPSED_DAYS.map((d) => (
              <option key={`lapsed:${d}`} value={`lapsed:${d}`}>
                {segmentName(`lapsed:${d}`)}
              </option>
            ))}
            {EXPIRING_DAYS.map((d) => (
              <option key={`expiring:${d}`} value={`expiring:${d}`}>
                {segmentName(`expiring:${d}`)}
              </option>
            ))}
            {(data?.activities ?? []).map((a) => (
              <option key={`regulars:${a}`} value={`regulars:${a}`}>
                {segmentName(`regulars:${a}`)}
              </option>
            ))}
          </select>
        </label>
        {segment !== "all" && (
          <p className="text-sm text-slate-600" role="status" data-testid="mkt-segment-count">
            {hint} {count === null ? t("mkt.seg.counting") : <span className="font-medium text-slate-800">{t("mkt.seg.count", { n: count })}</span>}
          </p>
        )}
        <p className="text-xs text-slate-500">
          {t("mkt.seg.private")} {t("mkt.cost")} {t("mkt.offerHint")}
        </p>
        <input className={input} placeholder={t("mkt.subject")} maxLength={100} value={subject} onChange={(e) => setSubject(e.target.value)} aria-label={t("mkt.subject")} />
        <textarea className={input} rows={6} maxLength={3000} placeholder={t("mkt.bodyPh")} value={body} onChange={(e) => setBody(e.target.value)} aria-label={t("mkt.message")} />
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => void post("test")} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium disabled:opacity-50">
            {t("mkt.test")}
          </button>
          <button
            type="button"
            disabled={busy || !data || !reach || data.left === 0}
            onClick={async () => {
              if (!data || !reach) return;
              const yes = await ask({
                title: t.plural("mkt.sendConfirm", reach),
                body: segment === "all" ? t("mkt.sendBody") : `${segmentName(segment)}. ${t("mkt.sendBody")}`,
                confirmLabel: t("mkt.sendTo", { n: reach }),
                cancelLabel: t("c.neverMind"),
                tone: "danger",
              });
              if (yes) void post("send");
            }}
            className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {t("mkt.sendTo", { n: reach ?? 0 })}
          </button>
        </div>
      </div>
      {data && data.campaigns.length > 0 && (
        <ul className="mt-3 max-w-2xl divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
          {data.campaigns.map((c) => (
            <li key={c.id} className="p-2">
              <p className="font-medium">{c.subject}</p>
              <p className="text-xs text-slate-500">
                {clock.when(c.sentAt, venueId)} · {t("mkt.sentTo", { n: c.recipients })}
                {c.segment && c.segment !== "all" && ` · ${segmentName(c.segment)}`}
                {c.sentBy && ` · ${t("mkt.sentBy", { name: c.sentBy })}`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
