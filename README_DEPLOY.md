# KOPSEK SMAN 1 Banjar — Vercel

## Arsitektur yang disiapkan
- Frontend: `index.html` di-host di Vercel.
- Endpoint same-origin: `/api/kopsek` (Vercel Serverless Function).
- Penyimpanan data: Google Spreadsheet yang dipakai backend lama.
- Backend transaksi dan perhitungan: Google Apps Script (GAS) yang dibungkus dispatcher JSON.

**Catatan transparansi:** paket ini memindahkan hosting frontend dan endpoint/proxy ke Vercel, tetapi logika transaksi masih dieksekusi oleh Google Apps Script. Ini menjaga perilaku aplikasi dan spreadsheet lama. Ini belum merupakan port penuh seluruh logika bisnis dari GAS ke Node.js/Vercel Functions.

## 1. Periksa Spreadsheet ID sebelum deploy
Di `Code.gs`, konstanta `SPREADSHEET_ID` saat ini memakai ID yang tertulis di kode sumber:
`1TZRniHCASSJsjtNlCtdtFmpQnnTpNPaOOfT-iXf9Ao4`

Header komentar pada kode sumber menyebut ID berbeda. Pastikan ID konstanta tersebut memang spreadsheet produksi yang benar sebelum mengaktifkan aplikasi. Jangan mengubah atau menghapus spreadsheet lama.

## 2. Siapkan Google Apps Script
1. Buka project Apps Script yang terhubung/berwenang ke spreadsheet produksi.
2. Ganti isi file backend dengan isi `Code.gs` dari paket ini (atau buat project GAS baru dan tempelkan).
3. Jalankan fungsi `getDatabaseInfo` dari editor sekali untuk memberi otorisasi Google Sheets. Jika fungsi tidak tersedia untuk dijalankan langsung karena kebutuhan argumen, jalankan `setupDatabase` dari `setup.gs` hanya jika sheet memang perlu dibuat; jangan jalankan setup pada database produksi tanpa backup.
4. Di **Project Settings → Script Properties**, tambahkan:
   - `KOPSEK_API_SECRET` = string rahasia acak panjang (minimal 32 karakter).
5. Deploy → New deployment → **Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
6. Salin URL Web App yang berakhiran `/exec`.

## 3. Deploy ke Vercel
1. Upload folder ini ke repository GitHub.
2. Import repository tersebut di Vercel.
3. Pada Project → Settings → Environment Variables, tambahkan:
   - `GAS_WEB_APP_URL` = URL Web App `/exec`
   - `KOPSEK_API_SECRET` = nilai yang sama persis dengan Script Property GAS
4. Deploy / Redeploy.

## 4. Uji setelah deploy
- Buka aplikasi dan pastikan indikator berubah menjadi “Terhubung ke spreadsheet”.
- Periksa informasi database.
- Uji baca data terlebih dahulu.
- Setelah backup, uji satu transaksi nominal kecil dan pastikan baris masuk ke sheet yang benar.
- Periksa Dashboard, simpanan, pinjaman, arus kas, settlement, serta pergantian tahun.

## Keamanan dan batasan
- Jangan pernah memasukkan service-account JSON, secret, atau kredensial Google ke `index.html`.
- Secret hanya disimpan di Script Properties GAS dan Environment Variables Vercel.
- Web App GAS diset `Anyone` karena dipanggil server Vercel; dispatcher tetap memeriksa secret.
- Untuk penggunaan produksi, batasi akses aplikasi dengan autentikasi pengguna. Kode sumber yang diberikan belum menunjukkan sistem login/otorisasi per-peran.
- Vercel Functions bersifat stateless; jangan simpan data transaksi di filesystem lokal Vercel.
- Operasi transaksi masih memakai mekanisme `LockService` GAS dari backend lama.

## File sumber
`setup.gs`, `Code.gs`, dan `index.html` berasal dari arsip KOPSEK.zip. UI dan fungsi bisnis dipertahankan; komunikasi `google.script.run` diganti menjadi HTTP JSON ke endpoint Vercel.
