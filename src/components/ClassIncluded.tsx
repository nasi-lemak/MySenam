"use client";

import { useEffect, useState } from "react";
import { readJson } from "@/lib/read-response";
import type { T } from "@/lib/i18n";
import "@/lib/phrases/classes";

/** One person's place as a membership that includes the class stands for it (lib/class-allowances.ts `includedPreview`). */
export interface IncludedLine {
  participantId: number | null;
  name: string;
  included: boolean;
  kind: "unlimited" | "monthly";
  perMonth: number | null;
  left: number | null;
  month: string;
  why: "used-up" | "session" | null;
}

/** "December", in the reader's language, of a `2026-12` month. */
function monthName(month: string, locale: string): string {
  const [y, m] = month.split("-").map(Number);
  try {
    return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : locale === "ms" ? "ms-MY" : locale === "ta" ? "ta-IN" : "en-GB", { month: "long", timeZone: "UTC" }).format(
      new Date(Date.UTC(y, m - 1, 1))
    );
  } catch {
    return month;
  }
}

/** The words for one person's line: theirs, or the customer's own (`participantId` null). */
export function includedWords(t: T, line: IncludedLine): string {
  const who = line.participantId === null ? "you" : "they";
  const vars = { name: line.name, n: line.perMonth ?? 0, left: line.left ?? 0, month: monthName(line.month, t.locale) };
  if (!line.included) return t(line.why === "session" ? `mci.${who}.session` : `mci.${who}.usedUp`, vars);
  return t(line.kind === "unlimited" ? `mci.${who}.unlimited` : `mci.${who}.left`, vars);
}

/**
 * On the class's enrolment form, before the customer confirms: for each person a membership includes this class for, that
 * the place costs nothing (and, for N a month, how many of the month are left), or that the month's are used up and it is
 * at the class's price (docs/features/pricing.md#classes-included-in-a-membership). Asked of the server for the people
 * chosen; tells the form how many places cost nothing, so its total is right. Nothing shown for a guest or where no
 * membership includes the class.
 */
export default function ClassIncluded({
  t,
  classId,
  phone,
  signedIn,
  ids,
  meToo,
  onFree,
}: {
  t: T;
  classId: number;
  phone: string;
  signedIn: boolean;
  ids: number[];
  meToo: boolean;
  /** How many of the places chosen cost nothing. */
  onFree: (n: number) => void;
}) {
  const [lines, setLines] = useState<IncludedLine[]>([]);
  const key = ids.join(",");
  useEffect(() => {
    if (!signedIn) {
      setLines([]);
      onFree(0);
      return;
    }
    let live = true;
    const participantIds = key === "" ? [] : key.split(",").map(Number);
    fetch("/api/classes/included", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ classId, phone, ...(participantIds.length > 0 ? { participantIds, customerTakesPart: meToo } : {}) }),
    })
      .then((r) => (r.ok ? readJson(r) : { places: [] }))
      .then((d) => {
        if (!live) return;
        const found = (d.places ?? []) as IncludedLine[];
        setLines(found);
        onFree(found.filter((l) => l.included).length);
      })
      .catch(() => {
        if (!live) return;
        setLines([]);
        onFree(0);
      });
    return () => {
      live = false;
    };
    // `onFree` is the form's setter; the people, the number and the class decide the answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, phone, signedIn, key, meToo]);

  if (lines.length === 0) return null;
  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900" data-testid="class-included">
      <ul className="space-y-1">
        {lines.map((l) => (
          <li key={l.participantId ?? "me"}>{includedWords(t, l)}</li>
        ))}
      </ul>
      {lines.some((l) => l.included && l.kind === "monthly") && <p className="mt-1 text-xs">{t("mci.cancelNote")}</p>}
    </div>
  );
}
