"use client";

import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";

export interface PasswordInputText {
  /** The button's name while the password is hidden: "Show password". */
  show: string;
  /** Its name while the password shows: "Hide password". */
  hide: string;
}

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "id" | "className" | "children">;

/**
 * A password field with a button that shows what was typed, so a person on a phone can check it before sending (every password
 * field in the app is one: docs/development/design-system.md, *Forms*).
 *
 * With `label` the field is drawn with its own label; the label names the field through `aria-labelledby`, so the button's name
 * is not read as part of the field's. Without one the caller names the field with `aria-label`. The button never submits, keeps
 * the field's focus where it was, and starts hidden every time the field is drawn.
 */
export function PasswordInput({
  label,
  labelClassName = "block text-sm font-medium text-slate-700",
  className = "",
  inputClassName,
  text,
  ...input
}: InputProps & {
  label?: ReactNode;
  labelClassName?: string;
  /** Classes for the box holding the field and its button (its width and margin). */
  className?: string;
  /** Classes for the field itself, without a margin or width: the box carries those. */
  inputClassName: string;
  text: PasswordInputText;
}) {
  const [shown, setShown] = useState(false);
  const id = useId();
  const nameId = `${id}-name`;
  const field = (
    <span className={`relative flex ${className}`}>
      <input
        {...input}
        id={id}
        type={shown ? "text" : "password"}
        aria-labelledby={label ? nameId : input["aria-labelledby"]}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        // Room for the button, whatever padding the caller's classes give.
        style={{ paddingRight: "2.75rem" }}
        className={`w-full ${inputClassName}`}
      />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        onMouseDown={(e) => e.preventDefault()}
        aria-controls={id}
        aria-label={shown ? text.hide : text.show}
        title={shown ? text.hide : text.show}
        data-testid="password-visibility"
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-slate-500 hover:text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
          <circle cx="12" cy="12" r="3" />
          {shown && <path d="M3 3l18 18" />}
        </svg>
      </button>
    </span>
  );
  if (!label) return field;
  return (
    <label className={labelClassName}>
      <span id={nameId}>{label}</span>
      {field}
    </label>
  );
}
