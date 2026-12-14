"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import type { T } from "@/lib/i18n";

/**
 * Who a customer form books as. Signed in with an account that gives a name
 * and a phone, one line says so (*Booking as Aisyah Rahman · 0123456789 ·
 * aisyah@example.my*) with *Change*, which opens the ordinary fields, filled
 * in, to book under other details. Signed out (a guest this device remembers
 * too), an account without a name or phone, or while the account is still
 * being asked: the fields, as `children`. Presentation only: the form sends
 * the same name, phone and email either way, and the line shows exactly what
 * it will send.
 *
 * `known` is the account's answer: `null` while it is being asked, `true`
 * when the account gives a name and a phone, `false` otherwise. The wrapper
 * says where it stands (`data-contact`: `asking`, `account` or `fields`), so a
 * browser scenario can wait for the answer before deciding how to fill in.
 */
/** Whether `/api/auth/me`'s user gives a name and a phone to book as. */
export function accountGives(user: { name?: unknown; phone?: unknown } | null | undefined): boolean {
  const filled = (v: unknown) => typeof v === "string" && v.trim() !== "";
  return !!user && filled(user.name) && filled(user.phone);
}

export default function BookingAs({
  t,
  known,
  name,
  phone,
  email,
  className = "contents",
  children,
}: {
  t: T;
  known: boolean | null;
  name: string;
  phone: string;
  email: string;
  /** The wrapper's layout: `contents` keeps the fields in the form's own row; a stacked form passes its spacing. */
  className?: string;
  children: React.ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const change = useRef<HTMLButtonElement>(null);
  // Complete enough to send unseen: the name field asks for two letters, the phone for something.
  const collapsed = known === true && !open && name.trim().length >= 2 && phone.trim() !== "";

  // A dialog puts the focus in the name field as it opens, before the account answers. When the
  // fields fold away under it, the focus goes to Change rather than nowhere: noted as they fold.
  const [was, setWas] = useState(collapsed);
  const [hadFocus, setHadFocus] = useState(false);
  if (was !== collapsed) {
    setWas(collapsed);
    const active = typeof document === "undefined" ? null : document.activeElement;
    setHadFocus(collapsed && active?.closest("[data-contact-id]")?.getAttribute("data-contact-id") === id);
  }
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (collapsed && hadFocus && (active === null || active === document.body)) change.current?.focus();
  }, [collapsed, hadFocus]);
  // Opened by Change: straight into the name.
  useLayoutEffect(() => {
    if (open) wrap.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, [open]);

  const [before, after] = t("bkas.line", { name: "\u0001" }).split("\u0001");
  return (
    <div ref={wrap} className={className} data-contact={known === null ? "asking" : collapsed ? "account" : "fields"} data-contact-id={id}>
      {collapsed ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-700" data-testid="booking-as">
          <span>
            {before}
            <strong className="font-semibold text-slate-900">{name.trim()}</strong>
            {after} · {phone.trim()}
            {email.trim() !== "" && <> · {email.trim()}</>}
          </span>
          <button
            ref={change}
            type="button"
            aria-label={t("bkas.changeLabel")}
            onClick={() => setOpen(true)}
            className="inline-flex min-h-11 items-center rounded-md border border-slate-300 px-2 py-0.5 text-xs font-medium text-brand-700 hover:border-brand-500 sm:min-h-6 pointer-coarse:min-h-11"
          >
            {t("bkas.change")}
          </button>
        </p>
      ) : (
        children
      )}
    </div>
  );
}
