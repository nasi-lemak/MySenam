"use client";

import { useT } from "@/components/Language";
import { CopyButton } from "@/components/ui/CopyButton";

/**
 * "Share on WhatsApp": opens WhatsApp with a message ready, for the person to send to whichever chat or group they
 * choose. MySenam sends nothing and learns nothing of where it went. What goes in the message is the caller's to keep
 * to what may be passed on: never a link that manages something, a pass, a door code, or a child's name.
 *
 * Beside it, *Copy message* puts the same message (its link included) on the clipboard, for Telegram, Messenger, a text
 * message or anywhere else: the message, not only its link, since what it says (which class, when, where) is what the
 * link alone does not. `copy={false}` only where the caller offers its own copy beside it (components/VenueShare.tsx).
 */
export function WhatsAppShare({ text, label, testId, className, copy = true }: { text: string; label: string; testId?: string; className?: string; copy?: boolean }) {
  const t = useT();
  const style = className ?? "text-sm font-medium text-brand-700 underline";
  const whatsApp = (
    <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" className={style} data-testid={testId}>
      {label}
    </a>
  );
  if (!copy) return whatsApp;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1">
      {whatsApp}
      <CopyButton
        text={text}
        label={t("share.copyMessage")}
        copiedLabel={t("share.copied")}
        failedLabel={t("share.copyFailed")}
        className={style}
        testId={testId ? `${testId}-copy` : undefined}
      />
    </span>
  );
}
