import Link from "next/link";
import type { ReactNode } from "react";
import { PLAYER_LINK, PLAYER_PAGE_TITLE, PLAYER_SECTION_TITLE } from "./player-surface";

/** Plain headings for task pages. Home and Play retain their distinctive sky field. */
export function PlayerHeading({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <header className="space-y-1">
    <h1 className={PLAYER_PAGE_TITLE}>{title}</h1>
    {description && <p className="max-w-2xl text-sm text-fg-muted sm:text-base">{description}</p>}
    {children}
  </header>;
}

export function PlayerSectionHeading({ id, title, all }: { id: string; title: string; all?: { href: string; label: string } }) {
  return <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
    <h2 id={id} className={PLAYER_SECTION_TITLE}>{title}</h2>
    {all && <Link href={all.href} prefetch={false} className={PLAYER_LINK}>{all.label} <span aria-hidden="true">→</span></Link>}
  </div>;
}
