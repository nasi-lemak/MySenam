"use client";

import { readJson } from "@/lib/read-response";
import { useEffect, useState } from "react";
import { useStaffT } from "./StaffLanguage";
import { useAskText } from "@/components/ui/ConfirmDialog";
import { readTag, TAG_PARAM } from "@/lib/booking-source";

/**
 * The venue's booking link where staff can reach it: copy it into the
 * WhatsApp group or Instagram bio, or print the QR poster for the counter.
 * Every regular who books by link is one fewer message to answer.
 *
 * The link says it is the venue's own (`via=venue_link`), and with a tag typed
 * here (`c=`), the link, its QR code and its poster carry it, so the reports
 * count what a poster or a post brought in (lib/booking-source.ts). Nothing
 * about whoever follows it is recorded.
 */
export function BookingLinkCard({ venueId, venueName }: { venueId: number; venueName: string | null }) {
  const t = useStaffT();
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [tagText, setTagText] = useState("");
  const [askDialog, askText] = useAskText();

  useEffect(() => {
    void fetch(`/api/admin/booking-link?venueId=${venueId}`, { cache: "no-store" })
      .then((r) => (r.ok ? readJson(r) : null))
      .then((d: { url?: string } | null) => setUrl(d?.url ?? null))
      .catch(() => setUrl(null));
  }, [venueId]);

  if (!url) return null;
  // The tag as it will be kept, or null: what is typed that is not one is said, never trimmed into shape.
  const tag = readTag(tagText.trim());
  const badTag = tagText.trim() !== "" && tag === null;
  const link = tagged(url, tag);
  const tagQuery = tag ? `?${TAG_PARAM}=${encodeURIComponent(tag)}` : "";

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The browser would not copy it: the link is shown in a field to copy by hand.
      await askText({ title: t("link.copyTitle"), label: t("link.copyPrompt"), initial: link, confirmLabel: t("c.close"), cancelLabel: t("c.cancel") });
    }
  }

  const share = `https://wa.me/?text=${encodeURIComponent(venueName ? t("link.shareNamed", { venue: venueName, url: link }) : t("link.shareOurs", { url: link }))}`;
  return (
    <section className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/api/venues/${venueId}/qr${tagQuery}`} alt={t("link.qrAlt")} className="h-20 w-20 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{venueName ? t("link.titleNamed", { venue: venueName }) : t("link.title")}</p>
        <p className="truncate font-mono text-xs text-slate-600" data-testid="booking-link">{link}</p>
        <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
          <button onClick={copy} className="rounded-md bg-brand-600 px-2.5 py-1 text-white hover:bg-brand-700">
            {copied ? t("link.copied") : t("link.copy")}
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
