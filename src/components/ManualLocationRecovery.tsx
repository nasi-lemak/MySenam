"use client";
import { useState } from "react";
import { useT } from "./Language";

const COPY = {
  en: { later: "Set up venue first, add map location later", note: "Your venue stays private until a pin or Google listing is supplied and the normal publication checks are completed.", reset: "Restore my original location details", explain: "This removes the accepted provider suggestion and restores your location fields and pin from before it was accepted. Later changes to those location fields will be lost. Your contact details and other setup remain.", confirm: "Restore and continue manually", cancel: "Cancel", mismatch: "The new result differs from the accepted source. Restore your original location details before using a different suggestion." },
  ms: { later: "Sediakan venue dahulu, tambah lokasi peta kemudian", note: "Venue kekal peribadi sehingga pin atau penyenaraian Google ditambah dan semakan penerbitan selesai.", reset: "Pulihkan butiran lokasi asal saya", explain: "Cadangan penyedia dibuang dan butiran lokasi serta pin asal dipulihkan. Perubahan lokasi selepas itu akan hilang. Butiran hubungan dan tetapan lain dikekalkan.", confirm: "Pulihkan dan teruskan secara manual", cancel: "Batal", mismatch: "Hasil baharu berbeza daripada sumber yang diterima. Pulihkan butiran lokasi asal sebelum menggunakan cadangan lain." },
  zh: { later: "先设置场馆，稍后添加地图位置", note: "添加坐标或 Google 商家列表并完成正常发布审核之前，场馆不会公开。", reset: "恢复我原先的位置资料", explain: "移除已接受的供应商建议，并恢复接受前的位置字段及坐标。之后对位置字段的修改将丢失。联系方式及其他设置不变。", confirm: "恢复并手动继续", cancel: "取消", mismatch: "新结果与已接受的来源不同。请先恢复原先的位置资料，再使用其他建议。" },
  ta: { later: "அரங்கை முதலில் அமைத்து வரைபட இருப்பிடத்தைப் பின்னர் சேர்க்கவும்", note: "இருப்பிடம் அல்லது Google பட்டியல் சேர்க்கப்பட்டு வழக்கமான வெளியீட்டுச் சரிபார்ப்புகள் முடியும் வரை அரங்கம் தனிப்பட்டதாக இருக்கும்.", reset: "எனது அசல் இருப்பிட விவரங்களை மீட்டமை", explain: "ஏற்ற பரிந்துரை நீக்கப்பட்டு அதற்கு முந்தைய இருப்பிட விவரங்களும் புள்ளியும் மீட்டமைக்கப்படும். பின்னர் செய்த இருப்பிட மாற்றங்கள் இழக்கப்படும். தொடர்பு விவரங்களும் பிற அமைப்புகளும் மாறாது.", confirm: "மீட்டமைத்து கைமுறையாகத் தொடரவும்", cancel: "ரத்து", mismatch: "புதிய முடிவு ஏற்ற மூலத்திலிருந்து வேறுபடுகிறது. வேறு பரிந்துரையைப் பயன்படுத்தும் முன் அசல் இருப்பிட விவரங்களை மீட்டமைக்கவும்." },
} as const;
export function manualLocationCopy(locale: string) { return COPY[locale as keyof typeof COPY] ?? COPY.en; }

export function LocationLater({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  const t = useT(); const c = manualLocationCopy(t.locale);
  return <div className="w-full space-y-1 rounded-lg border border-line p-3">
    <label className="flex min-h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />{c.later}</label>
    {checked && <p className="text-sm text-fg-muted">{c.note}</p>}
  </div>;
}

export function RestoreManualLocation({ onRestore, mismatch = false }: { onRestore: () => void; mismatch?: boolean }) {
  const t = useT(); const c = manualLocationCopy(t.locale);
  const [confirming, setConfirming] = useState(false);
  return <div className="w-full space-y-2">
    {mismatch && <p role="alert" className="text-sm">{c.mismatch}</p>}
    {!confirming ? <button type="button" className="min-h-11 text-sm underline" onClick={() => setConfirming(true)}>{c.reset}</button> :
      <div className="space-y-2 rounded-lg border border-line p-3">
        <p className="text-sm">{c.explain}</p>
        <button type="button" className="min-h-11 rounded bg-brand-600 px-3 text-sm text-white" onClick={() => { setConfirming(false); onRestore(); }}>{c.confirm}</button>
        <button type="button" className="ml-3 min-h-11 text-sm underline" onClick={() => setConfirming(false)}>{c.cancel}</button>
      </div>}
  </div>;
}
