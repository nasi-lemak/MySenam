"use client";

import { useState } from "react";
import { useT } from "@/components/Language";
import { WhatsAppShare } from "@/components/WhatsAppShare";
import { Button, buttonClass } from "@/components/ui/Button";
import { announce } from "@/components/ui/Announcer";
import "@/lib/phrases/venue";

/**
 * Sharing a venue's page (COM-08 of the product redesign audit, 10 December 2026): *Share on WhatsApp*, the same way
 * tournaments and classes are shared (components/WhatsAppShare.tsx: MySenam sends nothing and learns nothing of where
 * it went), and *Copy link*. Only the venue's public page, its name, area and activities go in the message; never a
 * link that manages anything.
 */
export function VenueShare({ text, url, className = "mt-3" }: { text: string; url: string; className?: string }) {
  const t = useT();
  const [copied, setCopied] = useState<null | "ok" | "failed">(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("ok");
      announce(t("venue.share.copied"));
    } catch {
      // No clipboard (an old browser, a page not served securely, or refused): the address bar still has the link.
      setCopied("failed");
      announce(t("venue.share.failed"));
    }
  }

  return (
    <div role="group" aria-label={t("venue.share.label")} className={`${className} flex flex-wrap items-center gap-2`} data-testid="venue-share">
      <WhatsAppShare text={text} label={t("share.whatsapp")} testId="venue-share-whatsapp" copy={false} className={buttonClass({ variant: "secondary", size: "lg" })} />
      <Button variant="secondary" size="lg" onClick={() => void copy()}>
        {t("venue.share.copy")}
      </Button>
      {copied && <span className="text-sm text-fg-muted">{t(copied === "ok" ? "venue.share.copied" : "venue.share.failed")}</span>}
    </div>
  );
}
