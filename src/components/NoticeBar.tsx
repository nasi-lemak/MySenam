import Link from "next/link";
import type { Notice } from "@/lib/notices";

/** A notice, as customers see it: one line, and where to read more. */
export function NoticeBar({ notice, more, tone = "brand" }: { notice: Notice; more: string; tone?: "brand" | "field" }) {
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl px-4 py-3 text-sm ${
        tone === "field" ? "bg-white/75 text-slate-900" : "border border-brand-200 bg-brand-50 text-brand-900"
      }`}
    >
      <span className="font-medium">📣 {notice.text}</span>
      {notice.link && (
        <Link href={notice.link} className="font-semibold underline">
          {more} →
        </Link>
      )}
    </div>
  );
}
