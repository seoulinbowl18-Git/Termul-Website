# Termul — kumpul pendukung Jokowi

Situs komunitas Termul. Anggota bisa posting teks, foto, dan video, memberi **Dukung** (like), **berkomentar**, **melaporkan** kiriman atau komentar yang melanggar, dan **Bagikan** ke WhatsApp, X, Facebook, atau menyalin tautan. Login memakai **Google** atau **OTP WhatsApp**.

Backend-nya server **Node.js + MongoDB** (misalnya MongoDB Atlas). Browser tidak pernah terhubung langsung ke database. Semua aturan (siapa boleh apa) dijalankan di server.

## Isi folder
| Lokasi | Fungsi |
|---|---|
| `public/` | Tampilan situs (HTML/CSS/JS tanpa build), disajikan oleh server |
| `public/core.js` | Util bersama + lapisan data (API server, atau demo di browser) |
| `public/app.js` | Feed, composer, login, dukung, komentar, laporkan, bagikan, profil anggota |
| `public/moderasi.*` | Panel moderator |
| `public/push.js`, `public/sw.js` | Notifikasi push browser (halaman dan service worker) |
| `public/config.js` | Hanya dipakai di mode demo. Saat dijalankan lewat server, file ini dibuat otomatis dari `.env` |
| `server/src/` | API: login, kiriman, media, komentar, laporan, moderasi, notifikasi, push |
| `server/.env.example` | Contoh pengaturan. Salin ke `server/.env` |
| `server/test/` | Tes API otomatis terhadap MongoDB sungguhan |

## Coba cepat (mode demo, tanpa server)
```bash
cd termul/public && python3 -m http.server 8080
# buka http://localhost:8080
```
Data disimpan di browser. Login Google disimulasikan dan kode OTP ditampilkan di layar.

## Jalankan sungguhan dengan MongoDB
Butuh **Node.js 20.12 atau lebih baru**.

