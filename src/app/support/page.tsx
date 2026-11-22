import type { Metadata } from "next";
import SupportForm from "@/components/SupportForm";
import { serverT } from "@/lib/locale";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverT();
  return { title: t("sup.metaTitle"), robots: { index: false } };
}

/** *Report a problem* to the platform's operator (lib/support.ts): `?booking=MS-…&topic=booking` from *Need help with this booking?*. */
export default async function SupportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await serverT();
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.slice(0, 24) : "");
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{t("sup.title")}</h1>
        <p className="mt-1 text-sm text-slate-600">{t("sup.intro")}</p>
      </div>
      <SupportForm booking={one(params.booking)} topic={one(params.topic) || "booking"} />
    </div>
  );
}
