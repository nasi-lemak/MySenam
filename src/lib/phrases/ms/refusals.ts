/**
 * Errors still keyed on their exact English.
 *
 * Everything the store refuses now travels as a code, which `translateError`
 * prefers. What is left here is the handful of refusals written in the route
 * handlers themselves — malformed requests and sign-in failures — which have no
 * code yet. Anything matching neither is shown as it came: an error nobody
 * translated reads oddly, an error nobody shows reads as a blank screen, and
 * the first is much the better failure.
 */
export const CUSTOMER_ERRORS_MS: Record<string, string> = {
  // Applying to list a venue
  "Drop a pin on the map where the venue is.": "Letakkan pin di peta pada lokasi pusat anda.",
  "The pin is outside Malaysia. Move it onto the venue.": "Pin itu di luar Malaysia. Alihkan ke pusat anda.",
  // Booking
  "That time has already passed.": "Waktu itu sudah berlalu.",
  "That time slot has already passed.": "Waktu itu sudah berlalu.",
  "That start time has already passed.": "Waktu mula itu sudah berlalu.",
  "That booking has already finished.": "Tempahan itu sudah tamat.",
  "Date is outside the booking window.":
    "Tarikh itu di luar tempoh tempahan yang dibenarkan.",
  "The first date is outside the booking window.":
    "Tarikh pertama itu di luar tempoh tempahan yang dibenarkan.",
  "Select at least one hour.": "Pilih sekurang-kurangnya satu jam.",
  "Selected hours must be consecutive.": "Jam yang dipilih mesti berturut-turut.",
  "Selected hours are outside operating hours.":
    "Jam yang dipilih di luar waktu operasi.",
  "No valid hours given.": "Tiada jam yang sah diberikan.",
  "The venue is closed that day.": "Pusat itu tutup pada hari tersebut.",
  "No court is free for that whole time. Please pick another time.":
    "Tiada gelanggang kosong untuk sepanjang waktu itu. Sila pilih waktu lain.",
  "Every week in that series is already taken. Please pick another slot.":
    "Setiap minggu dalam siri itu sudah ditempah. Sila pilih waktu lain.",
  "That venue has no courts for that sport.":
    "Pusat itu tiada gelanggang untuk sukan tersebut.",
  "Court not found.": "Gelanggang tidak dijumpai.",
  "Venue not found.": "Pusat tidak dijumpai.",
  "Please provide your name.": "Sila berikan nama anda.",
  "Please provide a valid phone number.": "Sila berikan nombor telefon yang sah.",
  "Please provide a valid email address.": "Sila berikan alamat e-mel yang sah.",

  // Finding and cancelling
  "Booking not found.": "Tempahan tidak dijumpai.",
  "Booking not found. Check the code and phone number.":
    "Tempahan tidak dijumpai. Semak kod dan nombor telefon.",
  "Series not found. Check the series code and phone number.":
    "Siri tidak dijumpai. Semak kod siri dan nombor telefon.",
  "This booking is already cancelled.": "Tempahan ini sudah dibatalkan.",
  "This booking was cancelled.": "Tempahan ini telah dibatalkan.",
  "The kit for this booking is still out. Bring it back to the desk first.":
    "Peralatan bagi tempahan ini masih belum dipulangkan. Pulangkan ke kaunter dahulu.",

  // Classes
  "Class not found.": "Kelas tidak dijumpai.",
  "This class is full.": "Kelas ini penuh.",
  "This class has already started.": "Kelas ini sudah bermula.",
  "This class was cancelled.": "Kelas ini telah dibatalkan.",
  "You are already enrolled in this class.": "Anda sudah berdaftar dalam kelas ini.",

  // Waitlist
  "This offer has expired or was already claimed.":
    "Tawaran ini telah luput atau sudah dituntut.",
  "This offer is no longer valid.": "Tawaran ini tidak lagi sah.",
  "This place was already claimed.": "Tempat ini sudah dituntut.",
  "Waitlist entry not found.": "Penyertaan senarai menunggu tidak dijumpai.",
  "That slot is free — book it instead.":
    "Waktu itu kosong — tempah terus sahaja.",

  // Paying
  "Not enough credit. Top up at the counter or pay there.":
    "Kredit tidak mencukupi. Tambah nilai di kaunter atau bayar di sana.",
  "This booking is already paid.": "Tempahan ini sudah dibayar.",
  "This booking is already paid; a code cannot be added now.":
    "Tempahan ini sudah dibayar; kod tidak boleh ditambah sekarang.",
  "This booking has no account to charge.":
    "Tempahan ini tiada akaun untuk dicaj.",
  "A code has already been used on this booking.":
    "Satu kod sudah digunakan pada tempahan ini.",
  "Pass not found.": "Pas tidak dijumpai.",
  "Code not found.": "Kod tidak dijumpai.",
  "That pass belongs to a different phone number.":
    "Pas itu milik nombor telefon yang lain.",

  // Check-in and the door
  "Already checked in.": "Sudah daftar masuk.",
  "Already checked out.": "Sudah daftar keluar.",

  // Signing in
  "Wrong email or password.": "E-mel atau kata laluan salah.",
  "Password must be at least 8 characters.":
    "Kata laluan mesti sekurang-kurangnya 8 aksara.",
  "email and password are required.": "E-mel dan kata laluan diperlukan.",
  "code and phone are required.": "Kod dan nombor telefon diperlukan.",
  "One of your applications to a venue is being kept under a legal, safety or dispute hold, so the account cannot be closed yet. Ask the venue about it; the account can be closed once the hold ends.": "Salah satu permohonan anda kepada pusat sedang disimpan di bawah tahanan undang-undang, keselamatan atau pertikaian, jadi akaun belum boleh ditutup. Tanya pusat mengenainya; akaun boleh ditutup apabila tahanan tamat.",
  // Round 8 (D8b): closing an account that would get credit back; changing a split while a friend pays
  "Cancelling your upcoming bookings would put credit back into your account, and it would be lost with it. Cancel those bookings yourself first, spend the credit or ask the venue to refund it, and then close the account.":
    "Membatalkan tempahan akan datang anda akan memulangkan kredit ke dalam akaun anda, dan ia akan hilang bersamanya. Batalkan tempahan itu sendiri dahulu, belanjakan kredit itu atau minta pusat membayar baliknya, kemudian tutup akaun.",
  "This event draws its groups by lot: there is no entry mark to give.": "Acara ini mengundi kumpulannya: tiada markah kemasukan untuk diberikan.",
  "A friend is paying their share now, so the split stays as it is until that payment is settled.":
    "Seorang rakan sedang membayar bahagiannya sekarang, jadi pembahagian kekal seperti sedia ada sehingga bayaran itu selesai.",
};
