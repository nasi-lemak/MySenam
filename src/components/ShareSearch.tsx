"use client";

import { useRef, useState } from "react";
import type { T } from "@/lib/i18n";
import "@/lib/phrases/venue";

export function ShareSearch({ t, path }: { t: T; path: string }) {
  const field = useRef<HTMLInputElement>(null);
  const [show, setShow] = useState(false);
  const [origin, setOrigin] = useState("");
  const [copiedPath, setCopiedPath] = useState("");
  const url = origin + path;
  return (
    <div className="space-y-2">
      <button type="button" aria-expanded={show} className="min-h-11 text-sm font-medium text-brand-700 underline"
        onClick={() => { setOrigin(window.location.origin); setShow(!show); }}>
        {t("plan.share")}
      </button>
      {show && (
        <div className="space-y-2 rounded-lg border border-slate-200 p-3">
          <p className="text-sm text-slate-600">{t("plan.details")}</p>
          <input ref={field} aria-label={t("plan.link")} className="w-full rounded-md border border-slate-300 p-2 text-sm" readOnly value={url}
            onFocus={event => event.target.select()} />
          <div className="flex flex-wrap gap-4 text-sm">
            <button type="button" className="min-h-11 font-medium text-brand-700 underline" onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                setCopiedPath(path);
              } catch {
                field.current?.focus();
                field.current?.select();
              }
            }}>{t("plan.copy")}</button>
            <a className="inline-flex min-h-11 items-center font-medium text-brand-700 underline"
              href={`https://wa.me/?text=${encodeURIComponent(url)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
          </div>
          {copiedPath === path && <p role="status" className="text-sm text-slate-600">{t("plan.copied")}</p>}
        </div>
      )}
    </div>
  );
}
