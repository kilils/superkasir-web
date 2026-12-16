# SuperKasir Web

Versi web SuperKasir: aplikasi kasir (POS) untuk **Ayam Warkop Sofiah**.
Aplikasi ini berdiri sendiri: data **tidak** tersinkron dengan aplikasi Android.

- **Frontend:** Nuxt 4 (Vue 3) + Pinia + Tailwind CSS 4, mode SPA.
- **Backend:** Supabase (PostgreSQL + Row Level Security + RPC + Auth + Realtime) dan server route Nuxt untuk operasi sensitif (setup, pendaftaran perangkat, login PIN).
- **Hosting:** Netlify.

## Status

| Tahap | Isi | Status |
|---|---|---|
| 1 | Skema DB + RLS, Owner & perangkat, login PIN, kasir, pembayaran, shift, struk | ✅ selesai |
| 2 | Layar dapur realtime (tablet & TV), pesanan terbuka (open bill), mode offline kasir | ✅ selesai |
| 3 | Kelola menu, promo/voucher, stok, pengguna & perangkat, pengaturan, riwayat, laporan, dasbor Owner, struk digital | ✅ selesai |
| 4A | Printer thermal langsung (Bluetooth/USB/Serial), tiket dapur cetak, riwayat shift, log aktivitas, panduan Netlify | ✅ selesai |
| 4C | Multi-cabang: menu pusat, harga/stok per cabang, staf & perangkat per cabang | ✅ selesai |
| 4B | Bahan baku & resep, pembelian, HPP rata-rata tertimbang, laba kotor, stock opname | ✅ selesai |

## Cara kerja login

1. **Owner** membuat toko di halaman *Buat akun Owner* (hanya muncul sekali, saat database masih kosong).
2. Setiap perangkat (HP, PC kasir, TV dapur) **didaftarkan oleh Owner** dengan email + kata sandi Owner. Perangkat mendapat kode: `K1, K2…` (kasir), `D1…` (dapur), `T1…` (TV).
3. Staf memilih nama lalu memasukkan **PIN**. PIN diperiksa di server (hash scrypt). Setelah 5 kali salah, login staf itu dikunci 30 detik, lalu terus berlipat sampai maks. 15 menit.

PIN bawaan staf awal (**segera ganti**):

| Staf | Peran | PIN |
|---|---|---|
| Kasir | Kasir | `1111` |
| Dapur | Dapur | `3333` |

Nomor nota per perangkat: `INV{yyMMdd}-{kode perangkat}-{urut}`, contoh `INV261215-K1-0001`.

### Perangkat tamu (untuk demo)

Owner bisa menyalakan **Kelola › Perangkat › "Perangkat baru langsung bisa login"**. Selama aktif, browser
mana pun yang membuka alamat aplikasi otomatis terdaftar sebagai perangkat **Kasir** di cabang utama
(nama `Tamu K…`, bertanda *Tamu*) dan langsung ke layar PIN — tanpa login email Owner.

Karena siapa pun bisa membuat perangkat, ada batas tambahan per jaringan (alamat IP, disimpan sebagai hash):
maks. 3 perangkat tamu baru per jaringan per jam (30 per jam untuk seluruh toko) dan maks. 10 PIN salah
per 15 menit dari perangkat tamu. Tablet dapur & TV tetap didaftarkan Owner. **Matikan setelah demo**:
semua perangkat tamu langsung dicabut (kecuali perangkat yang sedang dipakai Owner).

## Layar dapur

- **Tablet Dapur** (perangkat jenis *Tablet Dapur* atau peran Dapur): kolom *Baru → Dimasak → Siap Diantar*, centang per item, tab **Menu Habis** (langsung terkunci di kasir). Bunyi notifikasi untuk pesanan baru/dibatalkan.
- **TV Dapur** (perangkat jenis *TV Dapur*): tampilan saja, teks besar, jam, layar tetap menyala. Ketuk sekali agar suara aktif; tombol ⛶ untuk layar penuh.
- **Kasir**: banner hijau *Siap diantar* + bunyi saat dapur selesai, tombol *Sudah Diantar*. Menu **Dapur** di kasir menampilkan status semua pesanan.
- Semua lewat Supabase Realtime; bila sambungan putus, layar memuat ulang otomatis.

