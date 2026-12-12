"use client";

import { readJson } from "@/lib/read-response";
import { useEffect, useState } from "react";
import { useStaffT } from "./StaffLanguage";
import { useAskText } from "@/components/ui/ConfirmDialog";
import { readTag, TAG_PARAM } from "@/lib/booking-source";
import { bookingButtonHtml, BUTTON_LABEL_MAX } from "@/lib/booking-button";
import { BRAND } from "@/lib/brand-colours";
import { sportLabel } from "@/lib/i18n";

/**
 * The venue's booking link where staff can reach it: copy it into the
 * WhatsApp group or Instagram bio, or print the QR poster for the counter.
 * Every regular who books by link is one fewer message to answer.
 *
 * The link says it is the venue's own (`via=venue_link`), and with a tag typed
 * here (`c=`), the link, its QR code and its poster carry it, so the reports
 * count what a poster or a post brought in (lib/booking-source.ts). Nothing
 * about whoever follows it is recorded.
 *
 * *Link for* picks the whole venue or one of its activities: the link, its QR
 * code, the poster and the WhatsApp text all follow it. *Booking button for
 * your website* gives the same link as a plain HTML button to paste into the
 * venue's own site, with how to do it (lib/booking-button.ts): a link, never a
 * frame, so booking and paying stay on this site's own pages.
 */