**1. Database.** Buat cluster gratis di [MongoDB Atlas](https://www.mongodb.com/atlas) (pilih region Singapore/Jakarta). Lalu:
- **Database Access:** buat user database dan password.
- **Network Access:** izinkan IP server hosting-mu (atau `0.0.0.0/0` kalau hosting-mu tidak punya IP tetap).
- **Connect → Drivers:** salin connection string `mongodb+srv://...`.

Koleksi dan index dibuat otomatis saat server pertama kali jalan. Foto dan video disimpan di MongoDB juga (GridFS), jadi tidak perlu layanan penyimpanan terpisah.

**2. Pengaturan.**
```bash
cd termul
npm install            # memasang dependensi server/ juga
cp server/.env.example server/.env
```
Isi `server/.env`:
| Variabel | Isi |
|---|---|
| `PUBLIC_URL` | Alamat situs, misalnya `https://termul.id` (tanpa `/` di akhir) |
| `MONGODB_URI` | Connection string dari Atlas |
| `FIREBASE_API_KEY`, `FIREBASE_PROJECT_ID`, `FIREBASE_APP_ID`, `FIREBASE_AUTH_DOMAIN` | Login Google lewat Firebase Authentication (cara yang dipakai sekarang). Diambil dari konfigurasi web app Firebase; nilainya bukan rahasia. Di Firebase Console: nyalakan **Authentication → Sign-in method → Google**, lalu tambahkan domain situs di **Authentication → Settings → Authorized domains**. Server memverifikasi ID token Firebase sendiri, tanpa kunci service account |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Cara lama (OAuth langsung), dipakai bila Firebase kosong. Kosong = tombol Google disembunyikan |
| `OTP_PROVIDER` | `fonnte` atau `twilio` (lihat langkah 4). `console` hanya untuk percobaan lokal |
| `VAPID_*` | Lihat langkah 5. Kosong = push dimatikan |
| `TRUST_PROXY` | `1` kalau di belakang Railway/Render/Nginx/Cloudflare |

**3. Login Google.** Di Google Cloud Console, buka **APIs & Services → Credentials → Create credentials → OAuth client ID**, tipe **Web application**.
- Authorized redirect URI: `<PUBLIC_URL>/api/auth/google/callback`, misalnya `https://termul.id/api/auth/google/callback`.
- Isi OAuth consent screen (nama aplikasi, logo, email kontak), lalu **Publish app**.

**4. OTP WhatsApp.** Pilih salah satu:
- **Fonnte** (`OTP_PROVIDER=fonnte`): paling mudah dan murah. Daftar di fonnte.com, sambungkan nomor WhatsApp milikmu dengan scan QR, lalu isi `FONNTE_TOKEN`. Kode dikirim dari nomor itu. Pakai nomor khusus, bukan nomor pribadi.
- **Twilio Verify** (`OTP_PROVIDER=twilio`): resmi lewat WhatsApp Business API. Buat Verify Service, aktifkan channel WhatsApp, lalu isi `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, dan `TWILIO_VERIFY_SID`. Perlu pengirim WhatsApp yang disetujui Meta.

Batasnya: kode berlaku 5 menit, kirim ulang paling cepat 60 detik, maksimal 5 kode per jam per nomor, dan 5 kali salah memasukkan kode.

**5. Push browser** (opsional): jalankan `npm run vapid`, lalu salin dua baris hasilnya ke `.env`. Push hanya jalan lewat **https**.

**6. Jalankan** (dari akar repo).
```bash
npm start          # buka http://localhost:3000
```
Server menyajikan situs (`public/`) dan API (`/api`) sekaligus dari satu alamat. Peringatan pengaturan yang kurang dicetak saat server dinyalakan.

**7. Hosting.** Pilih yang menjalankan Node.js:
- **Railway:** buat project dari repo GitHub ini. Railway membaca `package.json` di akar repo: `npm install` sekaligus memasang dependensi `server/`, lalu `npm start`. Jangan isi *Root Directory* (folder `public/` dan `server/` harus ikut dua-duanya). Isi variabel dari `.env` di tab **Variables**, set healthcheck ke `/healthz`, lalu **Generate Domain**.
- **Vercel (opsional, sebagai pintu depan):** Vercel tidak bisa menjalankan server yang terus menyala, jadi Vercel hanya menyajikan `public/` dan meneruskan `/api`, `/config.js`, dan `/healthz` ke server Railway (lihat `vercel.json`). Data dan login tetap satu dengan Railway. Pengaturannya:
  - Di Vercel: env `ORIGIN_SECRET` (acak, panjang) dan `TERMUL_ORIGIN` (alamat situs Vercel, misalnya `https://termul.vercel.app`).
  - Di Railway: `ORIGIN_SECRET` dengan nilai yang sama, dan `EXTRA_PUBLIC_URLS` berisi alamat Vercel tadi. Tanpa ini, batas kode OTP per jaringan akan menghitung semua pengunjung Vercel sebagai satu orang.
  - Login Google lewat Vercel: tambahkan juga `<alamat Vercel>/api/auth/google/callback` di Authorized redirect URI.
- **Render:** sama, build `npm install`, start `npm start`.
- **VPS** (misalnya di Indonesia): jalankan dengan `pm2 start server/src/server.js --name termul`, lalu pasang Nginx + Let's Encrypt di depannya.

Folder `public/` harus tetap bersebelahan dengan `server/`.

**Jangan** hosting `public/` saja di Vercel/Netlify untuk versi sungguhan: tanpa server, situs berjalan dalam mode demo.

### Tes otomatis
```bash
cd server
MONGODB_URI=mongodb://127.0.0.1:27017 npm test
```
Tes memakai database sementara `termul_test_<acak>` yang dihapus setelah selesai. Bisa memakai MongoDB lokal, Docker (`docker run -p 27017:27017 mongo:7`), atau cluster Atlas khusus tes.

## Komentar & laporan
- Tombol **Komentar** membuka utas di bawah kiriman. Enter mengirim, Shift+Enter membuat baris baru, maksimal 300 karakter.
- **Laporkan** tersedia di kiriman dan komentar milik orang lain. Ada 6 alasan: hoaks, SARA/ujaran kebencian, serangan pribadi, data pribadi, spam/penipuan, dan konten tidak pantas. Keterangan tambahan boleh dikosongkan.
- Konten yang dilaporkan langsung disembunyikan untuk si pelapor. Satu orang hanya bisa melapor sekali per konten.
- Jika **5 orang berbeda** melaporkan konten yang sama, konten itu otomatis disembunyikan untuk semua (pemiliknya tetap bisa melihat). Batas ini bisa diubah di `server/src/routes-content.js` (`AUTO_HIDE_AT`).

## Panel moderator (`/moderasi.html`)
- Hanya bisa dibuka akun dengan peran **moderator**. Anggota biasa melihat pesan "Khusus moderator". API `/api/mod/*` juga menolak non-moderator, jadi aksesnya tidak hanya disembunyikan di tampilan.
- Moderator melihat tombol **Moderasi** di header feed, lengkap dengan jumlah laporan yang menunggu.
- **Antrean:** satu berkas per konten yang dilaporkan, berisi isi konten, penulis (plus peringatan jika kontennya pernah dihapus), jumlah laporan per alasan, dan catatan pelapor. Yang sudah tersembunyi otomatis tampil paling atas.
- **Keputusan:** *Hapus dari feed* (konten disembunyikan, laporan ditandai `dihapus`) atau *Tolak laporan* (konten tetap/kembali tampil, laporan ditandai `ditolak`). Catatan keputusan bersifat opsional.
- **Riwayat:** 100 keputusan terakhir, berisi siapa yang memutuskan, kapan, dan salinan isi konten saat itu.
- Konten yang dihapus tidak benar-benar dihilangkan. Untuk memulihkannya, ubah `hidden` menjadi `false` di koleksi `posts`/`comments` (misalnya lewat Atlas → Browse Collections).

## Panel admin (`/admin.html`)

Khusus peran **admin**. Isinya angka keadaan Termul (anggota, kiriman, laporan menunggu, akun dibatasi, keputusan moderator) dan daftar anggota yang bisa dicari lewat nama, nomor WA, atau email. Admin bisa mengubah peran siapa pun menjadi anggota, moderator, atau admin, kecuali dirinya sendiri. Setiap perubahan peran tercatat di riwayat panel moderator. Admin otomatis juga moderator.

Admin pertama dipasang dari server:

```bash
cd server
npm run admin -- 081234567890      # atau email Google
npm run admin -- 081234567890 --cabut
```

**Foto profil.** Setiap anggota bisa memasang, mengganti, atau menghapus foto profil lewat **Ubah profil** (atau klik fotonya di kartu anggota). Foto dipotong persegi dan dikecilkan ke 320 px di browser, lalu disimpan di MongoDB. Format JPG, PNG, atau WEBP, maksimal 2 MB. Akun yang dibisukan atau diblokir tidak bisa mengganti foto, dan foto akun yang diblokir tidak ditampilkan ke orang lain. Moderator bisa menghapus foto yang tidak pantas dari halaman profil anggota (tercatat di riwayat).

**Pemilik Termul.** Isi `OWNER_PHONES` (nomor WA, pisahkan dengan koma) di variabel server. Nomor itu otomatis jadi admin setiap server menyala dan setiap login, ditandai "Pemilik" di panel admin, dan perannya tidak bisa diubah atau dibatasi oleh admin lain.

## Domain dan subdomain

| Alamat | Isi | Dilayani oleh |
| --- | --- | --- |
| `member.ternakmulyono.my.id` | Situs utama (feed, login, profil) | Railway, CNAME |
| `api.ternakmulyono.my.id` | API publik untuk dibaca (`/v1/...`) + dokumentasi di `/` | Railway, CNAME |
| `moderator.ternakmulyono.my.id` | Diteruskan ke `member…/moderasi` | Pengalihan domain DNSCloud |
| `admin.ternakmulyono.my.id` | Diteruskan ke `member…/admin` | Pengalihan domain DNSCloud |
| `ternakmulyono.my.id`, `www` | Diteruskan ke `member…` | Pengalihan domain DNSCloud |

Paket Railway saat ini membatasi 2 domain kustom per service. Kalau nanti paketnya dinaikkan, `moderator.` dan `admin.` bisa diarahkan langsung ke Railway (CNAME). Server sudah membuka panelnya di `/` untuk subdomain itu.

Setiap subdomain yang dipakai untuk login harus terdaftar di `PUBLIC_URL` atau `EXTRA_PUBLIC_URLS`, dan alamat `https://<subdomain>/api/auth/google/callback` harus didaftarkan di Google Cloud Console.

### API publik

`GET /v1/posts`, `/v1/posts/{id}/comments`, `/v1/members/{id}`, `/v1/media/{id}` di `api.ternakmulyono.my.id`. Hanya untuk membaca, boleh dipanggil dari situs lain (CORS `*`, tanpa cookie). Menulis tetap lewat situs supaya aturan dan moderasi berlaku. Dokumentasi lengkap ada di `public/api.html`.

## Notifikasi
Ikon lonceng di header menampilkan jumlah notifikasi yang belum dibaca. Panel notifikasi memuat:
- **Komentar baru** di kirimanmu. Klik untuk langsung membuka utasnya.
- **Konten dihapus** oleh moderator, beserta alasan terbanyak dari pelapor dan catatan moderator.
- **Akun dibisukan atau diblokir**, beserta alasan dan batas waktunya.
- **Pembatasan dicabut.**

Notifikasi hanya dibuat oleh server. User tidak bisa membuat atau mengubah isinya, hanya menandainya sudah dibaca. Feed mengecek notifikasi baru setiap 45 detik dan setiap kali tab dibuka lagi. Di mode demo, setiap kali kamu posting, seorang anggota fiktif akan membalas dalam 4 detik supaya notifikasinya bisa dicoba.

## Profil anggota
Setiap anggota punya halaman profil berbentuk **kartu anggota Termul**. Isinya:
- nama dan posko (kota);
- perkenalan singkat, maksimal 160 huruf;
- jumlah kiriman, dukungan diterima, dan komentar;
- stempel tahun bergabung;
- semua kirimannya.

**Membuka profil**
- Klik nama atau foto penulis di kiriman, atau nama di komentar.
- Profil sendiri ada di **Profilku** (di HP: tab **Akun**).
- Tautannya bisa dibagikan, misalnya `https://situsmu/?u=<id>`. Tamu yang belum login juga bisa membukanya.
- Tombol back browser kembali ke halaman sebelumnya.

**Profil sendiri**
- Tombol: **Ubah profil** (nama, kota, perkenalan), **Bagikan profil**, **Akun disembunyikan**, **Panel moderator** (khusus moderator), dan **Keluar**.
- Form posting tetap ada.

**Profil anggota lain**
- Tombol: **Bagikan profil** dan **Sembunyikan {nama}**.
- Jika akun itu sudah kamu sembunyikan, kirimannya tidak ditampilkan. Yang muncul hanya keterangan dan tombol **Tampilkan lagi**.

**Akun yang diblokir** tampil sebagai "Akun ini sedang tidak tersedia", tanpa angka dan tanpa kiriman. Alasan pemblokiran tetap privat. Pemilik akun dan moderator tetap melihat profil lengkapnya.

Angka di profil hanya menghitung konten yang tampil di feed, jadi kiriman yang dihapus moderator tidak ikut terhitung.

## Kartu anggota Ternak Mulyono

- Setiap akun yang masuk lewat **WhatsApp** otomatis mendapat nomor anggota berurutan (`TM-000001`, `TM-000002`, ...) dan kartu ber-QR di **Profilku**. Akun WhatsApp lama diberi nomor saat server menyala, urut sesuai tanggal daftar.
- Akun yang masuk lewat Google mendapat kartu setelah **menghubungkan nomor WhatsApp** di Profilku (atau tombol "Dapatkan kartu anggota" di panel kiri): isi nomor, masukkan 6 digit kode dari WhatsApp, kartu langsung jadi. Setelah itu akun yang sama bisa masuk lewat Google maupun WhatsApp. Nomor yang sudah dipakai akun lain ditolak. API: `POST /api/me/phone/send {phone}`, `POST /api/me/phone/verify {phone, code}`.
- QR berisi `https://ternakmulyono.my.id/?kartu=KODE`. KODE adalah 12 huruf acak, bukan nomor anggota, jadi kartu tidak bisa dipalsukan dengan menebak nomor urut. Siapa pun yang memindai bisa melihat nama, foto, posko, nomor, dan tanggal bergabung. Nomor WA tidak pernah ditampilkan.
- Akun yang diblokir: kartunya tampil "Tidak berlaku" tanpa nama dan foto.
- Kartu juga memuat **barcode garis Code 128** berisi nomor anggota (mis. `TM-000001`), untuk scanner kasir di meja pendaftaran. Scanner mengetik nomor itu; tempel di kolom cari panel admin untuk menemukan anggotanya.
- Anggota bisa **Perbesar QR** (untuk dipindai di acara), **Simpan gambar kartu** (PNG 1011×638, ukuran KTP 300 dpi), dan **Ganti kode QR** (QR lama langsung tidak berlaku, nomor anggota tetap).
- Admin bisa mencari anggota dengan nomor kartu, misalnya `TM-000012`.
- API: `GET /api/cards/{kode}` (publik, juga `api.ternakmulyono.my.id/v1/cards/{kode}`), `POST /api/me/card/rotate`.
- Pembuat QR: `public/vendor/qrcode.js` (qrcode-generator 1.4.4, lisensi MIT), berjalan di browser tanpa layanan luar.

## Notifikasi push browser
Kabar tetap masuk walau Termul sedang tidak dibuka. Isinya sama dengan panel notifikasi: komentar baru, konten dihapus, akun dibatasi, dan akun dipulihkan.
- **Menyalakan:** buka panel notifikasi lalu tekan **Nyalakan**. Termul juga menawarkannya sekali, tepat setelah kamu posting pertama kali. Izin browser hanya diminta saat tombol ditekan, tidak pernah saat halaman dibuka.
- **Per perangkat:** setiap browser atau HP dinyalakan sendiri-sendiri (maksimal 10 perangkat per akun). Ada tombol **Kirim tes** dan **Matikan**.
- **Saat keluar:** langganan perangkat itu dilepas, jadi orang berikutnya yang masuk di browser yang sama tidak menerima kabarmu.
- **Klik notifikasi:** langsung membuka utas komentar kiriman itu, atau panel notifikasi untuk kabar dari moderator.
- **Privasi di layar kunci:** alasan pembatasan akun dan catatan moderator tidak ikut dikirim. Isinya hanya "Buka Termul untuk melihat alasannya."
- **Akun yang kamu sembunyikan** tidak menghasilkan notifikasi, jadi juga tidak mengirim push.
- **iPhone dan iPad** (iOS 16.4 ke atas): push hanya jalan kalau Termul dipasang lewat Bagikan, lalu Tambah ke Layar Utama. Termul menampilkan petunjuk ini otomatis.
- **Mode demo** tidak punya server push. Notifikasi ditampilkan dari tab yang sedang terbuka di latar belakang. Untuk mencoba: nyalakan, posting sesuatu, lalu pindah tab. Balasan anggota fiktif datang sekitar 4 detik kemudian.

### Menyalakan push
1. `cd server && npm run vapid`, lalu salin `VAPID_PUBLIC_KEY` dan `VAPID_PRIVATE_KEY` ke `.env`. Isi juga `VAPID_SUBJECT` dengan `mailto:` email admin.
2. Restart server. Tombol **Nyalakan** muncul di panel notifikasi.

Server mengirim push langsung setiap kali notifikasi dibuat. Tidak perlu webhook atau layanan lain. Langganan yang sudah dicabut browser (balasan 404/410 dari layanan push) dihapus otomatis. Kunci VAPID jangan diganti-ganti: kalau diganti, setiap perangkat harus menekan **Nyalakan** lagi.

## Bisukan & blokir akun
Dari berkas laporan di panel moderator, tekan **Batasi akun penulis**:

| | Posting & komentar | Dukung & lapor | Kontennya di feed |
|---|---|---|---|
| **Bisukan** 1, 3, 7, atau 30 hari | tidak bisa | bisa | tetap tampil |
| **Blokir** sampai dipulihkan | tidak bisa | tidak bisa | hilang untuk semua orang (kecuali pemilik & moderator) |

- Alasan wajib diisi. Alasan ini dikirim ke pemilik akun lewat notifikasi dan tercatat di riwayat.
- Akun yang dibatasi melihat kotak penjelasan di tempat kolom posting, berisi batas waktu dan alasannya.
- Masa bisukan berakhir otomatis, tanpa perlu tindakan moderator.
- Tab **Akun dibatasi** menampilkan semua akun yang sedang dibatasi, dengan tombol **Pulihkan akun**.
- Moderator tidak bisa membatasi dirinya sendiri atau sesama moderator.
- Aturan ini ditegakkan di server, jadi tidak bisa diakali lewat browser. Data pembatasan disimpan di koleksi `restrictions`, yang hanya bisa dibaca pemilik akun dan moderator.

### Menjadikan seseorang moderator
User tidak bisa mengubah perannya sendiri dari browser. Orangnya harus sudah pernah masuk sekali, lalu admin menjalankan:
```bash
cd server
npm run moderator -- 081234567890          # akun WhatsApp
npm run moderator -- email@gmail.com       # akun Google
npm run moderator -- 081234567890 --cabut  # kembalikan jadi anggota
```
Di **mode demo**, buka `moderasi.html` lalu tekan "Jadikan saya moderator (khusus demo)".

## Sembunyikan akun
Pilihan pribadi tiap anggota, tanpa moderator. Bedanya dengan blokir moderator: ini hanya mengubah feed-mu sendiri.
- Buka menu **⋯** di kiriman lalu pilih **Sembunyikan {nama}**, atau tekan **Sembunyikan akun** di bawah komentar.
- Semua kiriman dan komentar akun itu langsung hilang dari feed-mu, termasuk dari "Lagi rame". Toast **Urungkan** muncul beberapa detik kalau salah tekan.
- Kamu tidak lagi mendapat notifikasi komentar dari akun itu (dicek server sebelum notifikasi dibuat).
- Akun yang disembunyikan tidak diberi tahu dan tetap bisa melihat kirimanmu.
- Daftarnya ada di **Akun disembunyikan** (kartu profil di kiri, atau tab Kirimanku/Akun di HP). Dari situ bisa **Tampilkan lagi**.
- Daftar ini hanya bisa dibaca dan diubah pemiliknya. Tidak bisa menyembunyikan diri sendiri, maksimal 500 akun.

## Keamanan yang sudah ada
- **Sesi login:** cookie `HttpOnly` + `SameSite=Lax` (dan `Secure` di https). Token sesi disimpan di database dalam bentuk hash, berlaku 60 hari. **Keluar** langsung mematikan sesi di server.
- **CSRF:** setiap perubahan wajib membawa header `X-Termul`, yang tidak bisa dikirim situs lain tanpa izin.
- **Hak akses dicek di server:** hanya pemilik yang bisa menghapus kirimannya, akun dibisukan/diblokir ditolak server, panel moderator menolak non-moderator, dan kolom `role` tidak bisa diubah lewat API.
- **Jumlah dukungan dan komentar** dihitung server, bukan browser.
- **Identitas pelapor** tidak pernah dikirim ke anggota lain. Alasan blokir hanya terlihat pemilik akun dan moderator.
- **Unggahan:** isi file diperiksa (bukan hanya namanya), hanya JPEG/PNG/WebP/GIF dan MP4/WebM/MOV, foto maks 8 MB, video maks 50 MB. File disajikan dengan `nosniff` dan sandbox. Media dari kiriman yang disembunyikan tidak bisa dibuka orang lain.
- **Batas laju:** posting 10 per 10 menit, komentar 30 per 10 menit, unggahan 20 per 10 menit, laporan 20 per jam, ditambah batas kode OTP per nomor dan per jaringan.
- **Login Google** memakai parameter `state` sekali pakai, dan token Google diperiksa penerbit, audiens, serta masa berlakunya.
- Semua teks di-escape sebelum ditampilkan (aman dari XSS), plus header keamanan (CSP untuk media, `X-Frame-Options`, `Referrer-Policy`).
- `server/.env` berisi rahasia. Jangan diunggah ke GitHub atau dibagikan.

## Langkah berikutnya yang disarankan
- Backup otomatis di Atlas (tersedia mulai cluster M10) atau `mongodump` terjadwal.
- Kalau anggota sudah ramai, pindahkan foto/video ke penyimpanan objek (Cloudflare R2/S3) dan batas laju ke Redis.
- Notifikasi lewat WhatsApp untuk kabar penting dari moderator.
- Balasan bertingkat di komentar dan foto profil yang bisa diunggah sendiri.

## Aplikasi yang bisa dipasang (PWA)

Termul bisa dipasang di HP dan laptop seperti aplikasi biasa, tanpa Play Store atau App Store.

- **Android (Chrome, Edge, Samsung Internet):** muncul banner "Pasang Termul di layar utama HP-mu" di atas bilah bawah. Tombol **Pasang** membuka jendela pasang bawaan browser. Banner yang ditutup tidak muncul lagi selama 14 hari.
- **iPhone/iPad:** banner yang sama membuka panduan **Bagikan → Tambahkan ke Layar Utama** (Apple tidak menyediakan tombol pasang).
- **Dibuka dari Facebook, Instagram, TikTok, atau Line:** browser di dalam aplikasi itu tidak bisa memasang, jadi anggota diarahkan membuka Termul di Chrome atau Safari, dengan tombol **Salin tautan**.
- **Laptop:** kartu "Termul sebagai aplikasi" di kolom kiri.
- **Profil sendiri:** tombol **Pasang aplikasi** selalu tersedia selama Termul belum terpasang.
- Semua tawaran pasang hilang saat Termul sudah dibuka sebagai aplikasi.

Ikon di layar utama punya pintasan (tekan lama ikonnya di Android): **Tulis kiriman** (`./?tulis=1`), **Kartu anggota** (`./?kartuku=1`), dan **Notifikasi** (`./?notif=1`).

Berkas terkait:

- `public/manifest.webmanifest`: nama, warna, ikon (biasa dan *maskable*), pintasan.
- `public/sw.js`: service worker. Halaman, kode, dan data `/api` **selalu** diambil dari jaringan supaya anggota tidak pernah memakai versi basi. Yang disimpan hanya `offline.html`, ikon, gambar statis, dan huruf. Saat sinyal hilang, anggota melihat halaman "Lagi tidak ada sinyal" yang otomatis memuat ulang ketika internet kembali. Kalau gambar di `icons/` atau `images/` diganti, naikkan `CACHE` (misalnya `termul-v2`).
- `public/install.js`: tombol pasang, banner HP, dan panduan per perangkat.
- `public/icons/`: `icon-*.png` (sudut membulat), `maskable-*.png` (penuh, untuk Android), `apple-touch-icon.png` (iPhone).

## Undian ala arisan (1.000 anggota)

Saat jumlah anggota terdaftar mencapai target, admin bisa mengocok undian dari **Panel admin → Undian arisan**.

- **Peserta:** akun dengan nomor WhatsApp terverifikasi, 1 nomor = 1 tiket. Admin (yang mengocok) dan akun yang diblokir tidak ikut.
- **Hadiah:** pemenang ke-1 Rp200.000, pemenang ke-2 Rp100.000. Pemenang dipilih acak di server (`crypto.randomInt`) tanpa pengembalian, jadi pemenang ke-1 tidak bisa terpilih lagi di putaran yang sama.
- **Riwayat:** setiap kocokan tersimpan permanen (koleksi `draws`): waktu, jumlah peserta, sidik jari daftar peserta (SHA-256), pemenang, hadiah, dan status pengiriman. Halaman depan menampilkan pemenang dengan nomor tersamar (0812****8910); nomor lengkap hanya di panel admin.
- **Pengaturan:** `RAFFLE_TARGET` (bawaan 1000) dan `RAFFLE_PRIZES` (bawaan `200000,100000`).
- **API:** `GET /api/undian` (publik), `GET/POST /api/admin/undian`, `PATCH /api/admin/undian/:putaran/:peringkat` dengan `{ "status": "terkirim" }`.

## Tab Acara

Tab **Acara** (bilah bawah dan menu kiri, atau tautan `/?acara`) bisa dibuka siapa saja, termasuk tamu.
Isinya: undian 1.000 anggota di atas, lalu acara dari admin dengan jenis Acara, Kegiatan, Bonus, atau Lomba.

- Admin mengelola acara di panel admin, bagian **Acara** (`/admin#acara`): tambah, ubah, hapus, dengan gambar dan tombol tautan opsional.
- "Akan datang" urut dari yang terdekat. Acara pindah sendiri ke "Sudah lewat" setelah jam selesai, atau 6 jam setelah mulai kalau jam selesai kosong.
- API: `GET /api/acara` (publik), `POST/PATCH/DELETE /api/admin/acara[/:id]` (admin saja). Tautan hanya boleh `http`/`https`.
- Saringan "Foto & video" yang dulu jadi tab Media sekarang berupa tombol di samping Terbaru / Paling didukung di Beranda.

## Vercel Web Analytics

`public/analytics.js` (dimuat di semua halaman) memasang Vercel Web Analytics dengan cara resmi untuk situs HTML tanpa build: antrean `window.va` lalu skrip `/_vercel/insights/script.js`.
- Skrip hanya dimuat di domain Vercel (`ternakmulyono.my.id`, `*.vercel.app`), tidak di Railway atau localhost.
- Sebelum dikirim, URL dibersihkan: hanya `utm_*` dan `?acara` yang dipertahankan, jadi kode kartu (`?kartu=`) dan id profil tidak tercatat.
- Web Analytics harus diaktifkan sekali di dashboard Vercel: project **termul** → tab **Analytics** → **Enable**.
