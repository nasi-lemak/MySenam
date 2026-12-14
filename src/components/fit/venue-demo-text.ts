import type { Locale } from "@/lib/i18n";

const words = {
  "title": [
    "Try a sample venue",
    "Cuba pusat contoh",
    "体验示例场馆",
    "மாதிரி மையத்தை முயலுங்கள்"
  ],
  "lead": [
    "Book a badminton court, switch to the front desk, then see the manager's figures change. This is an interactive simulation, not the live application.",
    "Tempah gelanggang badminton, beralih ke kaunter, kemudian lihat angka pengurus berubah. Ini simulasi interaktif, bukan aplikasi sebenar.",
    "预订羽毛球场，切换到前台，再查看经理的数据变化。这是交互模拟，不是真实应用。",
    "பேட்மிண்டன் கோர்ட்டை முன்பதிவு செய்து, வரவேற்புக்கு மாறி, மேலாளரின் கணக்குகள் மாறுவதைப் பாருங்கள். இது ஊடாடும் உருவகப்படுத்தல், நேரடி பயன்பாடு அல்ல."
  ],
  "notice": [
    "Sample data only · No real booking, payment or message · Changes stay in this tab until reset or reload.",
    "Data contoh sahaja · Tiada tempahan, bayaran atau mesej sebenar · Perubahan kekal dalam tab ini sehingga ditetapkan semula atau dimuat semula.",
    "仅示例数据 · 不产生真实预订、付款或消息 · 更改仅保留在此标签页，重置或刷新即清除。",
    "மாதிரித் தரவு மட்டுமே · உண்மையான முன்பதிவு, பணம் அல்லது செய்தி இல்லை · மீட்டமைக்கும் வரை அல்லது மீளேற்றும் வரை மாற்றங்கள் இந்தத் தாவலில் மட்டுமே."
  ],
  "customer": [
    "Customer",
    "Pelanggan",
    "顾客",
    "வாடிக்கையாளர்"
  ],
  "desk": [
    "Front desk",
    "Kaunter",
    "前台",
    "வரவேற்பு"
  ],
  "owner": [
    "Manager",
    "Pengurus",
    "经理",
    "மேலாளர்"
  ],
  "roles": [
    "Choose a sample role",
    "Pilih peranan contoh",
    "选择示例角色",
    "மாதிரிப் பங்கைத் தேர்ந்தெடுக்கவும்"
  ],
  "customerHelp": [
    "Choose an available time to make a sample booking. Then switch to the front desk to record payment.",
    "Pilih waktu lapang untuk membuat tempahan contoh. Kemudian beralih ke kaunter untuk merekod bayaran.",
    "选择空闲时段进行模拟预订，再切换到前台登记付款。",
    "மாதிரி முன்பதிவு செய்ய காலியான நேரத்தைத் தேர்ந்தெடுங்கள். பிறகு பணத்தைப் பதிவு செய்ய வரவேற்புக்கு மாறுங்கள்."
  ],
  "deskHelp": [
    "Record a sample counter payment, then check the player in.",
    "Rekod bayaran contoh di kaunter, kemudian daftar masuk pemain.",
    "登记模拟柜台付款，再为球员签到。",
    "மாதிரி கவுண்டர் பணத்தைப் பதிவு செய்து, பின்னர் வீரரின் வருகையைப் பதிவு செய்யுங்கள்."
  ],
  "ownerHelp": [
    "Try a 20% off-peak offer on an empty morning slot. Switch to Customer to book at the sample offer price.",
    "Cuba tawaran luar waktu puncak 20% pada waktu pagi yang lapang. Beralih ke Pelanggan untuk menempah pada harga contoh.",
    "为空闲上午时段试用八折优惠。切换到顾客角色即可按示例优惠价预订。",
    "காலியான காலை நேரத்திற்கு 20% தள்ளுபடியை முயலுங்கள். மாதிரிச் சலுகை விலையில் முன்பதிவு செய்ய வாடிக்கையாளருக்கு மாறுங்கள்."
  ],
  "court": [
    "Court {n}",
    "Gelanggang {n}",
    "{n} 号场",
    "கோர்ட் {n}"
  ],
  "free": [
    "Available",
    "Lapang",
    "可预订",
    "காலியாக உள்ளது"
  ],
  "reserved": [
    "Unpaid booking",
    "Tempahan belum dibayar",
    "未付款预订",
    "செலுத்தாத முன்பதிவு"
  ],
  "paid": [
    "Paid",
    "Dibayar",
    "已付款",
    "செலுத்தப்பட்டது"
  ],
  "arrived": [
    "Checked in",
    "Sudah daftar masuk",
    "已签到",
    "வருகை பதிவு செய்யப்பட்டது"
  ],
  "book": [
    "Book sample slot",
    "Tempah waktu contoh",
    "模拟预订",
    "மாதிரி நேரத்தை முன்பதிவு செய்"
  ],
  "pay": [
    "Record sample payment",
    "Rekod bayaran contoh",
    "登记模拟付款",
    "மாதிரி பணத்தைப் பதிவு செய்"
  ],
  "arrive": [
    "Check in sample player",
    "Daftar masuk pemain contoh",
    "模拟签到",
    "மாதிரி வீரரின் வருகையைப் பதிவு செய்"
  ],
  "offer": [
    "Apply sample 20% offer",
    "Guna tawaran contoh 20%",
    "应用模拟八折优惠",
    "மாதிரி 20% சலுகையைப் பயன்படுத்து"
  ],
  "discount": [
    "Sample offer −20%",
    "Tawaran contoh −20%",
    "示例优惠 −20%",
    "மாதிரிச் சலுகை −20%"
  ],
  "booked": [
    "Booked sample slots",
    "Waktu contoh ditempah",
    "已预订示例时段",
    "முன்பதிவு செய்த மாதிரி நேரங்கள்"
  ],
  "takings": [
    "Sample payments recorded",
    "Bayaran contoh direkodkan",
    "已登记模拟收款",
    "பதிவு செய்த மாதிரிப் பணம்"
  ],
  "arrivals": [
    "Sample arrivals",
    "Daftar masuk contoh",
    "模拟签到人数",
    "மாதிரி வருகைகள்"
  ],
  "reset": [
    "Reset sample venue",
    "Tetapkan semula pusat contoh",
    "重置示例场馆",
    "மாதிரி மையத்தை மீட்டமை"
  ],
  "ready": [
    "Ready to try the actual application? Set up a draft venue.",
    "Sedia mencuba aplikasi sebenar? Sediakan pusat draf.",
    "准备试用真实应用？创建草稿场馆。",
    "உண்மையான பயன்பாட்டை முயலத் தயாரா? வரைவு மையத்தை அமைக்கவும்."
  ],
  "noscript": [
    "Enable JavaScript for the simulation, or explore the real-screen walkthrough below.",
    "Dayakan JavaScript untuk simulasi atau lihat panduan skrin sebenar di bawah.",
    "启用 JavaScript 以运行模拟，或浏览下方真实界面导览。",
    "உருவகப்படுத்தலுக்கு JavaScript-ஐ இயக்குங்கள் அல்லது கீழே உள்ள உண்மைத் திரை வழிகாட்டியைப் பாருங்கள்."
  ],
  "updated": [
    "Sample venue updated.",
    "Pusat contoh dikemas kini.",
    "示例场馆已更新。",
    "மாதிரி மையம் புதுப்பிக்கப்பட்டது."
  ]
} as const;
export type DemoText = { [K in keyof typeof words]: string };
export function demoText(locale: Locale): DemoText {
  const index = ({ en: 0, ms: 1, zh: 2, ta: 3 } as const)[locale] ?? 0;
  return Object.fromEntries(Object.entries(words).map(([key, values]) => [key, values[index]])) as DemoText;
}