export function BookingLinkCard({ venueId, venueName }: { venueId: number; venueName: string | null }) {
  const t = useStaffT();
  const [base, setBase] = useState<string | null>(null);
  const [activities, setActivities] = useState<{ sport: string; url: string }[]>([]);
  const [sport, setSport] = useState("");
  const [copied, setCopied] = useState<null | "link" | "code">(null);
  const [buttonWords, setButtonWords] = useState("");
  const [tagText, setTagText] = useState("");
  const [askDialog, askText] = useAskText();

  useEffect(() => {
    void fetch(`/api/admin/booking-link?venueId=${venueId}`, { cache: "no-store" })
      .then((r) => (r.ok ? readJson(r) : null))
      .then((d: { url?: string; activities?: { sport: string; url: string }[] } | null) => {
        setBase(d?.url ?? null);
        setActivities(Array.isArray(d?.activities) ? d.activities : []);
      })
      .catch(() => setBase(null));
  }, [venueId]);

  if (!base) return null;
  // The whole venue's link, or the one for the activity chosen.
  const url = activities.find((a) => a.sport === sport)?.url ?? base;
  const chosen = activities.some((a) => a.sport === sport) ? sport : "";
  // The tag as it will be kept, or null: what is typed that is not one is said, never trimmed into shape.
  const tag = readTag(tagText.trim());
  const badTag = tagText.trim() !== "" && tag === null;
  const link = tagged(url, tag);
  const posterQuery = new URLSearchParams({ ...(tag ? { [TAG_PARAM]: tag } : {}), ...(chosen ? { sport: chosen } : {}) }).toString();
  const tagQuery = posterQuery ? `?${posterQuery}` : "";
  const button = bookingButtonHtml(link, buttonWords, t("link.buttonDefault"));

  async function copy(what: "link" | "code") {
    const text = what === "link" ? link : button;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      // The browser would not copy it: it is shown in a field to copy by hand.
      await askText({ title: t("link.copyTitle"), label: t("link.copyPrompt"), initial: text, confirmLabel: t("c.close"), cancelLabel: t("c.cancel") });
    }
  }

  const share = `https://wa.me/?text=${encodeURIComponent(venueName ? t("link.shareNamed", { venue: venueName, url: link }) : t("link.shareOurs", { url: link }))}`;
  return (
    <section className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/api/venues/${venueId}/qr${tagQuery}`} alt={t("link.qrAlt")} className="h-20 w-20 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{venueName ? t("link.titleNamed", { venue: venueName }) : t("link.title")}</p>
        {activities.length > 1 && (
          <label className="mt-1 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700">
            {t("link.for")}
            <select value={chosen} onChange={(e) => setSport(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-xs font-normal" data-testid="booking-link-for">
              <option value="">{t("link.wholeVenue")}</option>
              {activities.map((a) => (
                <option key={a.sport} value={a.sport}>
                  {sportLabel(t.customer, a.sport)}
                </option>
              ))}
            </select>
          </label>
        )}
        <p className="truncate font-mono text-xs text-slate-600" data-testid="booking-link">{link}</p>
        {chosen && <p className="text-xs text-slate-500">{t("link.activityHint", { activity: sportLabel(t.customer, chosen) })}</p>}
        <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
          <button onClick={() => void copy("link")} className="rounded-md bg-brand-600 px-2.5 py-1 text-white hover:bg-brand-700">
            {copied === "link" ? t("link.copied") : t("link.copy")}
          </button>
          <a href={share} target="_blank" rel="noopener noreferrer" className="rounded-md border border-slate-300 px-2.5 py-1 text-slate-700 hover:border-brand-500">
            {t("link.whatsapp")}
          </a>
          <a href={`/venue/${venueId}/poster${tagQuery}`} target="_blank" rel="noopener" className="rounded-md border border-slate-300 px-2.5 py-1 text-slate-700 hover:border-brand-500">
            {t("link.poster")}
          </a>
        </div>
        <label className="mt-3 block text-xs font-semibold text-slate-700">
          {t("link.tagLabel")}
          <input
            value={tagText}
            onChange={(e) => setTagText(e.target.value)}
            maxLength={60}
            placeholder={t("link.tagPh")}
            aria-invalid={badTag}
            className="mt-1 block w-full max-w-xs rounded-md border border-slate-300 px-2 py-1 font-mono text-xs font-normal"
          />
        </label>
        <p className={`mt-1 text-xs ${badTag ? "text-red-700" : "text-slate-500"}`} role={badTag ? "alert" : undefined}>
          {badTag ? t("link.tagBad") : tag ? `${t("link.tagged", { tag })} · ${t("link.tagHint")}` : t("link.tagHint")}
        </p>
        <details className="mt-3 text-xs text-slate-700" data-testid="booking-button">
          <summary className="cursor-pointer font-semibold text-brand-700">{t("link.button")}</summary>
          <div className="mt-2 space-y-2">
            <label className="block font-semibold">
              {t("link.buttonLabel")}
              <input
                value={buttonWords}
                onChange={(e) => setButtonWords(e.target.value)}
                maxLength={BUTTON_LABEL_MAX}
                placeholder={t("link.buttonDefault")}
                className="mt-1 block w-full max-w-xs rounded-md border border-slate-300 px-2 py-1 text-xs font-normal"
              />
            </label>
            <p className="flex flex-wrap items-center gap-2">
              {t("link.preview")}
              {/* The button as the website will show it: the same words and colours as the code below. */}
              <span
                style={{ display: "inline-block", padding: "6px 12px", borderRadius: 8, background: BRAND.primary, color: BRAND.white, fontWeight: 700 }}
                aria-hidden="true"
              >
                {buttonWords.replace(/\s+/g, " ").trim() || t("link.buttonDefault")}
              </span>
            </p>
            <label className="block font-semibold">
              {t("link.buttonCode")}
              <textarea readOnly value={button} rows={3} className="mt-1 block w-full rounded-md border border-slate-300 bg-slate-50 p-2 font-mono text-[11px] font-normal" data-testid="booking-button-code" />
            </label>
            <button type="button" onClick={() => void copy("code")} className="rounded-md bg-brand-600 px-2.5 py-1 font-semibold text-white hover:bg-brand-700">
              {copied === "code" ? t("link.codeCopied") : t("link.copyCode")}
            </button>
            <ol className="list-decimal space-y-1 pl-4 text-slate-600">
              <li>{t("link.step1")}</li>
              <li>{t("link.step2")}</li>
              <li>{t("link.step3")}</li>
            </ol>
            <p className="text-slate-500">{t("link.buttonNote")}</p>
          </div>
        </details>
      </div>
      {askDialog}
    </section>
  );
}

/** The venue's own link with its campaign tag on it, where there is one. */
function tagged(url: string, tag: string | null): string {
  if (!tag) return url;
  try {
    const u = new URL(url);
    u.searchParams.set(TAG_PARAM, tag);
    return u.toString();
  } catch {
    return url;
  }
}
