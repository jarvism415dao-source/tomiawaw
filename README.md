# KopiKita — Coffee Business Workspace

POS kasir, absensi pegawai, pengelolaan menu, dan kalkulator keuangan untuk bisnis F&B.

## Menyiapkan Supabase

1. Buka **Supabase Dashboard → SQL Editor**, lalu jalankan seluruh isi `supabase/schema.sql`.
   Jika project sudah disiapkan sebelumnya, jalankan ulang script terbaru untuk menambahkan tabel pengeluaran dan kebijakan aksesnya.
2. Pastikan **Authentication → URL Configuration → Redirect URLs** mengizinkan URL GitHub Pages dan alamat preview lokal.
3. Buka situs KopiKita. Pemilik membuat akun lalu membuat workspace bisnis pertama.
4. Pemilik dapat menambahkan menu dan membuat kode undangan di **Pengaturan**. Pegawai membuat akun memakai email yang diundang, kemudian memasukkan kode undangan untuk bergabung.

`supabase-config.js` berisi Project URL dan publishable key. Publishable key memang digunakan di browser; jangan pernah memasukkan `service_role` key atau password database ke file frontend.

Jika aplikasi menampilkan `Could not find the table 'public.business_members' in the schema cache`, buka SQL Editor pada project yang URL-nya sama dengan `supabase-config.js`, jalankan ulang seluruh isi `supabase/schema.sql`, lalu muat ulang aplikasi. Script ini idempotent dan meminta PostgREST memuat ulang schema di akhir.

## Menjalankan lokal

Jalankan server statis dari direktori ini, misalnya `python -m http.server 8000`, lalu buka `http://localhost:8000`. Tambahkan URL lokal tersebut ke daftar redirect URL Supabase untuk alur konfirmasi email.

## Fitur

- POS dengan daftar menu, keranjang, metode pembayaran, dan struk transaksi.
- Ringkasan omzet aktual harian, mingguan, dan bulanan khusus pemilik bisnis.
- Laporan penjualan dengan diagram tren dan komposisi metode pembayaran untuk periode harian, mingguan, atau bulanan.
- Input pengeluaran kategori bahan baku, operasional, dan lain-lain, dengan ringkasan serta laporan harian, mingguan, dan bulanan untuk pemilik/manajer.
- Transaksi, menu, dan absensi bersama dalam satu workspace Supabase.
- Clock in / clock out dengan batas akses berbasis keanggotaan bisnis.
- Kalkulator proyeksi omzet, HPP, biaya, laba, margin, dan BEP.

Transaksi dihitung di database berdasarkan harga menu saat ini. Dashboard keuangan tetap berupa simulasi estimasi; bukan laporan akuntansi atau pajak.
