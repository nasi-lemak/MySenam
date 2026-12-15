"use client";
import { useT } from "./Language";
import { ADDRESS_LIMITS, type AddressDetails, type AddressKey } from "@/lib/venue-address";
import { region } from "@/lib/region";
const COPY = {
  en: { title: "More address details (optional)", hint: "Help players find the correct building, level or unit. Use your own venue information.", building: "Building / complex", unit: "Unit / lot", floor: "Floor / level", locality: "Neighbourhood / locality", city: "City", state: "State", postcode: "Postcode", save: "Save address details", failed: "Could not save address details.", done: "Address details saved." },
  ms: { title: "Butiran alamat tambahan (pilihan)", hint: "Bantu pemain mencari bangunan, aras atau unit yang tepat. Gunakan maklumat venue sendiri.", building: "Bangunan / kompleks", unit: "Unit / lot", floor: "Aras / tingkat", locality: "Kawasan kejiranan", city: "Bandar", state: "Negeri", postcode: "Poskod", save: "Simpan butiran alamat", failed: "Butiran alamat tidak dapat disimpan.", done: "Butiran alamat disimpan." },
  zh: { title: "更多地址资料（选填）", hint: "帮助球员找到正确的建筑、楼层或单位。请使用您场馆自己的资料。", building: "建筑 / 综合体", unit: "单位 / 铺位", floor: "楼层", locality: "社区 / 地区", city: "城市", state: "州", postcode: "邮编", save: "保存地址资料", failed: "无法保存地址资料。", done: "地址资料已保存。" },
  ta: { title: "கூடுதல் முகவரி விவரங்கள் (விருப்பம்)", hint: "சரியான கட்டிடம், தளம் அல்லது அலகைக் கண்டறிய உதவுங்கள். அரங்கின் சொந்த தகவலைப் பயன்படுத்தவும்.", building: "கட்டிடம் / வளாகம்", unit: "அலகு / மனை", floor: "தளம்", locality: "அக்கம் / வட்டாரம்", city: "நகரம்", state: "மாநிலம்", postcode: "அஞ்சல் குறியீடு", save: "முகவரி விவரங்களைச் சேமிக்கவும்", failed: "முகவரி விவரங்களைச் சேமிக்க முடியவில்லை.", done: "முகவரி விவரங்கள் சேமிக்கப்பட்டன." },
} as const;
export function addressCopy(locale: string) { return COPY[locale as keyof typeof COPY] ?? COPY.en; }

export function AddressDetailsFields({ value, onChange }: { value: AddressDetails; onChange: (next: AddressDetails) => void }) {
  const t = useT();
  const c = addressCopy(t.locale);
  const sg = region().country === "SG";
  const keys = (Object.keys(ADDRESS_LIMITS) as AddressKey[]).filter(k => !sg || (k !== "state" && k !== "city"));
  return <details className="w-full space-y-2 rounded-lg border border-line p-3" open={Object.values(value).some(Boolean) || undefined}>
    <summary className="min-h-11 cursor-pointer text-sm font-medium">{c.title}</summary>
    <p className="text-sm text-slate-600">{c.hint}</p>
    <div className="grid gap-2 sm:grid-cols-2">
      {keys.map(k => <label key={k} className="text-sm">{c[k]}
        <input type="text" inputMode={k === "postcode" ? "numeric" : undefined}
          pattern={k === "postcode" ? (sg ? "[0-9]{6}" : "[0-9]{5}") : undefined}
          maxLength={k === "postcode" && !sg ? 5 : ADDRESS_LIMITS[k]}
          value={value[k] ?? ""} onChange={ev => onChange({ ...value, [k]: ev.target.value })}
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" />
      </label>)}
    </div>
  </details>;
}
