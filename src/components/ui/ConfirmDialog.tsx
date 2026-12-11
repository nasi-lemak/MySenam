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

/**
 * In place of the browser's `prompt()`: what to ask, the field's own visible label, and whether an answer is required.
 * `const [askDialog, askText] = useAskText()`; render `{askDialog}`, then `const reason = await askText({...})`:
 * the text typed (trimmed), or `null` when closed with Escape or Cancel. The safe choice takes the focus after the
 * field, so Enter in the field sends and Escape never does.
 */
export interface AskTextOptions extends ConfirmOptions {
  /** The field's visible label. */
  label: ReactNode;
  /** Prefilled text. */
  initial?: string;
  /** Refuse an empty answer (the send button stays disabled). */
  required?: boolean;
  /** Several lines (a note, a report) rather than one. */
  multiline?: boolean;
  maxLength?: number;
  /** A date asked for (`YYYY-MM-DD`, the browser's date field) rather than words. */
  inputType?: "text" | "date";
  /** Shown after the field as the value changes: a date written out in words (`StaffDateWords`, `DateWords`). */
  describeValue?: (value: string) => ReactNode;
}

export function AskTextDialog({
  title,
  body,
  label,
  initial = "",
  required = false,
  multiline = false,
  maxLength,
  inputType = "text",
  describeValue,
  confirmLabel,
  cancelLabel,
  tone = "primary",
  onAnswer,
  onCancel,
}: AskTextOptions & { onAnswer: (text: string) => void; onCancel: () => void }) {
  const id = useId();
  const [text, setText] = useState(initial);
  const empty = text.trim() === "";
  const send = () => {
    if (required && empty) return;
    onAnswer(text.trim());
  };
  const field = "mt-1 block w-full rounded-lg border border-line-strong px-3 py-2 text-base text-fg";
  return (
    <Dialog labelledBy={`${id}-title`} describedBy={body ? `${id}-body` : undefined} onClose={onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <h2 id={`${id}-title`} className="text-lg font-bold text-fg">
          {title}
        </h2>
        {body && (
          <div id={`${id}-body`} className="mt-2 text-sm text-fg-muted">
            {body}
          </div>
        )}
        <label htmlFor={`${id}-field`} className="mt-4 block text-sm font-medium text-fg">
          {label}
        </label>
        {multiline ? (
          <textarea id={`${id}-field`} className={field} rows={4} value={text} maxLength={maxLength} required={required} onChange={(e) => setText(e.target.value)} data-autofocus />
        ) : (
          <input id={`${id}-field`} type={inputType} className={field} value={text} maxLength={maxLength} required={required} onChange={(e) => setText(e.target.value)} data-autofocus />
        )}
        {describeValue?.(text)}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" size="lg" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button type="submit" variant={tone === "danger" ? "danger" : "primary"} size="lg" disabled={required && empty}>
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function useAskText(): [ReactNode, (options: AskTextOptions) => Promise<string | null>] {
  const [open, setOpen] = useState<AskTextOptions | null>(null);
  const settle = useRef<((answer: string | null) => void) | null>(null);
  const ask = useCallback((options: AskTextOptions) => {
    settle.current?.(null);
    setOpen(options);
    return new Promise<string | null>((resolve) => {
      settle.current = resolve;
    });
  }, []);
  const finish = (answer: string | null) => {
    settle.current?.(answer);
    settle.current = null;
    setOpen(null);
  };
  const element = open ? <AskTextDialog {...open} onAnswer={(t) => finish(t)} onCancel={() => finish(null)} /> : null;
  return [element, ask];
}
