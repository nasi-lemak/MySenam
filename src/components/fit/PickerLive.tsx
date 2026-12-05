"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The picker, as it is used (docs/features/venue-guide.md#the-sales-page): what is chosen, said as it changes, and the
 * activities a chosen kind of business already brings shown ticked with *Included with …*, without ever unticking one
 * the visitor ticked: those boxes are only set aside while a kind brings them, and come back as they were when it no
 * longer does. A box a kind brings is disabled, so the address carries only what the visitor added; the guide adds the
 * kind's own activities itself. Without script the page does the same on each answer, from the address.
 */
export default function PickerLive({
  formId,
  typeActivities,
  typeNames,
  includedText,
  summaryText,
  noneText,
  locale,
}: {
  formId: string;
  typeActivities: Record<string, string[]>;
  typeNames: Record<string, string>;
  includedText: string;
  summaryText: string;
  noneText: string;
  locale: string;
}) {
  const [summary, setSummary] = useState<string | null>(null);
  const own = useRef(new Map<string, boolean>());

  useEffect(() => {
    const form = document.getElementById(formId) as HTMLFormElement | null;
    if (!form) return;
    const boxes = (name: string) => [...form.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][name="${name}"], input[type="checkbox"][data-name="${name}"]`)];
    const fmt = (items: string[]) => {
      try {
        return new Intl.ListFormat(locale === "zh" ? "zh-Hans" : locale, { style: "long", type: "conjunction" }).format(items);
      } catch {
        return items.join(", ");
      }
    };
    const update = () => {
      const types = boxes("types").filter((b) => b.checked).map((b) => b.value);
      const brought = new Map<string, string>();
      for (const id of types) for (const key of typeActivities[id] ?? []) if (!brought.has(key)) brought.set(key, typeNames[id] ?? id);
      for (const box of boxes("activities")) {
        const by = brought.get(box.value);
        const note = box.closest("label")?.querySelector<HTMLElement>("[data-included]");
        if (by) {
          if (!box.disabled) own.current.set(box.value, box.checked);
          box.checked = true;
          box.disabled = true;
          // Disabled boxes are not sent; the name goes back when it is enabled again.
          box.dataset.name = "activities";
          box.removeAttribute("name");
          if (note) note.textContent = includedText.replace("{type}", by);
        } else {
          if (box.disabled) {
            box.disabled = false;
            box.checked = own.current.get(box.value) ?? false;
          }
          box.setAttribute("name", "activities");
          if (note) note.textContent = "";
        }
      }
      const labels = [
        ...boxes("types").filter((b) => b.checked).map((b) => typeNames[b.value] ?? b.value),
        ...boxes("activities").filter((b) => b.checked && !b.disabled).map((b) => b.closest("label")?.querySelector("[data-label]")?.textContent ?? b.value),
      ];
      setSummary(labels.length === 0 ? noneText : summaryText.replace("{list}", fmt(labels)));
    };
    // What the visitor ticked that a kind also brings travels as a hidden field, so it survives the kind being taken
    // off later: read from the page's own hidden fields once, then written again on each answer.
    for (const kept of [...form.querySelectorAll<HTMLInputElement>("input[data-kept]")]) {
      own.current.set(kept.value, true);
      kept.remove();
    }
    const keep = () => {
      for (const box of boxes("activities"))
        if (box.disabled && own.current.get(box.value)) {
          const field = document.createElement("input");
          field.type = "hidden";
          field.name = "activities";
          field.value = box.value;
          field.dataset.kept = "";
          form.appendChild(field);
        }
    };
    form.addEventListener("change", update);
    form.addEventListener("submit", keep);
    update();
    return () => {
      form.removeEventListener("change", update);
      form.removeEventListener("submit", keep);
    };
  }, [formId, typeActivities, typeNames, includedText, summaryText, noneText, locale]);

  return (
    <p aria-live="polite" className="m-0 min-h-6 text-sm font-medium text-slate-800">
      {summary}
    </p>
  );
}
