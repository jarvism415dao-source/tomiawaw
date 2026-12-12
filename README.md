# KopiKita — Coffee Business Workspace

POS kasir, absensi pegawai, pengelolaan menu, dan kalkulator keuangan untuk bisnis F&B.

## Menyiapkan Supabase

1. Buka **Supabase Dashboard → SQL Editor**, lalu jalankan seluruh isi `supabase/schema.sql`.
   Jika project sudah disiapkan sebelumnya, jalankan ulang script terbaru untuk menambahkan tabel pengeluaran dan kebijakan aksesnya.
2. Pastikan **Authentication → URL Configuration → Redirect URLs** mengizinkan `https://jarvism415dao-source.github.io/tomiawaw/**` dan alamat preview lokal.
3. Buka situs KopiKita. Pemilik membuat akun lalu membuat workspace bisnis pertama.
4. Pemilik dapat menambahkan menu dan mengirim undangan email melalui **Pengaturan**. Pegawai membuka tautan undangan, membuat password sendiri, lalu otomatis bergabung ke workspace.

`supabase-config.js` berisi Project URL dan publishable key. Publishable key memang digunakan di browser; jangan pernah memasukkan `service_role` key atau password database ke file frontend.

## Aplikasi Android (APK)

Aplikasi Android KopiKita tersedia sebagai APK debug untuk uji coba. APK memuat workspace dari GitHub Pages sehingga membutuhkan koneksi internet. Untuk membuat undangan dari aplikasi Android membuka kembali APK setelah pegawai mengonfirmasi email:

1. Di **Supabase → Authentication → URL Configuration → Redirect URLs**, tambahkan `kopikita://auth-callback`.
2. Dari root repo, deploy ulang Edge Function supaya undangan yang dikirim dari aplikasi Android menggunakan tautan balik ke APK:
   ```sh
   supabase functions deploy send-staff-invitation
   ```
3. Setelah perubahan dipush ke branch `main`, buka tab **Actions → Build Android APK**, tunggu workflow selesai, lalu unduh artifact `kopikita-android-debug`.
4. Ekstrak ZIP artifact di Android dan buka `app-debug.apk`. Jika diminta, izinkan instalasi dari sumber tersebut di pengaturan Android.

APK ini untuk pengujian/internal, belum ditandatangani dengan kunci rilis Google Play. Link undangan yang dikirim dari website tetap membuka website; link dari APK kembali ke aplikasi bila APK terpasang.

## Undangan email melalui Gmail

1. Pada Google Account pengirim, aktifkan verifikasi 2 langkah lalu buat **App Password** khusus Supabase.
2. Di **Supabase → Authentication → SMTP Settings**, aktifkan custom SMTP dan isi:
   - Host: `smtp.gmail.com`
   - Port: `465` (SSL) atau `587` (STARTTLS)
   - Sender email dan username: alamat Gmail pengirim
   - Password: App Password Gmail (bukan password login Google)
   - Sender name: `KopiKita`
3. Dari root repo, deploy Edge Function:
   ```sh
   supabase login
   supabase link --project-ref uyxdudnktrbigmwnqcge
   supabase functions deploy send-staff-invitation
   ```
4. Uji dari **Pengaturan → Undang pegawai**. Supabase mengirim tautan aman; pegawai membuat password sendiri setelah membuka tautan.

**Penting:** menerbitkan GitHub Pages hanya memperbarui aplikasi web, bukan fungsi di Supabase. Edge Function harus di-deploy ke project Supabase secara terpisah memakai perintah di atas. Jika tombol undangan menampilkan pesan bahwa fungsi tidak dapat dijangkau, periksa deployment fungsi dan pastikan project Supabase aktif. Jika fungsi terjangkau tetapi email gagal dikirim, periksa SMTP Gmail dan template email pada langkah 2.

Edge Function menggunakan `SUPABASE_SERVICE_ROLE_KEY` hanya di sisi server Supabase untuk mengirim email undangan. Jangan pernah menyalin key tersebut ke frontend atau membagikannya. App Password Gmail juga hanya dimasukkan di pengaturan SMTP Supabase, bukan ke chat atau repo.

Jika aplikasi menampilkan `Could not find the table 'public.business_members' in the schema cache`, buka SQL Editor pada project yang URL-nya sama dengan `supabase-config.js`, jalankan ulang seluruh isi `supabase/schema.sql`, lalu muat ulang aplikasi. Script ini idempotent dan meminta PostgREST memuat ulang schema di akhir.

Jika muncul `Tidak dapat menghubungi Supabase`, periksa koneksi internet, pastikan project Supabase aktif, dan cocokkan URL project di `supabase-config.js` dengan project yang sedang dibuka. Jika pesan hanya muncul saat mengirim undangan, pastikan Edge Function sudah di-deploy dan URL asal aplikasi diizinkan oleh CORS. Kegagalan koneksi sementara tidak menghapus sesi masuk; coba muat ulang setelah koneksi pulih.

## Menjalankan lokal

Jalankan server statis dari direktori ini, misalnya `python -m http.server 8000`, lalu buka `http://localhost:8000`. Tambahkan URL lokal tersebut ke daftar redirect URL Supabase untuk alur konfirmasi email.

## Fitur

- POS dengan daftar menu, keranjang, metode pembayaran, dan struk transaksi.
- Ringkasan omzet aktual harian, mingguan, dan bulanan khusus pemilik bisnis.
- Laporan penjualan dengan diagram tren dan komposisi metode pembayaran untuk periode harian, mingguan, atau bulanan.
- Input pengeluaran kategori bahan baku, operasional, dan lain-lain, dengan ringkasan serta laporan harian, mingguan, dan bulanan untuk pemilik/manajer.
- Undangan pegawai melalui email Supabase Auth dengan tautan untuk membuat password sendiri.
- Transaksi, menu, dan absensi bersama dalam satu workspace Supabase.
- Clock in / clock out dengan batas akses berbasis keanggotaan bisnis.
- Kalkulator proyeksi omzet, HPP, biaya, laba, margin, dan BEP.

Transaksi dihitung di database berdasarkan harga menu saat ini. Dashboard keuangan tetap berupa simulasi estimasi; bukan laporan akuntansi atau pajak.
