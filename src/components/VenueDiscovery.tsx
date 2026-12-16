"use client";
import { readJson } from "@/lib/read-response";

import { useEffect, useState } from "react";
import type { GoogleVenuePrediction } from "@/lib/google-venue-discovery";
import { useT } from "@/components/Language";

/** Compact, separate Google discovery step. No Google label enters the canonical form. */
const COPY = {
  en: { search: "Find your venue", hint: "Search by venue name or street address", manual: "Enter details myself", loading: "Searching…", empty: "No results. Try another name or enter your details.", unavailable: "Search is unavailable. You can still enter your details.", help: "Select your listing, then confirm your own venue details.", selected: "Listing selected", change: "Change or remove listing" },
  ms: { search: "Cari venue anda", hint: "Cari nama venue atau alamat jalan", manual: "Isi butiran sendiri", loading: "Mencari…", empty: "Tiada hasil. Cuba nama lain atau isi butiran.", unavailable: "Carian tidak tersedia. Anda masih boleh isi butiran.", help: "Pilih penyenaraian, kemudian sahkan butiran venue anda sendiri.", selected: "Penyenaraian dipilih", change: "Tukar atau buang penyenaraian" },
  zh: { search: "查找您的场馆", hint: "搜索场馆名称或街道地址", manual: "自行填写资料", loading: "搜索中…", empty: "没有结果，请尝试其他名称或自行填写。", unavailable: "搜索暂不可用，您仍可自行填写资料。", help: "选择商家列表，然后确认您自己的场馆资料。", selected: "已选择商家列表", change: "更改或移除商家列表" },
  ta: { search: "உங்கள் விளையாட்டு அரங்கைக் கண்டறியவும்", hint: "அரங்கின் பெயர் அல்லது தெரு முகவரியைத் தேடுங்கள்", manual: "விவரங்களை நானே உள்ளிடுகிறேன்", loading: "தேடுகிறது…", empty: "முடிவுகள் இல்லை. வேறு பெயரை முயற்சிக்கவும் அல்லது விவரங்களை உள்ளிடவும்.", unavailable: "தேடல் கிடைக்கவில்லை. விவரங்களை உள்ளிடலாம்.", help: "பட்டியலைத் தேர்ந்தெடுத்து உங்கள் அரங்கின் விவரங்களை உறுதிப்படுத்துங்கள்.", selected: "பட்டியல் தேர்ந்தெடுக்கப்பட்டது", change: "பட்டியலை மாற்றவும் அல்லது நீக்கவும்" },
} as const;

export default function VenueDiscovery({ onSelect, onManual }: { onSelect: (id: string, typedName: string) => void; onManual: () => void }) {
  const t = useT();
  const c = COPY[t.locale as keyof typeof COPY] ?? COPY.en;
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GoogleVenuePrediction[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ok" | "unavailable">("idle");
  useEffect(() => {
    const input = query.trim();
    if (input.length < 3) return;
    const controller = new AbortController();
    let stale = false;
    const timer = window.setTimeout(() => {
      setStatus("loading");
      void fetch("/api/venue-discovery", { method: "POST", signal: controller.signal, cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: input, language: t.locale }) })
        .then(async res => {
          if (!res.ok) throw new Error("unavailable");
          const data = await readJson(res);
          if (!stale) {
            setResults(data.status === "ok" && Array.isArray(data.predictions) ? data.predictions : []);
            setStatus(data.status === "ok" ? "ok" : "unavailable");
          }
        }).catch(() => { if (!stale) setStatus("unavailable"); });
    }, 450);
    return () => { stale = true; controller.abort(); window.clearTimeout(timer); };
  }, [query, t.locale]);
  return <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5" aria-label={c.search}>
    <label className="block text-sm font-semibold">{c.search}
      <input autoComplete="off" value={query} maxLength={200} placeholder={c.hint}
        onChange={event => { setQuery(event.target.value); setResults([]); setStatus("idle"); }}
        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
    </label>
    <p className="text-sm text-slate-600">{c.help}</p>
    <div aria-live="polite" className="text-sm">
      {status === "loading" && c.loading}
      {status === "unavailable" && c.unavailable}
      {status === "ok" && !results.length && c.empty}
    </div>
    {results.length > 0 && <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <ul>{results.map(p => <li key={p.id} className="border-b border-slate-100">
        <button type="button" onClick={() => onSelect(p.id, query.trim())} className="min-h-11 w-full px-3 py-2 text-start text-sm hover:bg-slate-50">{p.text}</button>
      </li>)}</ul>
      <p translate="no" className="whitespace-nowrap px-3 py-2 text-right text-sm font-normal" style={{ color: "#5e5e5e" }}>Google Maps</p>
    </div>}
    <button type="button" onClick={onManual} className="min-h-11 text-sm font-medium text-brand-700 underline">{c.manual}</button>
  </section>;
}
export function discoveryCopy(locale: string) { return COPY[locale as keyof typeof COPY] ?? COPY.en; }