## Pesanan terbuka (open bill)

Menu **Pesanan** menampilkan semua pesanan yang disimpan dari semua kasir, lengkap dengan status dapur. Ketuk untuk melanjutkan (tambah item → *Kirim ke dapur* mengirim tiket **TAMBAHAN**), bayar, cetak tagihan, atau batalkan (dapur diberi tahu). Kasir boleh membatalkan pesanan yang belum dibayar; pesanan lunas hanya oleh Admin (dari **Riwayat › struk › Batalkan Transaksi**, wajib isi alasan; stok dikembalikan).

## Kelola toko (Admin & Owner)

Semua ada di **Lainnya**. Ubin yang tampil mengikuti peran.

| Menu | Siapa | Isi |
|---|---|---|
| Dasbor | Admin | Penjualan hari ini vs kemarin di jam yang sama, pesanan terbuka, antrean dapur, **Perlu ditinjau**, shift aktif, stok menipis. Diperbarui otomatis saat ada transaksi. |
| Laporan | Admin | Rentang tanggal (hari ini, kemarin, 7 hari, bulan ini, bulan lalu, atau pilih tanggal maks. 370 hari): per hari/jam, metode bayar, channel, kategori, kasir, menu terlaris. Unduh **CSV** (Excel). |
| Riwayat Transaksi | Kasir | Transaksi per tanggal, cari nota/nama, cetak ulang, bagikan struk digital. |
| Menu, Kategori, Channel, Add-on | Admin | Tambah/ubah/urutkan; foto menu; harga per channel; grup add-on & Level (jumlah level bisa diatur, grup bisa dimatikan). |
| Stok | Admin | Restock, catat terbuang, koreksi; riwayat pergerakan stok. Stok hanya bisa diubah lewat fungsi ini (dicatat). |
| Promo, Voucher | Admin | Jadwal hari/jam, channel, kuota, status *Berjalan / Di luar jadwal / Akan datang / Berakhir*. |
| Pengguna | Owner | Tambah staf, ubah peran, reset PIN, nonaktifkan. Sesi staf langsung dicabut saat peran/PIN berubah atau dinonaktifkan. |
| Perangkat | Owner | Ganti nama, cabut akses perangkat. |
| Pengaturan | Admin | Info toko & logo struk, teks struk, lebar kertas, cetak otomatis, service & pajak, gambar QRIS, channel utama, wajib shift, wajib nama/no. meja, layar dapur. |

**Struk digital:** setelah bayar, struk menampilkan **QR** dan tombol *Bagikan / WhatsApp / Salin link*. Link `/r/<token>` bisa dibuka pelanggan tanpa login selama **7 hari**, lalu kedaluwarsa. Tautan tidak memuat data pribadi selain isi struk.

**Foto menu** disimpan di Supabase Storage (bucket publik `media`, dibuat oleh migrasi), diperkecil otomatis ke 640 px WebP. Logo & QRIS disimpan di pengaturan toko.

## Printer thermal (cetak langsung)

Buka **Lainnya › Printer**. Pengaturan printer disimpan **per perangkat**.

| Sambungan | Untuk | Browser |
|---|---|---|
| Lewat browser | Printer apa saja yang terpasang di sistem (dialog cetak) | semua |
| Bluetooth (BLE) | Printer thermal Bluetooth Low Energy | Chrome/Edge di Android, Windows, macOS, ChromeOS |
| USB | Printer thermal USB (ESC/POS) | Chrome/Edge di PC dan Android (USB OTG) |
| Serial / Bluetooth klasik | Printer USB-serial atau Bluetooth klasik yang sudah di-pair di Windows (port COM) | Chrome/Edge di PC |

