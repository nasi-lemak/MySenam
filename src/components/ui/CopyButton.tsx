"use client";

import { useEffect, useRef, useState } from "react";
import { announce } from "./Announcer";

/**
 * Put text on the clipboard: the Clipboard API where the browser has it and allows it, else the older selection copy
 * (an old browser, or a page not served securely). False when neither did, so the caller can offer the text to copy
 * by hand instead.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Refused (no permission, or the page lost focus): try the older way.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const done = typeof document.execCommand === "function" && document.execCommand("copy");
    area.remove();
    return done === true;
  } catch {
    return false;
  }
}

/** How long the button says it copied before it reads as itself again. */
const SAID_FOR_MS = 3000;

const LINK = "text-sm font-medium text-brand-700 underline";

/**
 * *Copy*: puts exactly `text` on the clipboard, then says so on the button and to a screen reader (the site's polite
 * announcer). Where the browser will not copy, it says so and shows the text, selected, to copy by hand: never a dead
 * end. The words are the caller's, in the customer's or staff's language. Copy only what the page already shows or
 * shares: never a token the page does not.
 */
export function CopyButton({
  text,
  label,
  copiedLabel,
  failedLabel,
  className = LINK,
  manualClassName = "mt-1 block w-full",
  testId,
}: {
  text: string;
  label: string;
  copiedLabel: string;
  failedLabel: string;
  className?: string;
  /** Where the text to copy by hand goes when the browser would not copy: a grid's caller spans it across the grid. */
  manualClassName?: string;
  testId?: string;
}) {
  // What the last copy did, and of which text: different text to copy (a new link made) reads as not yet copied.
  const [said, setSaid] = useState<{ state: "copied" | "failed"; text: string } | null>(null);
  const state = said?.text === text ? said.state : "idle";
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    clearTimeout(timer.current);
    const ok = await copyText(text);
    setSaid({ state: ok ? "copied" : "failed", text });
    announce(ok ? copiedLabel : failedLabel);
    if (ok) timer.current = setTimeout(() => setSaid(null), SAID_FOR_MS);
  }

  return (
    <>
      <button type="button" onClick={() => void copy()} className={className} data-testid={testId} data-copied={state === "copied" || undefined}>
        {state === "copied" ? `✓ ${copiedLabel}` : label}
      </button>
      {state === "failed" && (
        <span className={`${manualClassName} text-xs text-slate-600`} data-testid={testId ? `${testId}-manual` : undefined}>
          {failedLabel}
          <textarea
            readOnly
            autoFocus
            aria-label={label}
            value={text}
            rows={Math.min(4, text.split("\n").length)}
            onFocus={(e) => e.target.select()}
            className="mt-1 block w-full rounded-md border border-slate-300 bg-slate-50 px-2 py-1 font-mono text-xs"
          />
        </span>
      )}
    </>
  );
}
