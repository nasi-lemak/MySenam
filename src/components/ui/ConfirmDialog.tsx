"use client";

import { useCallback, useId, useRef, useState, type ReactNode } from "react";
import Dialog from "../Dialog";
import { Button } from "./Button";

/**
 * In place of the browser's `confirm()` (docs/development/design-system.md#confirming): a dialog that says what will
 * happen, in the site's language and type, with the focus handled as every dialog here handles it. The caller gives
 * every word (customer and staff screens have their own dictionaries). `danger` for what cannot be undone.
 */
export interface ConfirmOptions {
  title: ReactNode;
  /** What happens if they go ahead: the consequence, in plain words (money, places, who is told). */
  body?: ReactNode;
  confirmLabel: ReactNode;
  cancelLabel: ReactNode;
  tone?: "danger" | "primary";
}

export function ConfirmDialog({ title, body, confirmLabel, cancelLabel, tone = "primary", onConfirm, onCancel }: ConfirmOptions & { onConfirm: () => void; onCancel: () => void }) {
  const id = useId();
  return (
    <Dialog labelledBy={`${id}-title`} describedBy={body ? `${id}-body` : undefined} onClose={onCancel}>
      <h2 id={`${id}-title`} className="text-lg font-bold text-fg">
        {title}
      </h2>
      {body && (
        <div id={`${id}-body`} className="mt-2 text-sm text-fg-muted">
          {body}
        </div>
      )}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        {/* The safe choice takes the focus first, so Enter alone never does the irreversible thing. */}
        <Button variant="secondary" size="lg" onClick={onCancel} data-autofocus>
          {cancelLabel}
        </Button>
        <Button variant={tone === "danger" ? "danger" : "primary"} size="lg" onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}

/**
 * `const [confirmDialog, ask] = useConfirm()`; render `{confirmDialog}`, then `if (await ask({...})) …`: the drop-in
 * for `if (confirm(...))`, answered false when closed with Escape or Cancel.
 */
export function useConfirm(): [ReactNode, (options: ConfirmOptions) => Promise<boolean>] {
  const [open, setOpen] = useState<ConfirmOptions | null>(null);
  const settle = useRef<((yes: boolean) => void) | null>(null);
  const ask = useCallback((options: ConfirmOptions) => {
    settle.current?.(false);
    setOpen(options);
    return new Promise<boolean>((resolve) => {
      settle.current = resolve;
    });
  }, []);
  const finish = (yes: boolean) => {
    settle.current?.(yes);
    settle.current = null;
    setOpen(null);
  };
  const element = open ? <ConfirmDialog {...open} onConfirm={() => finish(true)} onCancel={() => finish(false)} /> : null;
  return [element, ask];
}