- Cetak langsung butuh **HTTPS** (Netlify sudah HTTPS) atau `localhost`.
- **iPhone/iPad tidak didukung** untuk cetak langsung (Safari tidak punya Web Bluetooth/USB). Pakai *Lewat browser*.
- **Windows + USB:** bila printer tidak muncul atau gagal dibuka, driver printer menguasai port. Pakai *Serial* bila printer muncul sebagai port COM, atau ganti driver ke WinUSB dengan [Zadig](https://zadig.akeo.ie/).
- USB dan Serial tersambung ulang otomatis saat aplikasi dibuka. Bluetooth kadang perlu ketuk **Sambungkan** lagi setelah browser ditutup (chip printer di struk menunjukkannya).
- Opsi: potong kertas otomatis, buka laci uang (hanya untuk transaksi tunai), logo di struk, QR struk digital, **jumlah salinan struk** (1–3, di Pengaturan).
- **Cetak tiket dapur** (Pengaturan): saat *Simpan / Kirim ke dapur*, tiket dapur dicetak di printer kasir. Bisa dipakai tanpa layar dapur.
- Lebar kertas 58 mm (384 titik) atau 80 mm (576 titik) mengikuti Pengaturan › Lebar kertas.

## Riwayat shift (Admin)

**Lainnya › Riwayat Shift**: semua shift per rentang tanggal — perangkat, kasir, jumlah transaksi, penjualan, kas seharusnya, kas dihitung, **selisih** (merah bila kurang). Ketuk baris untuk detail dan **cetak ulang laporan tutup shift**.

## Log aktivitas (Owner)

**Lainnya › Log Aktivitas** mencatat aksi penting otomatis, lengkap dengan staf, perangkat, dan waktu:
pembatalan transaksi, buka/tutup shift (dengan selisih kas), restock/koreksi/terbuang, perubahan harga & menu, promo/voucher, katalog,
pengguna (tambah, ubah peran, reset/ganti PIN, nonaktif), perangkat (daftar, cabut), pengaturan toko, login terkunci, dan tinjauan.
Perubahan menampilkan nilai *lama → baru*. Log **tidak bisa diubah atau dihapus** siapa pun (dijaga database), dan hanya Owner yang bisa membacanya.

## Multi-cabang

Toko lama otomatis punya satu cabang **Utama**. Selama hanya ada satu cabang, tampilan sama seperti sebelumnya.

- **Owner › Lainnya › Cabang**: tambah cabang (nama, alamat & telepon untuk struk), nonaktifkan cabang.
- **Perangkat milik satu cabang.** Saat mendaftarkan perangkat baru, Owner memilih cabangnya. Pindah cabang di
  **Pengguna › Perangkat › Cabang** (tutup shift terbuka dulu).
- **Staf ditugaskan ke cabang** di **Pengguna** (pilih cabang, atau *Semua cabang*). Layar masuk perangkat hanya
  menampilkan staf cabang itu (Owner selalu tampil). Cabang kerja = cabang perangkat tempat staf masuk.
- **Satu menu pusat.** Menu, kategori, add-on, channel, promo, voucher & pengaturan toko hanya bisa diubah
  **kantor pusat** (Owner atau Admin *Semua cabang*). Admin cabang tidak melihat menu tersebut.
- **Lainnya › Menu Cabang** (Admin): per cabang atur **harga khusus** (kosong = ikut harga pusat), **tampil/sembunyikan**,
  dan **habis**. Harga channel (markup ojol) dihitung dari harga cabang; harga khusus channel tetap dari pusat.
- **Stok per cabang**: Lainnya › Stok, pilih cabang. Penjualan mengurangi stok cabang tempat transaksi.
- **Promo & voucher** bisa dibatasi ke cabang tertentu (kosong = semua cabang).
- **Kasir, pesanan terbuka, dapur, shift** hanya menampilkan data cabang kerja. Kasir & Dapur hanya bisa membaca
  data cabangnya (dijaga RLS database).
- **Laporan, Dasbor, Riwayat, Riwayat Shift**: pilih *Semua cabang* atau satu cabang; laporan menampilkan
  rincian **Per cabang**. Admin cabang hanya melihat cabangnya.
- Struk mencetak **Cabang X** dan alamat/telepon cabang (bila diisi). Log aktivitas mencatat cabangnya.

## Bahan baku & HPP (Admin)

Menu **Lainnya › Bahan & HPP**. Daftar bahan dan resep diatur **kantor pusat**; stok dan harga rata-rata **per cabang**.

- **Bahan Baku**: nama, **satuan dasar** (gram, ml, pcs) dan kemasan beli opsional (mis. 1 karung = 25.000 g).
  Satuan tidak bisa diganti setelah bahan dipakai. Tab Riwayat mencatat semua mutasi (beli, terjual, terbuang, opname).
  Tombol **Ubah**: catat bahan terbuang atau hitung ulang satu bahan.
- **Pembelian**: catat belanja bahan per cabang, isi dalam kemasan atau satuan dasar. Harga rata-rata dihitung
  **rata-rata tertimbang** (stok minus dihitung 0). Stok awal juga dicatat sebagai pembelian. Pembelian salah
  input bisa **dibatalkan** (stok dikurangi, harga rata-rata dihitung balik).
- **Resep & HPP**: takaran bahan untuk 1 porsi menu dan untuk tiap add-on. Menu tanpa resep (mis. minuman botol)
  bisa diberi **harga modal manual**. Tabel menampilkan harga, HPP, margin, dan sisa porsi per cabang.
- **Saat menu terjual** bahan resep (menu + add-on yang dipilih) otomatis dipotong dari stok cabang dan HPP-nya
  dicatat per baris transaksi. Transaksi dibatalkan = bahan dikembalikan.
- **Kasir**: menu dengan resep menampilkan *Sisa N porsi* (≤ 10) atau **Bahan habis**, tetapi **tetap bisa dijual**.
  Bila stok bahan jadi minus, muncul di **Perlu ditinjau**. Kasir tidak bisa melihat harga modal.
- **Stock Opname**: isi hasil hitung fisik; selisih dan nilainya (harga rata-rata) dicatat ke riwayat.
- **Laporan**: kartu **HPP** dan **Laba kotor** (penjualan setelah diskon, sebelum pajak & service, dikurangi HPP),
  margin, laba per menu dan per cabang, serta peringatan menu yang belum punya HPP. Ikut diekspor ke CSV.

## Lupa PIN (kode pemulihan)

Untuk keadaan darurat, mis. situs demo dipakai orang lain lalu PIN Owner diganti. Di layar masuk ada **Lupa PIN?**:
masukkan **kode pemulihan**, lalu PIN **semua pengguna** toko kembali ke PIN bawaan dan semua yang sedang masuk dikeluarkan.

| Peran | PIN bawaan |
|---|---|
| Owner | `1234` |
| Admin | `2222` |
| Kasir | `1111` |
| Dapur | `3333` |

Cara memasang (sekali saja):

```bash
npm run recovery:hash -- --generate
```

Perintah ini menampilkan **kode pemulihan** acak dan baris `NUXT_RECOVERY_CODE_HASH=scrypt$…`.
Simpan **kodenya** di tempat aman (pengelola kata sandi atau catatan pribadi). Pasang **hash-nya** di Netlify
(*Site configuration › Environment variables*), lalu **Trigger deploy**. Mau pakai kode sendiri (min. 16 karakter)?
Jalankan `npm run recovery:hash` tanpa `--generate`.

Pengamanan:
- Kode tidak ada di repo atau database. Server hanya menyimpan hash scrypt-nya. Tanpa env ini, fitur nonaktif.
- Hanya bisa dipakai dari **perangkat terdaftar**; maksimal **5 percobaan salah per 15 menit**.
- Setiap percobaan (gagal maupun berhasil) tercatat merah di **Log Aktivitas**.
- Untuk mengganti kode: buat hash baru dan ganti env-nya. Kode lama langsung tidak berlaku.
- Setelah reset, segera ganti PIN Owner (**Lainnya › Ganti PIN**) dan PIN staf (**Pengguna**).
- Untuk demo: berikan PIN Kasir/Admin saja, jangan email & kata sandi Owner.

### Alternatif: skrip database (Docker)

Bila tidak bisa membuka aplikasi atau kode pemulihan belum dipasang, PIN bisa dikembalikan langsung di database
dengan `scripts/reset-pin/`. Hanya butuh **Docker** (tidak perlu psql atau Node).

1. Ambil alamat database: dasbor Supabase › tombol **Connect** › **Session pooler** (port `5432`),
   ganti `[YOUR-PASSWORD]` dengan kata sandi database (lupa? *Project Settings › Database › Reset database password*).
2. Jalankan dari folder proyek, lalu tempel alamat database saat ditanya dan ketik `RESET`:

   ```bash
   ./scripts/reset-pin/reset-pin.sh
   ```

   Windows (PowerShell, Docker Desktop menyala):

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\reset-pin\reset-pin.ps1
   ```

Hasilnya sama dengan tombol **Lupa PIN?**: semua PIN kembali ke bawaan (tabel di atas), kuncian salah PIN dihapus,
semua yang sedang masuk dikeluarkan, dan tercatat di Log Aktivitas. Semua dijalankan dalam satu transaksi;
bila ada yang gagal, tidak ada yang berubah. Opsi: `--store <uuid>` (satu toko saja), `--yes` (tanpa konfirmasi),
`DATABASE_URL=...` (tanpa ditanya), `PG_IMAGE=...` (image Postgres lain bila Docker Hub dibatasi, mis.
`public.ecr.aws/docker/library/postgres:17-alpine`).

## Mode offline (kasir)

- Aplikasi disimpan di perangkat (service worker), jadi tetap terbuka walau internet putus — juga setelah dimuat ulang.
- Menu, pesanan terbuka, profil & shift disimpan di perangkat (IndexedDB).
- Buka shift, simpan, kirim ke dapur, bayar, dan batal tetap bisa saat offline. Struk dicetak dari salinan di perangkat. Nomor nota per perangkat sehingga tidak bentrok.
- Transaksi masuk **antrean** dan terkirim berurutan otomatis saat tersambung. Status di navigasi: *Offline · n menunggu*; ketuk untuk melihat/menyinkronkan.
- Transaksi offline **selalu diterima** server. Konflik (stok minus, kuota voucher, pesanan dibayar dua kali, perubahan pada pesanan yang sudah lunas) dicatat di daftar *Perlu ditinjau* untuk Owner.
- Yang butuh internet: masuk (PIN), keluar, ringkasan & tutup shift, layar dapur. Keluar ditahan selama masih ada transaksi yang belum terkirim.

## Pengembangan lokal

Butuh Node 22 dan Docker.

```bash
npm install
npm run db:start          # Supabase lokal (Postgres di :54322, API & Storage di :54321)
npx supabase status -o env
```

Salin `.env.example` ke `.env`, isi dengan `API_URL`, `PUBLISHABLE_KEY`, `SECRET_KEY` dari perintah di atas, lalu:

```bash
npm run dev               # http://localhost:3000
```

## Tes

```bash
npm test                  # unit test (pricing, keranjang, struk)
npm run test:db           # tes database: RLS, RPC, transaksi (butuh Supabase lokal)
npm run typecheck
npm run test:e2e          # Playwright; MENGOSONGKAN database lokal sebelum jalan
# Tes offline butuh build produksi (service worker):
npm run build && E2E_PROD=1 npx playwright test   # CI menjalankan ini otomatis
```

GitHub Actions (`.github/workflows/ci.yml`) menjalankan semua tes di atas pada setiap push dan pull request.

## Deploy

### 1. Database Supabase

Terapkan migrasi ke project Supabase (pilih salah satu):

```bash
npx supabase link --project-ref <REF>
npx supabase db push
```

atau dengan Personal Access Token:

```bash
SUPABASE_PROJECT_REF=<REF> SUPABASE_ACCESS_TOKEN=<TOKEN> npm run db:migrate:remote
```

Di dasbor Supabase › **Authentication › Sign In / Providers**, matikan **Allow new users to sign up**. Akun dibuat hanya oleh server aplikasi.

### 2. Netlify (langkah demi langkah)

Siapkan dulu dari dasbor Supabase › **Project Settings › API Keys**: *Publishable key* dan *Secret key*.

1. Masuk ke [app.netlify.com](https://app.netlify.com) › **Add new project** (atau *Add new site*) › **Import an existing project**.
2. Pilih **GitHub**, izinkan Netlify membaca akun GitHub Anda, lalu pilih repo **kilils/superkasir-web**.
   Bila repo tidak muncul: klik *Configure the Netlify app on GitHub* dan beri akses ke repo ini.
3. Halaman build: **jangan ubah apa-apa**. Branch `main`; *Build command* `npm run build` dan *Publish directory* `dist` dibaca otomatis dari `netlify.toml`.
4. Di bagian **Environment variables** (*Add environment variables*), isi:

   | Variabel | Isi | Rahasia? |
   |---|---|---|
   | `NUXT_PUBLIC_SUPABASE_URL` | `https://<REF>.supabase.co` | tidak |
   | `NUXT_PUBLIC_SUPABASE_KEY` | Publishable key (`sb_publishable_…`) | tidak |
   | `NUXT_SUPABASE_SECRET_KEY` | Secret key (`sb_secret_…`) — centang **Contains secret values** | **ya**, jangan pernah di-commit |
   | `NUXT_SETUP_CODE` | Kode bebas, mis. 8+ huruf/angka acak. Diminta saat membuat akun Owner | disarankan |

   | `NUXT_RECOVERY_CODE_HASH` | **Hash** kode pemulihan PIN (lihat *Lupa PIN* di bawah) — centang **Contains secret values** | disarankan |

   `NUXT_SETUP_CODE` mencegah orang lain membuat akun Owner lebih dulu. Setelah akun Owner dibuat, halaman setup tertutup dengan sendirinya.
5. Klik **Deploy**. Tunggu ±2–3 menit sampai status *Published*. Alamatnya seperti `https://<nama-acak>.netlify.app`.
6. (Opsional) **Site configuration › Change site name** untuk alamat yang lebih mudah, mis. `superkasir-sofiah.netlify.app`. Domain sendiri: **Domain management › Add a domain**.
7. Setiap push ke `main` otomatis membuat deploy baru. Bila mengubah env var, jalankan **Deploys › Trigger deploy › Deploy site**.

### 3. Pertama kali dipakai

1. Buka situs → **Mulai setup** → isi data toko, email & kata sandi Owner, PIN Owner.
2. Perangkat ini otomatis terdaftar sebagai `K1`.
3. Masuk sebagai Kasir (PIN `1111`) dan Dapur (PIN `3333`), lalu ganti PIN masing-masing di **Lainnya › Ganti PIN**.
4. Di PC/HP kasir: **Lainnya › Printer** › pilih sambungan › **Sambungkan printer** › **Tes cetak**.

## Struktur

```
app/          halaman, komponen, store Pinia (frontend)
server/api/   setup, perangkat, login PIN, staf, struk publik (pakai secret key, hanya di server)
shared/       logika bersama: harga/promo/voucher, keranjang, struk
supabase/     migrasi SQL: skema, keamanan (RLS), RPC, data awal menu
tests/        unit, db, e2e
```
