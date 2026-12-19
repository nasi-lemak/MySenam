// The Malay of the staff dictionary's guide-setup area: the same keys as the English
// in ../guide-setup.ts, which is authoritative. In the browser every area's Malay
// comes together, when the dashboard is read in it (lib/staff-i18n/deferred.ts).

import type en from "../guide-setup";

const ms: Record<keyof typeof en, string> = {
  // ---------------------------------------------------------------- the journey
  "gs.heading": "Sediakan pusat anda",
  "gs.intro":
    "Jawab beberapa soalan tentang perniagaan anda dan MySenam membina pelan daripadanya dan daripada apa yang telah anda simpan. Apa sahaja yang anda lakukan di sini disimpan di tempat yang sama seperti pada skrin lain.",
  "gs.review": "Semak perniagaan saya",
  "gs.history":
    "Pusat anda sudah mempunyai tempahan: panduan ini menyemak dan menambah, dan tidak pernah mengubah tetapan yang disimpan melainkan anda menyimpannya dalam skrinnya sendiri.",
  "gs.entry.heading": "Mulakan dengan satu perkara",
  "gs.entry.activity": "Tambah aktiviti",
  "gs.entry.programme": "Tambah program atau kelas",
  "gs.entry.branch": "Tambah cawangan",
  "gs.entry.staff": "Jemput kakitangan",
  "gs.entry.policy": "Semak dasar",
  "gs.focus.banner": "Anda sedang melihat satu bahagian penyediaan: {what}.",
  "gs.focus.all": "Tunjukkan seluruh pelan",
  "gs.unanswered": "{n} soalan tentang perniagaan anda masih belum dijawab.",
  "gs.answerNow": "Jawab sekarang",
  "gs.progress": "{done} daripada {total} langkah wajib selesai",
  "gs.progress.none": "Tiada langkah ini yang wajib sebelum beroperasi.",
  "gs.progress.other": "{n} langkah lain adalah pilihan atau perlu disemak.",
  "gs.nav": "Langkah penyediaan",
  "gs.nav.toggle": "Langkah ({n})",
  "gs.stale":
    "Seseorang menyimpan jawapan sejak anda membukanya. Jawapan terkini dipaparkan sekarang dan apa yang anda masukkan masih ada di sini. Semak dan simpan semula.",
  // ---------------------------------------------------------------- the step card
  "gs.card.because": "Mengapa anda melihat ini",
  "gs.card.more": "Butiran lanjut",
  "gs.card.notSaved": "Cadangan bukan tetapan yang disimpan: tiada apa yang berubah sehingga anda menyimpannya sendiri.",
  "gs.card.before": "Sebelum anda menyimpan",
  "gs.card.doHere": "Lakukan di sini",
  "gs.card.hide": "Sembunyikan",
  "gs.card.goTo": "Pergi ke {step}",
  "gs.nature.recommendation": "Cadangan",
  "gs.nature.saved": "Tetapan disimpan",
  "gs.nature.choice": "Pilihan anda",
  "gs.nature.platform": "Peraturan platform",
  // ---------------------------------------------------------------- why a step is shown
  "gs.because.focus": "Kerana anda meminta ini disediakan.",
  "gs.because.prerequisite": "Kerana langkah yang anda minta memerlukannya dahulu.",
  "gs.because.answer.competitions": "Kerana anda berkata anda mahu mengendalikan kejohanan atau liga.",
  "gs.because.answer.discounts": "Kerana anda berkata anda mahu menawarkan diskaun.",
  "gs.because.fact.shared": "Kerana anda sudah mempunyai kemudahan yang dikongsi atau dipautkan.",
  "gs.because.fact.pricing": "Kerana setiap pusat menetapkan harganya.",
  "gs.because.fact.peak": "Kerana gelanggang anda sudah mempunyai kadar puncak dan luar puncak yang berbeza.",
  "gs.because.fact.scheduled": "Kerana perubahan harga atau waktu dari tarikh kemudian sudah ditetapkan.",
  "gs.because.fact.history": "Kerana pusat anda sudah mempunyai tempahan, jadi perubahan harus bertarikh.",
  "gs.because.fact.discounts": "Kerana anda sudah mempunyai konsesi atau kod promosi.",
  "gs.because.fact.requirements": "Kerana anda sudah meminta kelulusan sebelum sesetengah tempahan.",
  "gs.because.fact.staff": "Kerana anda sudah mempunyai kakitangan meja depan atau jemputan yang dihantar.",
  "gs.because.fact.counter": "Kerana kakitangan sudah menerima bayaran di kaunter.",
  "gs.because.fact.einvoicing": "Kerana e-invois sudah dihidupkan.",
  "gs.because.fact.taxRegistered": "Kerana pusat anda berdaftar untuk cukai di Malaysia.",
  "gs.because.fact.programmes": "Kerana anda sudah mengendalikan kejohanan, liga atau permainan terbuka.",
  // ---------------------------------------------------------------- steps: titles, why, rules, consequences, recommendations
  "gs.step.activities.title": "Tawarkan aktiviti yang anda pilih",
  "gs.step.activities.why":
    "Setiap aktiviti mempunyai peraturan permulaannya sendiri dan nota tentang apa yang boleh dan tidak boleh dilakukan oleh MySenam untuknya. Gelanggang atau bilik ditambah untuknya dalam langkah seterusnya.",
  "gs.step.courts.rule":
    "MySenam tidak pernah membenarkan dua tempahan mengambil gelanggang yang sama pada masa yang sama, atau lebih ramai orang ke dalam ruang berkongsi daripada tempat yang ada.",
  "gs.step.shared.title": "Kemudahan berkongsi dan berpaut",
  "gs.step.shared.why":
    "Apabila padang besar dan gelanggang yang lebih kecil berkongsi satu lantai, menempah satu perlu menarik yang lain daripada jualan. Pautkan supaya tiada sesiapa ditempah dua kali.",
  "gs.step.shared.rule":
    "Dua tempahan tidak boleh bertindih pada ruang yang sama, dan gelanggang berpaut disemak bersama: MySenam menguatkuasakannya apa sahaja yang anda tetapkan.",
  "gs.step.photos.title": "Tambah foto muka depan dan kemudahan anda",
  "gs.step.photos.why":
    "Pemain memilih berdasarkan perkara ini: foto gelanggang anda, dan kemudahan yang ada, seperti bilik mandi, tempat letak kereta, surau atau penghawa dingin.",
  "gs.step.prices.title": "Semak harga anda",
  "gs.step.prices.why": "Setiap gelanggang mempunyai harga sejam untuk waktu luar puncak dan waktu puncak.",
  "gs.step.prices.consequence":
    "Harga yang disimpan di sini terpakai mulai sekarang untuk tempahan yang dibuat selepasnya. Tempahan yang sudah dibuat kekal pada harga ia dijual. Untuk menetapkan harga dari tarikh kemudian, gunakan Harga dari tarikh.",
  "gs.step.peak.title": "Pilih bila harga puncak terpakai",
  "gs.step.peak.why": "Harga puncak terpakai pada waktu dan hari yang anda pilih, dan pada cuti yang anda senaraikan.",
  "gs.step.peak.consequence":
    "Perubahan hanya terpakai mulai sekarang untuk harga baharu; tempahan yang sudah dibuat kekal pada harganya. Waktu puncak dan cuti berubah sejak ia disimpan, bukan dari tarikh kemudian.",
  "gs.step.peak.rule":
    "Masa dikenakan harga hingga ke minit: satu jam yang merentasi permulaan waktu puncak dikenakan sebahagian pada setiap kadar, melainkan peraturan tempahan gelanggang menetapkan harga tempahan pada waktu mulainya.",
  "gs.step.peak.rec":
    "Sehingga anda mengubahnya, harga puncak terpakai pada hari bekerja dari {fromMin} hingga {untilMin} dan sepanjang hari pada hujung minggu. Pastikan ini sesuai dengan pusat anda.",
  "gs.step.holidays.title": "Isikan cuti umum",
  "gs.step.holidays.why": "Cuti dalam senarai anda dikenakan harga seperti hujung minggu, pada harga puncak anda. Isikan cuti umum yang akan datang bagi negeri anda sekali gus.",
  "gs.step.priceDates.title": "Ubah harga atau waktu dari tarikh tertentu",
  "gs.step.priceDates.why":
    "Umumkan kenaikan harga atau waktu operasi baharu lebih awal: pelanggan dikenakan dan ditawarkan yang baharu dari tarikh itu, dan yang lama sehingga itu.",
  "gs.step.priceDates.consequence":
    "Dari tarikh yang anda pilih, tempahan untuk tarikh itu atau selepasnya dikenakan harga baharu. Tempahan yang sudah dibuat kekal pada harga ia dijual, dan kadar hari ini kekal berkuat kuasa sehingga itu. Waktu yang akan meninggalkan tempahan sedia ada di luarnya ditolak, dan tempahan yang menghalang disenaraikan.",
  "gs.step.priceDates.scheduled": "{n} perubahan dari tarikh kemudian sudah ditetapkan. Ia belum berkuat kuasa.",
  "gs.step.discounts.title": "Sediakan diskaun",
  "gs.step.discounts.why": "Harga konsesi (seperti kadar pelajar atau warga emas) dan kod promosi mengurangkan apa yang dibayar pelanggan.",
  "gs.step.discounts.consequence":
    "Harga konsesi dan kod promosi kedua-duanya ialah diskaun. Sama ada seorang pelanggan boleh menggunakan kedua-duanya pada satu tempahan ialah tetapan tersendiri di bawah Kod promosi; sehingga anda mengubahnya, hanya satu diskaun terpakai pada satu tempahan.",
  "gs.step.bookingRules.title": "Tetapkan tempoh tempahan dan jarak antara tempahan",
  "gs.step.bookingRules.why":
    "Tentukan bila tempahan boleh bermula, berapa lama ia berjalan dan berapa banyak masa dikosongkan di antaranya untuk pembersihan atau pertukaran.",
  "gs.step.bookingRules.consequence":
    "Peraturan yang diubah terpakai pada tempahan yang dibuat selepas itu; tempahan yang sudah dibuat kekal dengan jarak ia dibuat. Tiada sesiapa, termasuk pengurus, boleh menempah ke dalam masa yang dikosongkan.",
  "gs.step.bookingRules.rule":
    "Tempahan tidak pernah bertindih dan tidak pernah melanggar jarak yang anda tetapkan, dan perubahan peraturan tidak pernah memindahkan tempahan yang sudah dibuat.",
  "gs.step.bookingRules.rec": "Untuk {activity}, peraturan permulaan MySenam sendiri menetapkan tempahan selama {minutes} minit.",
  "gs.step.cancellation.rule":
    "Sebelum had masa pembatalan, pelanggan sentiasa mendapat semua wangnya kembali. Selepas itu, melainkan anda membenarkan pembatalan lewat dalam talian di bawah, mereka tidak boleh membatalkan dalam talian dan perlu menghubungi anda; kakitangan masih boleh membatalkan untuk mereka.",
  "gs.step.guardians.rule":
    "Umur dan siapa yang bersetuju untuk kanak-kanak direkodkan seperti yang diisytiharkan oleh orang dewasa; MySenam tidak mengesahkannya dan tidak mengumpul dokumen pengenalan.",
  "gs.step.requirements.title": "Minta kelulusan sebelum sesetengah tempahan",
  "gs.step.requirements.why":
    "Untuk aktiviti yang memerlukan kelulusan, pensijilan atau persetujuan ibu bapa, tetapkan apa yang mesti ada sebelum tempahan dibenarkan.",
  "gs.step.communications.title": "Semak mesej pelanggan",
  "gs.step.communications.why":
    "Pelanggan menerima pengesahan, peringatan dan resit melalui e-mel. Mesej WhatsApp adalah pilihan dan hanya dihantar jika sistem ini menyediakan WhatsApp.",
  "gs.step.communications.rule":
    "Mesej dihantar melalui perkhidmatan e-mel sistem ini sendiri. MySenam tidak dapat menunjukkan dari sini bahawa ia sampai: uji dengan alamat anda sendiri.",
  "gs.step.staff.title": "Jemput kakitangan anda",
  "gs.step.staff.why":
    "Setiap orang log masuk dengan akaun sendiri, jadi setiap tempahan, bayaran dan perubahan direkodkan atas nama mereka. Meja depan menjalankan hari itu; pengurus juga menyediakan pusat.",
  "gs.step.staff.rule":
    "Jemputan dihantar melalui e-mel dan orang itu memilih kata laluannya sendiri. Meja depan tidak boleh mengubah tetapan, harga atau bayaran balik; hanya pengurus boleh.",
  // Bringing the customers the venue already has across (lib/customer-import.ts)
  "gs.step.bringCustomers.title": "Bawa pelanggan anda masuk",
  "gs.step.bringCustomers.why":
    "Berpindah daripada WhatsApp dan buku catatan, atau aplikasi lain? Tampal pelanggan, ahli, baki pas dan kredit serta slot mingguan pelanggan tetap anda daripada hamparan, buat pratonton, kemudian import.",
  "gs.step.bringCustomers.rule":
    "Tiada apa-apa ditulis sehingga anda mengimport, import berlaku sepenuhnya atau tidak langsung, dan tiada sesiapa dihantar mesej atau diberi akaun. Baki dibawa ke hadapan, bukan dijual: tiada resit dan tiada apa-apa dalam kutipan.",
  "gs.more.bring-customers":
    "Di bawah Pusat & kakitangan, Bawa pelanggan anda masuk mengambil satu jenis pada satu masa: pelanggan (dicari di kaunter mengikut nombor), ahli, baki pas dan kredit, dan slot mingguan yang ditempah belum dibayar di kaunter. Kanak-kanak, umur dan penjaga tidak dibawa masuk. Minta penasihat anda mengesahkan baki pembukaan.",
  "gs.because.fact.newHere": "Pusat anda belum mempunyai tempahan di MySenam.",
  "gs.step.counter.title": "Semak cara kakitangan menerima bayaran di kaunter",
  "gs.step.counter.why": "Kakitangan merekodkan setiap bayaran di kaunter sebagai tunai, QR, pindahan atau kad, dan ia muncul dalam cash-up hari itu.",
  "gs.step.counter.consequence":
    "Menandakan tempahan sebagai dibayar di kaunter merekodkan cara ia dibayar dan memberi resit. MySenam tidak menerima atau memindahkan wang itu, dan resit tidak pernah dipadam: kesilapan dibetulkan dengan nota kredit.",
  "gs.step.onlinePayment.recMy":
    "Billplz ialah penyedia pembayaran dalam talian yang ditawarkan MySenam untuk pusat di Malaysia. Tiada apa disambungkan sehingga anda menyambungkan akaun anda sendiri.",
  "gs.step.onlinePayment.recOther":
    "Stripe ialah penyedia pembayaran dalam talian yang ditawarkan MySenam di luar Malaysia. Tiada apa disambungkan sehingga anda menyambungkan akaun anda sendiri.",
  "gs.step.einvoicing.title": "E-invois",
  "gs.step.einvoicing.why":
    "Sesetengah perniagaan di Malaysia mesti menghantar e-invois kepada LHDN. MySenam boleh menyediakan dan menghantarnya setelah anda menghidupkannya.",
  "gs.step.einvoicing.rule":
    "Sama ada perniagaan anda mesti mengeluarkan e-invois, dan bermula bila, adalah untuk anda dan akauntan anda tentukan. MySenam tidak menentukannya, dan sambungannya kepada LHDN belum disemak dengan perkhidmatan sebenar.",
  "gs.step.tournaments.title": "Kendalikan kejohanan atau liga",
  "gs.step.tournaments.why":
    "Kejohanan dan liga mempunyai peserta, cabutan, perlawanan dan keputusan. Pengurus menyediakannya; meja depan mengendalikan penyertaan dan keputusan.",
  "gs.step.testBooking.rule":
    "Tempahan yang dibuat semasa pusat anda masih draf ditandakan sebagai ujian, tidak dimasukkan dalam angka dan laporan anda, dan tiada sesiapa dimaklumkan. Wang yang direkodkan padanya ialah wang sebenar: ia mesti dikosongkan atau disimpan sebagai sebenar sebelum anda beroperasi.",
  "gs.step.launch.title": "Semak anda sudah bersedia, kemudian beroperasi",
  "gs.step.launch.why":
    "Ini menunjukkan apa yang telah disediakan, apa yang masih diperlukan dan apa yang MySenam tidak dapat semak untuk anda. Beroperasi dimohon dengan butang di bahagian atas papan pemuka.",
  "gs.step.launch.rule":
    "MySenam menunjukkan apa yang diketahuinya: tidak pernah satu skor tunggal, dan ia tidak pernah menyebut penyedia pembayaran atau sambungan e-invois telah disahkan sehingga pembayaran atau penghantaran sebenar telah melaluinya.",
  "gs.step.details.consequence":
    "Waktu operasi yang anda simpan terpakai mulai hari ini: pelanggan hanya boleh menempah di dalamnya. MySenam menolak waktu yang akan meninggalkan tempahan sedia ada di luarnya dan menyenaraikan tempahan itu supaya anda boleh memindahkan atau membatalkannya dahulu.",
  "gs.step.details.rule": "Pelanggan hanya boleh menempah dalam waktu operasi anda, dan hari tutup tidak menerima tempahan.",
  // ---------------------------------------------------------------- the longer explanation of each step (`gs.more.<step id>`)
  "gs.more.details":
    "Waktu operasi anda menentukan masa yang dipaparkan untuk tempahan. Waktu biasa dipaparkan di sini; waktu yang berbeza mengikut hari, hari tutup dan cuti ditetapkan dalam {place}. Untuk mengubah waktu dari tarikh kemudian, gunakan bahagian di bawah. Menyatakan waktu itu betul seperti sedia ada dikira sebagai telah menyemaknya.",
  "gs.more.copied-branch":
    "Cawangan yang dimulakan daripada persediaan cawangan lain menyalin harga, waktu dan peraturannya. Ia tidak menyalin pelanggan, wang, kakitangan, jurulatih, akaun pembayaran atau kunci. Pastikan salinan itu sesuai untuk cawangan ini, kemudian nyatakan anda telah menyemaknya.",
  "gs.more.branches":
    "Setiap cawangan ialah pusat tersendiri dengan gelanggang, kakitangan, harga dan tempahannya sendiri. Apabila anda menambah cawangan, anda boleh memulakannya daripada yang sedia ada, yang menyalin persediaan tetapi tidak pernah pelanggan, wang atau rahsia. Pengurus perniagaan menambah cawangan.",
  "gs.more.photos":
    "Tambah foto muka depan dan tandakan kemudahan yang ada di bawah {place}: kedua-duanya dipaparkan pada halaman pusat anda dan dalam carian. Ia pilihan, dan selesai apabila ada foto dan sekurang-kurangnya satu kemudahan.",
  "gs.more.activities":
    "MySenam mengenali senarai aktiviti, setiap satu dengan peraturan tempahan biasanya dan nota jika ada sesuatu yang tidak disokong. Jika anda memilih aktiviti di sini, tambah gelanggang, bilik atau lorong untuknya dalam langkah seterusnya. Aktiviti anda sendiri boleh ditambah dalam Gelanggang & kadar.",
  "gs.more.courts":
    "Pilih aktiviti dan MySenam mengisi persediaan biasanya: apa nama setiap satu (gelanggang, lorong, bilik), berapa banyak, dan berapa orang yang boleh masuk. Tetapkan harga dan tambahkannya; anda boleh mengubah mana-mana kemudian dalam Gelanggang & kadar. Kadar adalah sejam, dan harga 0 menjadikannya percuma.",
  "gs.more.equipment":
    "Peralatan untuk disewa ditambah seperti gelanggang: pilih aktiviti, nyatakan berapa banyak item, harga, dan deposit jika anda memegangnya. Pelanggan menempahnya mengikut jam, dan kakitangan menyerahkan serta menerima semula peralatan daripada senarai hari itu.",
  "gs.more.shared-resources":
    "Kemudahan berkongsi mempunyai beberapa tempat dalam satu slot tempahan (lorong kolam, studio). Gelanggang berpaut berkongsi satu lantai: menempah padang besar menarik gelanggang kecil di bawahnya daripada jualan, dan sebaliknya. Tetapkan pautan dalam Gelanggang & kadar.",
  "gs.more.prices":
    "Setiap gelanggang mempunyai harga luar puncak dan puncak sejam; ahli boleh mempunyai harga sendiri. Masa dikenakan harga hingga ke minit. Di sini anda boleh menyemak kadar setiap gelanggang; pusat yang mempunyai tempahan mengubah harga dari tarikh tertentu, supaya tiada apa dinilai semula secara tidak sengaja.",
  "gs.more.peak-hours":
    "Pilih waktu yang dikira puncak pada hari bekerja dan hujung minggu, hari mana ialah hujung minggu, dan senaraikan cuti yang dikenakan harga seperti hujung minggu. Cuti boleh diisi daripada senarai cuti umum sekali gus; tiada apa ditambah sehingga anda menekan butang.",
  "gs.more.holidays": "Kalendar cuti umum mengisi setiap cuti yang akan datang: cuti kebangsaan dan, di Malaysia, cuti negeri anda sendiri. Negeri yang disebut dalam alamat anda dipilih dahulu; pilih negeri lain jika salah. Semak senarai, buang hari anda dibuka seperti biasa, dan tambah cuti anda sendiri. Tiada apa ditambah sehingga anda menekan Isi.",
  "gs.more.price-dates":
    "Tetapkan harga atau waktu operasi baharu dari tarikh yang anda pilih. Sehingga tarikh itu yang hari ini terpakai; dari tarikh itu, tempahan untuk tarikh itu atau selepasnya menggunakan yang baharu, dan tempahan yang sudah dibuat kekal pada harga ia dijual. Setiap perubahan boleh diedit atau ditarik balik sehingga tarikhnya.",
  "gs.more.discounts":
    "Konsesi ialah diskaun tetap untuk sesuatu kumpulan (pelajar, warga emas) yang disemak oleh kakitangan; kod promosi ialah diskaun yang ditaip pelanggan. Tambah konsesi dalam Gelanggang & kadar dan kod promosi dalam Kredit & pas.",
  "gs.more.booking-rules":
    "Peraturan tempahan menyatakan bila tempahan boleh bermula, berapa lama ia berjalan, berapa notis diperlukan, dan apa yang dikosongkan di sekelilingnya. Ia boleh ditetapkan untuk seluruh pusat, satu aktiviti atau satu gelanggang; yang paling khusus diutamakan.",
  "gs.more.cancellation-terms":
    "Had masa ialah berapa jam sebelum tempahan pelanggan masih boleh membatalkan dalam talian. Selepas itu, kakitangan masih boleh membatalkan untuk mereka, dan syarat menyatakan sama ada pusat menyimpan bahagian, sama ada gelanggang boleh dikembalikan lewat dan bagaimana wang yang dibayar dipulangkan. Tempahan yang sudah dibuat kekal dengan syarat ia dibuat.",
  "gs.more.guardians":
    "Tempahan kanak-kanak dibuat oleh orang dewasa yang bersetuju untuk mereka. MySenam merekodkan umur kanak-kanak dan persetujuan orang dewasa seperti yang diisytiharkan dan tidak mengesahkan kedua-duanya. Pilih aktiviti mana yang memerlukan kelulusan dahulu dalam Gelanggang & kadar.",
  "gs.more.participant-requirements":
    "Untuk aktiviti yang memerlukan kelulusan kakitangan, pensijilan yang direkodkan atau persetujuan ibu bapa, tetapkan apa yang mesti ada pada pelanggan sebelum menempah. Jika anda menerima permohonan dalam talian, pelanggan boleh memohon daripada halaman anda.",
  "gs.more.unattended":
    "Apabila tiada sesiapa di kaunter, orang masuk sendiri dengan kod pintu. Tambah telefon kecemasan dan butiran: ia dipaparkan kepada sesiapa yang masuk. Kolam dan aktiviti air lain tidak pernah dibiarkan tanpa kakitangan.",
  "gs.more.communications":
    "Pengesahan, peringatan, resit dan notis perubahan dihantar melalui e-mel dalam bahasa pelanggan. Amaran tempahan memberitahu anda apabila sesuatu ditempah. Nombor WhatsApp milik pusat sendiri tidak disokong; pelanggan boleh ditawarkan pautan klik-untuk-sembang ke nombor pusat.",
  "gs.more.staff":
    "Jemput pengurus atau kakitangan meja depan melalui e-mel; mereka memilih kata laluan sendiri. Pengurus cawangan menjemput meja depan untuk cawangannya sahaja; pengurus perniagaan menguruskan pengurus. Setiap orang boleh menggunakan papan pemuka dalam bahasa Inggeris, Melayu atau Cina.",
  "gs.more.coaches": "Jurulatih mempunyai waktu dan kadar sendiri dan ditempah untuk pelajaran. Tambah jurulatih pada skrin Kelas.",
  "gs.more.coach-hours": "Jurulatih tanpa waktu mingguan tidak boleh ditempah untuk pelajaran. Berikan setiap jurulatih waktunya pada skrin Kelas.",
  "gs.more.counter-payments":
    "Di kaunter, kakitangan menerima bayaran tempahan mengikut cara pelanggan membayar dan merekodkannya sebagai tunai, QR, pindahan atau kad. Cash-up hari itu mengiranya. Bayaran kaunter tidak memerlukan akaun pembayaran dalam talian.",
  "gs.more.online-payment":
    "Pelanggan boleh membayar dalam talian untuk menahan tempahan, dengan akaun anda sendiri pada penyedia pembayaran: wang masuk kepada anda. Sambungkannya dalam {place}. Sambungan hanya dibuktikan oleh pembayaran sebenar, jadi sehingga satu diterima anggap ia belum diuji.",
  "gs.more.einvoicing":
    "Hidupkan e-invois dalam {place} setelah anda dan akauntan anda memutuskan ia terpakai. MySenam menyimpan rekod setiap e-invois yang dihantar. Pautannya kepada LHDN belum disemak dengan perkhidmatan sebenar.",
  "gs.more.classes": "Kelas mempunyai masa, tempat, harga dan jurulatih, dan dijual secara satu-satu atau sebagai kursus. Jadualkannya pada skrin Kelas.",
  "gs.more.memberships":
    "Keahlian memberi ahli harga dan faedah sendiri untuk tempoh tertentu; pas menjual beberapa lawatan terlebih dahulu. Kedua-duanya disediakan dalam Kredit & pas.",
  "gs.more.tournaments":
    "Kejohanan dan liga mempunyai peserta, perlawanan dan keputusan; pengurus menyediakannya dan meja depan mengendalikan penyertaan dan keputusan. Pusat yang hanya menerima tempahan gelanggang tidak memerlukan ini.",
  "gs.more.test-booking":
    "Buat tempahan pada halaman anda sendiri sebagai pelanggan, kemudian cari ia pada senarai hari kakitangan, pindahkan atau batalkannya dan, jika anda menggunakannya, terima bayaran kaunter. Sehingga anda beroperasi ia ditandakan sebagai ujian dan tidak dimasukkan dalam angka anda. Apabila anda bersedia, sepanduk di bahagian atas papan pemuka mengosongkan atau menyimpan tempahan ujian anda.",
  "gs.more.launch":
    "Draf memohon untuk beroperasi daripada sepanduk di bahagian atas papan pemuka, dan beroperasi setelah pemilik sistem meluluskannya jika ia memerlukannya. Tiada apa di sini menghidupkan penyedia pembayaran atau perkhidmatan mesej untuk anda.",
  // ---------------------------------------------------------------- discovery: the questions
  "gs.disc.heading": "Tentang perniagaan anda",
  "gs.disc.intro": "Beberapa soalan ringkas, satu demi satu. Langkau yang anda tidak pasti: anda boleh kembali kepadanya.",
  "gs.disc.known": "{n} perkara yang sudah kami ketahui daripada tetapan anda",
  "gs.disc.fromSettings": "daripada tetapan anda",
  "gs.disc.progress": "Soalan {n} daripada {total}",
  "gs.disc.back": "Kembali",
  "gs.disc.next": "Simpan dan teruskan",
  "gs.disc.finish": "Simpan dan selesai",
  "gs.disc.skip": "Tidak pasti: langkau",
  "gs.disc.toPlan": "Pergi ke pelan saya",
  "gs.disc.yes": "Ya",
  "gs.disc.no": "Tidak",
  "gs.disc.noneTicked": "Biarkan kedua-duanya tidak ditanda jika anda tidak menjual mana-mana, kemudian teruskan.",
  "gs.disc.nothing": "Tiada apa untuk ditanya: tetapan yang disimpan sudah menjawab setiap soalan.",
  "gs.disc.suggested": "Dicadangkan untuk jenis pusat anda",
  "gs.disc.moreActivities": "Lagi aktiviti",
  "gs.disc.allActivities": "Semua aktiviti",
  "gs.disc.limit": "Had",
  "gs.q.types.title": "Apakah jenis pusat yang anda kendalikan?",
  "gs.q.types.help": "Pilih semua yang sesuai. Ini menentukan aktiviti dan langkah yang dicadangkan dahulu.",
  "gs.q.activities.title": "Aktiviti apakah yang akan anda tawarkan?",
  "gs.q.activities.help":
    "Tanda setiap satu. Jika MySenam tidak dapat melakukan segala yang biasanya diperlukan oleh pusat untuk sesuatu aktiviti, ia dinyatakan di sini.",
  "gs.q.customersDo.title": "Apakah yang akan dilakukan pelanggan di pusat anda?",
  "gs.q.customersDo.help": "Menempah gelanggang atau bilik, menyertai kelas, membeli keahlian, menyewa peralatan: pilih semua yang berkenaan.",
  "gs.q.resources.title": "Berapa banyak gelanggang, bilik atau kemudahan lain yang anda ada?",
  "gs.q.resources.help": "Anggaran kasar sudah memadai. Ia menentukan bagaimana anda dipandu untuk menambahnya.",
  "gs.q.branches.title": "Adakah anda mempunyai satu lokasi atau beberapa?",
  "gs.q.branches.help": "Beberapa lokasi disediakan sebagai cawangan satu perniagaan.",
  "gs.q.staffing.title": "Adakah pusat mempunyai kakitangan semasa dibuka?",
  "gs.q.staffing.help": "Sentiasa ada kakitangan, hanya sebahagian hari, atau pelanggan masuk sendiri. Ini menentukan sama ada anda diminta butiran kecemasan.",
  "gs.q.channels.title": "Bagaimanakah pelanggan akan menempah?",
  "gs.q.channels.help":
    "Dalam talian pada halaman anda, di kaunter, atau kedua-duanya. Pembayaran dalam talian hanya ditawarkan jika anda memilih dalam talian.",
  "gs.q.memberships.title": "Adakah anda akan menjual keahlian atau pas?",
  "gs.q.memberships.help": "Keahlian memberi ahli harga sendiri; pas menjual beberapa lawatan terlebih dahulu.",
  "gs.q.discounts.title": "Adakah anda akan menawarkan diskaun?",
  "gs.q.discounts.help": "Seperti harga pelajar atau warga emas, atau kod promosi. Jika tidak, tiada langkah diskaun dipaparkan.",
  "gs.q.coaching.title": "Adakah anda akan menawarkan bimbingan atau pelajaran persendirian?",
  "gs.q.coaching.help": "Jurulatih mempunyai waktu sendiri dan ditempah untuk pelajaran.",
  "gs.q.children.title": "Adakah anda akan menerima tempahan untuk kanak-kanak?",
  "gs.q.children.help": "Maka orang dewasa menempah dan bersetuju untuk kanak-kanak, dan anda menentukan aktiviti mana yang memerlukan kelulusan.",
  "gs.q.competitions.title": "Adakah anda mahu mengendalikan kejohanan atau liga?",
  "gs.q.competitions.help": "Jika tidak, tiada apa tentang pemarkahan atau perlawanan dipaparkan.",
  "gs.q.audience.title": "Untuk siapakah pusat ini?",
  "gs.q.audience.help": "Sesiapa sahaja, ahli sahaja, atau kedua-duanya.",
  "gs.opt.customersDo.reserve": "Menempah gelanggang atau bilik",
  "gs.opt.customersDo.classes": "Menyertai kelas",
  "gs.opt.customersDo.memberships": "Membeli keahlian",
  "gs.opt.customersDo.hire": "Menyewa peralatan",
  "gs.opt.resources.one": "Satu kemudahan",
  "gs.opt.resources.few": "Dua hingga enam",
  "gs.opt.resources.several": "Tujuh hingga dua puluh",
  "gs.opt.resources.many": "Lebih daripada dua puluh",
  "gs.opt.branches.one": "Satu lokasi",
  "gs.opt.branches.several": "Lebih daripada satu lokasi",
  "gs.opt.staffing.staffed": "Sentiasa ada orang di kaunter",
  "gs.opt.staffing.partial": "Hanya sebahagian hari",
  "gs.opt.staffing.unattended": "Pelanggan masuk sendiri",
  "gs.opt.channels.online": "Dalam talian, pada halaman kami",
  "gs.opt.channels.counter": "Di kaunter",
  "gs.opt.memberships.memberships": "Keahlian",
  "gs.opt.memberships.passes": "Pas",
  "gs.opt.audience.public": "Sesiapa sahaja",
  "gs.opt.audience.members": "Ahli sahaja",
  "gs.opt.audience.both": "Kedua-duanya",
  // ---------------------------------------------------------------- facts the saved settings already show
  "gs.fact.activities": "Anda sudah menawarkan {n} aktiviti.",
  "gs.fact.resources": "Anda sudah mempunyai {n} gelanggang atau kemudahan lain.",
  "gs.fact.branches": "Perniagaan anda mempunyai {n} lokasi.",
  "gs.fact.staffing": "Pusat anda mempunyai waktu tanpa sesiapa di kaunter.",
  "gs.fact.channels": "Pelanggan boleh membayar dalam talian dan kakitangan menerima bayaran di kaunter.",
  "gs.fact.plans": "Anda sudah menjual {n} keahlian atau pas.",
  "gs.fact.discounts": "Anda sudah mempunyai {n} konsesi atau kod promosi.",
  "gs.fact.coaches": "Anda sudah mempunyai {n} jurulatih.",
  "gs.fact.children": "Kanak-kanak atau kelulusan sudah disediakan.",
  "gs.fact.programmes": "Anda sudah mengendalikan kejohanan, liga atau permainan terbuka.",
  "gs.fact.audienceMembers": "Pusat anda untuk ahli sahaja.",
  "gs.fact.audiencePrivate": "Pusat anda persendirian: hanya orang dalam senaraianya boleh melihatnya.",
  // ---------------------------------------------------------------- the actions run inside the steps
  "gs.act.hours.saved": "Waktu operasi disimpan.",
  "gs.act.hours.confirmed": "Dicatat: waktu anda betul seperti sedia ada.",
  "gs.act.hours.today": "Waktu biasa hari ini: {from} hingga {to}.",
  "gs.act.hours.own": "Sesetengah hari mempunyai waktu sendiri atau tutup setiap minggu: ubah dalam {place}.",
  "gs.act.hours.details": "Waktu berbeza pada sesetengah hari: {place}",
  "gs.act.hours.fromDate": "Ubah waktu dari tarikh kemudian",
  "gs.act.resources.have": "Anda mempunyai {n} gelanggang atau kemudahan lain yang disediakan.",
  "gs.act.prices.locked":
    "Pusat anda sudah mempunyai tempahan, jadi kadar dipaparkan di sini untuk dibaca dan tidak diubah daripada langkah ini. Ubah dari tarikh tertentu supaya tiada apa dinilai semula secara tidak sengaja.",
  "gs.act.prices.toDates": "Harga dari tarikh",
  "gs.act.prices.offPeakOf": "Kadar luar puncak untuk {court}",
  "gs.act.prices.peakOf": "Kadar puncak untuk {court}",
  "gs.act.prices.saved": "Kadar disimpan. Ia terpakai mulai sekarang untuk tempahan baharu.",
  "gs.act.prices.more": "{n} lagi gelanggang: buka Gelanggang & kadar.",
  "gs.act.example.title": "Contoh daripada kadar anda yang disimpan",
  "gs.act.example.none": "Tambah gelanggang berharga untuk melihat contoh.",
  "gs.act.example.note":
    "Dikira dengan pengiraan harga yang sama seperti tempahan, daripada kadar dan waktu puncak anda yang disimpan. Diskaun dan harga ahli tidak termasuk. Setiap jam dalam seminggu, dengan harga ahli, ada di bawah Gelanggang & kadar → Harga yang dibayar pelanggan.",
  "gs.act.example.refresh": "Kemas kini contoh",
  "gs.act.dates.rates": "Harga dari tarikh",
  "gs.act.dates.noCourts": "Tambah gelanggang dahulu.",
  "gs.act.buffer.label": "Pembersihan atau persediaan selepas tempahan (minit)",
  "gs.act.buffer.result":
    "Tempahan dari {start} hingga {end} diikuti {n} minit pembersihan memastikan gelanggang sibuk sehingga {next}: tempahan seterusnya pada gelanggang itu boleh bermula pada waktu itu paling awal.",
  "gs.act.buffer.note": "Hanya contoh: peraturan anda sendiri ditetapkan dalam borang di bawah. Masa yang dikosongkan tidak dikenakan kepada pelanggan.",
  "gs.act.cancel.cutoffSaved": "Had masa pembatalan disimpan.",
  "gs.act.cancel.now": "Hari ini: pelanggan mendapat semua wangnya kembali jika membatalkan lebih daripada {hours} jam sebelum tempahan bermula. {keep}",
  "gs.act.staff.have": "{managers} pengurus, {desk} meja depan, {pending} jemputan belum digunakan.",
  "gs.act.staff.role": "Peranan",
  "gs.act.staff.language": "Bahasa papan pemuka",
  "gs.act.staff.languageDefault": "Belum dipilih",
  "gs.act.staff.password": "Kata laluan (sistem ini tidak boleh menghantar e-mel)",
  "gs.act.staff.invite": "Hantar jemputan",
  "gs.act.staff.add": "Tambah akaun",
  "gs.act.staff.invited": "Jemputan dihantar kepada {email}. Mereka memilih kata laluan sendiri.",
  "gs.act.staff.added": "Akaun dibuat untuk {email}.",
  "gs.act.staff.managerNote": "Pengurus juga boleh menyediakan pusat: harga, waktu, peraturan dan bayaran balik.",
  "gs.act.staff.deskNote": "Meja depan menjalankan hari itu: tempahan, bayaran dan daftar masuk. Ia tidak boleh mengubah tetapan atau harga.",
  "gs.act.launch.draft": "Pusat ini ialah draf: pelanggan belum dapat melihatnya.",
  "gs.act.launch.live": "Pusat ini sudah beroperasi.",
  "gs.lang.en": "English",
  "gs.lang.ms": "Bahasa Melayu",
  "gs.lang.zh": "中文",
  // ---------------------------------------------------------------- try it
  "gs.try.intro":
    "Sebelum anda beroperasi, cuba pusat sebagai pelanggan dan sebagai kakitangan. Semakan hanya ditanda apabila rekod yang disimpan menunjukkan ia dilakukan; jika MySenam tidak dapat mengetahuinya, ia menyatakannya.",
  "gs.try.live":
    "Pusat anda sudah beroperasi, jadi pelanggan melihatnya dan tempahan yang dibuat sekarang ialah tempahan sebenar. MySenam tidak mempunyai tempahan olok-olok untuk pusat yang sudah beroperasi, jadi jangan buat satu. Untuk menyemak harga tanpa menempah, lihat setiap jam dalam seminggu di bawah Gelanggang & kadar → Harga yang dibayar pelanggan. Semakan di bawah menunjukkan apa yang telah dicuba.",
  "gs.try.made": "{n} tempahan ujian dibuat setakat ini, {standing} masih ada.",
  "gs.try.done": "Selesai, daripada rekod yang disimpan",
  "gs.try.todo": "Perlu dibuat",
  "gs.try.unchecked": "Tidak disemak oleh MySenam",
  "gs.try.customer.title": "Buat tempahan ujian dari halaman anda",
  "gs.try.customer.body": "Buka halaman awam anda, pilih masa dan tempah. Apabila log masuk sebagai kakitangan, anda menempah dengan borang kaunter, seperti kaunter hadapan anda nanti; pelanggan melihat borang mereka sendiri, dengan masa dan harga yang sama. Semasa pusat anda masih draf ia ditandakan sebagai ujian, dan tiada sesiapa dimaklumkan.",
  "gs.try.schedule.title": "Lihat pada jadual kakitangan",
  "gs.try.schedule.body": "Cari di bawah Tempahan, ditandakan sebagai ujian. {n} tempahan ujian masih ada sekarang.",
  "gs.try.price.title": "Semak harga",
  "gs.try.price.body":
    "Bandingkan harga yang ditunjukkan tempahan ujian anda dengan contoh ini, dikira daripada kadar anda yang disimpan. MySenam tidak dapat membandingkannya untuk anda.",
  "gs.try.price.none": "Tambah gelanggang berharga untuk mendapat contoh harga.",
  "gs.try.price.row": "{court}: satu jam pada {time} pada {date} berharga {amount}.",
  "gs.try.price.rowPeak": "{court}: satu jam pada {time} pada {date} berharga {amount} (kadar puncak).",
  "gs.try.change.title": "Ubah tempahan",
  "gs.try.change.body":
    "Pindahkan tempahan ujian ke masa lain daripada senarai hari dan semak harga dan gelanggang mengikutinya. MySenam tidak merekodkan sama ada anda melakukannya.",
  "gs.try.cancel.title": "Batalkannya dan baca syarat",
  "gs.try.cancel.body":
    "Batalkan tempahan ujian daripada senarai hari dan baca syarat yang dipaparkan skrin. Hari ini: semuanya dipulangkan jika dibatalkan lebih daripada {hours} jam lebih awal. {keep}",
  "gs.try.cancel.keepNone":
    "Selepas itu mereka tidak boleh membatalkan dalam talian (melainkan anda membenarkan mereka memulangkan gelanggang, tiada bayaran balik, dalam syarat).",
  "gs.try.cancel.keepSome": "Selepas itu mereka masih boleh membatalkan dalam talian dan pusat menyimpan {percent}% daripada yang dibayar.",
  "gs.try.counter.title": "Terima bayaran di kaunter",
  "gs.try.counter.body":
    "Tandakan tempahan ujian sebagai dibayar, pilih cara ia dibayar dan semak resit. Bayaran yang direkodkan pada tempahan ujian ialah wang sebenar bagi MySenam: kosongkan atau simpan sebagai sebenar sebelum beroperasi.",
  "gs.try.messages.title": "Semak mesej pelanggan",
  "gs.try.messages.email":
    "Sistem ini mempunyai perkhidmatan e-mel yang disediakan. Buat tempahan dengan alamat anda sendiri dan semak pengesahan sampai. MySenam tidak dapat melihat sama ada mesej sampai.",
  "gs.try.messages.noEmail": "Sistem ini tidak mempunyai perkhidmatan e-mel, jadi tiada mesej boleh dihantar. Tanya orang yang menguruskan sistem.",
  "gs.try.online.title": "Pembayaran dalam talian",
  "gs.try.online.taken": "Pembayaran sebenar telah diterima melalui akaun anda, jadi ia terbukti.",
  "gs.try.online.sandbox":
    "Akaun anda dalam mod ujian: tiada wang sebenar bergerak, dan ia tidak terbukti sehingga pembayaran sebenar diterima. Ujian MySenam sendiri menggunakan perkhidmatan pembayaran gantian, bukan penyedia anda.",
  "gs.try.online.connected":
    "Akaun anda disambungkan, tetapi tiada pembayaran sebenar diterima melaluinya. Ujian MySenam sendiri menggunakan perkhidmatan pembayaran gantian, jadi penyedia anda tidak disahkan sehingga pembayaran sebenar diterima.",
  "gs.try.simulated":
    "Ujian pembayaran MySenam sendiri menggunakan perkhidmatan gantian. Hanya pembayaran sebenar melalui akaun anda sendiri membuktikan penyedia; semakan tempahan atau kaunter di sini berjalan terhadap persediaan sebenar anda yang disimpan.",
  // ---------------------------------------------------------------- launch readiness, as the journey shows it
  "gs.ready.help.missing": "Tanpa ini pusat tidak boleh beroperasi.",
  "gs.ready.help.unverified": "Disediakan, tetapi belum ada yang sebenar melaluinya.",
  "gs.ready.help.legal": "Untuk anda dan penasihat anda tentukan: MySenam tidak menentukannya.",
  "gs.ready.help.feature": "Diperlukan kerana sesuatu yang anda gunakan.",
  "gs.ready.help.optional": "Akan membantu; tiada yang diperlukan untuk dibuka.",
  "gs.ready.help.complete": "Selesai, daripada tetapan yang disimpan.",
  "gs.ready.toStep": "Pergi ke langkah",
  "gs.ready.askInstall": "Tanya orang yang menguruskan sistem ini.",
  "gs.ready.noScreen": "Tiada skrin untuk ini.",
  "gs.ready.why.goLive": "Aplikasi tidak membenarkan draf memohon beroperasi sehingga ini selesai.",
  "gs.ready.why.paidTests": "Tempahan ujian dengan wang direkodkan ialah wang sebenar: ia mesti dikosongkan atau disimpan sebagai sebenar.",
  "gs.ready.why.leftoverTests": "Tempahan ujian tidak dimasukkan dalam angka anda tetapi masih menahan gelanggang sehingga dikosongkan atau disimpan.",
  "gs.ready.why.onlineAccount": "Pelanggan diminta membayar dalam talian, tetapi tiada tempat untuk wang itu pergi.",
  "gs.ready.why.onlineUnverified": "Hanya pembayaran sebenar yang diterima melaluinya menunjukkan ia berfungsi.",
  "gs.ready.why.email": "Pengesahan, resit dan peringatan dihantar melalui e-mel.",
  "gs.ready.why.einvoice": "Ia dihidupkan tetapi belum disemak dengan LHDN sendiri.",
  "gs.ready.why.einvoiceNotice": "Ia soalan undang-undang tentang perniagaan anda, bukan tetapan.",
  "gs.ready.why.taxTreatment": "Rawatan yang dicadangkan ialah titik permulaan, bukan nasihat cukai.",
  "gs.ready.why.emergency": "Orang yang masuk sendiri dipaparkan butiran ini.",
  "gs.ready.why.coachHours": "Jurulatih tanpa waktu tidak boleh ditempah.",
  // nbk: entry with no set time (lib/entries.ts)
  "gs.step.entry.title": "Kemasukan tanpa tempahan",
  "gs.step.entry.why":
    "Pemanjat dan ahli gim sering datang bila-bila masa dan bukan menempah waktu. Hidupkan kemasukan untuk dinding atau lantai, nyatakan siapa yang dibenarkan dan harga masuk terus, dan kaunter membenarkan orang masuk selagi ada ruang.",
  "gs.because.fact.entry": "Kerana anda mempunyai panjat dinding, bouldering atau lantai gim yang ada tempat.",
  "gs.more.entry":
    "Dalam peraturan tempahan sumber itu, hidupkan Kemasukan tanpa tempahan, tetapkan harga masuk terus (atau tiada untuk ahli dan pemegang pas sahaja), tempoh tinggal terlama, dan sama ada pelanggan boleh daftar masuk sendiri. Kemudian tandakan pelan keahlian yang membenarkan masuk tanpa tempahan, dan tambah pas harian pada pas anda jika anda menjualnya. Sesi yang ditempah pada sumber itu kekal dengan tempatnya.",
};

export default ms;
