"use client";

import { CopyButton } from "@/components/ui/CopyButton";
import { useStaffT } from "./StaffLanguage";

/**
 * A competition's or a class's public page, passed on from the dashboard: *Copy link* and *Share on WhatsApp*, the message
 * in the staff language. The public address only, never a token, a code or anybody's name (B328). WhatsApp opens with the
 * message ready; MySenam sends nothing.
 */
export function ShareLinks({ path, message, testId }: { path: string; message: (origin: string, link: string) => string; testId: string }) {
  const t = useStaffT();
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const link = `${origin}${path}`;
  const style = "text-xs font-medium text-brand-700 underline";
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1" data-testid={testId}>
      <CopyButton text={link} label={t("c.copyLink")} copiedLabel={t("c.copied")} failedLabel={t("c.copyFailed")} className={style} testId={`${testId}-copy`} />
      <a href={`https://wa.me/?text=${encodeURIComponent(message(origin, link))}`} target="_blank" rel="noopener noreferrer" className={style} data-testid={`${testId}-whatsapp`}>
        {t("c.shareWhatsApp")}
      </a>
    </span>
  );
}
