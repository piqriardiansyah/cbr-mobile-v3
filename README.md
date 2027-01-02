# CBR-Mobile

**Aplikasi Perhitungan California Bearing Ratio dari Uji Dynamic Cone Penetrometer**
PT Putra Perkasa Abadi · Jobsite PT Bukit Asam Tbk · Geotechnology & Development Engineer

---

## Fitur Utama

1. **Perhitungan CBR otomatis** dari data Uji DCP lapangan menggunakan korelasi SE Menteri PU 04/SE/M/2010:
   - Konus 60°: `log CBR = 2.8135 - 1.313 × log DCP`
   - Konus 30°: `log CBR = 1.352 - 1.125 × log(DCP/10)`
2. **Riwayat perhitungan** tersimpan otomatis di perangkat
3. **Export PDF** dengan format laporan resmi (kop Bukit Asam + PPA, tabel pengujian, dan grafik Hubungan Kumulatif Tumbukan vs Penetrasi) — **format PDF per-titik tidak berubah**
4. **Pengaturan acuan CBR** yang dapat dikonfigurasi (Rata-rata Acuan, Range Min Acuan, Faktor q Ultimate)
5. **PWA installable** — bekerja offline di Android setelah diinstall
6. **Auto-save draft** sehingga data tidak hilang saat aplikasi ditutup
7. **Status compliance** otomatis (Sesuai / Tidak Sesuai Acuan Geoteknik)
8. **Perhitungan q Ultimate** (kPa) berdasarkan faktor konversi (default 6.9 × CBR%)

## 🆕 Fitur Baru di v1.6.0 — Tab Peta + DXF Overlay

### 1. Tab Peta ke-5 di Bottom Navigation
Tab **"Peta"** baru di antara tab Hasil dan Riwayat, menampilkan **titik-titik uji CBR secara spasial** di atas peta satelit:

- **Basemap dual**: Satellite (Esri World Imagery) atau Street (OpenStreetMap) — toggle di pojok kanan atas
- **Markers berkode warna**: lingkaran = SE PU, kotak = ASTM; hijau = Sesuai, merah = Tidak Sesuai
- **Nomor urut** di marker untuk cross-reference dengan Riwayat
- **Tap marker** → popup detail (Metode, CBR Avg, Target, Tanggal, Status) + tombol "Buka Detail →"
- **Backward compatible**: data lama (hanya UTM E/N) otomatis dikonversi ke lat/lng via inverse Transverse Mercator

### 2. Upload Overlay DXF
Upload file **CAD/AutoCAD DXF** (sampai 10 MB) sebagai overlay peta:

- **Parser custom** (tanpa library eksternal) mendukung entitas: LWPOLYLINE, POLYLINE+VERTEX, LINE, TEXT, MTEXT
- **Konversi otomatis** dari UTM Zone 48S → WGS84 (sesuai lokasi Sumatera Selatan)
- **Auto-zoom** ke extent file saat upload
- **Maksimum 5 overlay** per device (sesuai batas memori mobile)
- **Simpan offline via IndexedDB** — overlay tetap ada setelah close aplikasi

### 3. Layer Management Panel
Bottom sheet "Overlay Peta" dengan kontrol per-layer:

- **Toggle visibility** on/off per overlay
- **Opacity slider** 10-100% real-time
- **Color picker** 7 pilihan warna
- **Stats breakdown**: jumlah Polyline, Line, Label, Layer
- **Zoom ke Layer** button untuk refocus ke extent overlay
- **Hapus** overlay dengan konfirmasi

### 4. Label Editable
- **Double-click label** kontur untuk edit text (misal ubah "RL+50" jadi "El. 50 m")
- **Drag & drop** label ke posisi lain (persisted di IndexedDB)

### 5. Filter Titik Uji di Peta
Bottom sheet filter dengan 3 kriteria:
- **Metode**: Semua / SE Menteri PU / ASTM D6951
- **Status**: Semua / Sesuai / Tidak Sesuai
- **Periode**: Semua / 7 hari / 30 hari / 90 hari

### 6. Floating Controls
- **GPS FAB** — zoom ke lokasi saat ini
- **Filter FAB** — buka filter panel
- **Layers FAB** — buka layer panel (badge jumlah overlay)
- **Fit Bounds FAB** — tampilkan semua titik + overlay

### 7. Lazy Load & Offline Support
- Leaflet.js (~128 KB) hanya dimuat saat tab Peta pertama kali dibuka (tidak membebani initial load)
- Tiles satelit yang pernah dilihat disimpan di cache → bisa dilihat ulang offline
- Service Worker v1.6.0 dengan cache strategy baru untuk tile requests

**Technical highlights:**
- Custom Transverse Mercator inverse (~50 LOC) menggantikan proj4js (~75 KB)
- Minimal DXF parser (~150 LOC) menggantikan dxf-parser (~85 KB)
- Total overhead v1.6: +34 KB app.js + 22 KB HTML + 128 KB Leaflet (lazy) = ~184 KB

---

## 🆕 Fitur Baru di v1.5.0

### 1. Dual Metode Uji — SE PU + ASTM D6951
Aplikasi sekarang mendukung **2 standar metode CBR** yang dapat dipilih via dropdown "Acuan Metode Uji" di halaman Uji Baru:

#### Metode A: SE Menteri PU 04/SE/M/2010 (Timbunan Tambang) — Default
- Formula konus 60: `log CBR = 2.8135 - 1.313 × log DCP` (Konus 60°)
- Formula Konus 30°: `log CBR = 1.352 - 1.125 × log(DCP/10)`
- Target penggunaan: timbunan tambang, disposal, hauling road (non-pavement)
- DCP dihitung sebagai: `Kumulatif Penetrasi / Kumulatif Tumbukan` (average cumulative)

#### Metode B: Acuan ASTM D6951 (Road/Shallow Pavement) — Baru 🆕
- Formula US Army Corps of Engineers: `CBR = min(100, 292 / DCP^1.12)`
- Nilai CBR **capped maksimal 100%** sesuai Table 2 ASTM D6951
- Target penggunaan: jalan, shallow pavement, subgrade uji road
- DCP Index dihitung **per interval**: `(ΔCum.Pen / Blows) × Hammer Factor`
- Konus **hard-coded 60°** sesuai standar ASTM
- Support dua **Hammer Mass**:
  - **8 kg (standar)** — Hammer Factor = 1
  - **4.6 kg (tanah lunak)** — Hammer Factor = 2
- Blows per interval **flexible** (bisa 1, 5, 10, 15, dst sesuai kebutuhan)

**Backward compatible**: Data riwayat dari v1.4 dan sebelumnya otomatis di-tag sebagai metode SE PU. Tidak ada data loss.

### Fitur Lama dari v1.4.0 (Tetap Tersedia)

### 1. GPS Auto-Capture untuk Koordinat UTM Zone 48S
- Tombol **AMBIL GPS** di samping label "KOORDINAT (UTM ZONE 48S)" pada halaman Uji Baru
- Otomatis mengambil koordinat GPS perangkat (WGS84 lat/lng) dan **mengkonversi ke UTM Zone 48S** (zona Sumatera Selatan - Tanjung Enim)
- Menampilkan **indikator akurasi** (dalam meter) dengan warna hijau (<10m), kuning (10-20m), merah (>20m)
- Timestamp pengambilan GPS tercatat di indikator
- Konversi matematis mengikuti standar UTM dengan ellipsoid WGS84
- Error handling: denied permission, GPS unavailable, timeout
- Butuh izin lokasi dari browser saat pertama kali digunakan
- Berfungsi offline (perhitungan konversi tidak memerlukan internet)

### 2. Compliance Report Summary (Multi-Titik PDF)
- Di halaman **Riwayat**, muncul **filter bar** otomatis setelah ada minimal 1 riwayat
- **Filter berdasarkan rentang tanggal** (Tanggal Mulai & Tanggal Akhir)
- **Statistik real-time**: Total Titik, Jumlah Sesuai, % Compliance (color-coded)
- Tombol **Generate Compliance Report** menghasilkan PDF multi-halaman berisi:
  - Cover + info proyek dengan periode
  - Ringkasan eksekutif (4 big-number metrics)
  - Statistik CBR agregat (Avg/Min/Max CBR, breakdown konus 60°/30°)
  - Verdict box color-coded berdasarkan % compliance (≥80% hijau, 60-80% kuning, <60% merah)
  - Detail tabel per titik uji (lokasi, koordinat, CBR, status) dengan color coding
  - Multi-page support otomatis
- **PDF format per-titik (individual) TIDAK berubah** — format laporan Excel resmi tetap identik
- Filter state tersimpan sehingga tidak hilang saat navigasi

### 3. Dark Mode / Light Mode Toggle
- Di halaman **Pengaturan** section baru: **Tampilan Aplikasi**
- Toggle 2-pilihan: **Gelap** (dark) & **Terang** (light)
- Preferensi tersimpan di localStorage dan **persisten** antar sesi
- CSS variables dinamis — semua komponen (hero, cards, forms, table, chart, modal, nav) adapt otomatis
- Meta `theme-color` otomatis update sesuai mode (untuk status bar HP)
- Grafik Chart.js re-render dengan warna sesuai tema aktif
- Light mode dioptimasi untuk **outdoor visibility** di siang terik di lapangan tambang

## Cara Deploy & Install ke Android

### Pilihan 1 — Deploy ke GitHub Pages (Disarankan)

1. Buat repository baru di GitHub (contoh: `cbr-mobile`)
2. Upload semua file di folder ini ke repository
3. Buka Settings → Pages → Source: pilih branch `main`, folder `/ (root)` → Save
4. Tunggu 1-2 menit hingga GitHub Pages aktif (cek di tab Actions)
5. Buka URL `https://username.github.io/cbr-mobile/` di browser Android (Chrome)
6. Tap menu **⋮** → **Install app** atau **Add to Home Screen**
7. Aplikasi akan terinstall sebagai aplikasi standalone di home screen

### Pilihan 2 — Deploy ke Netlify Drop (Tercepat)

1. Buka https://app.netlify.com/drop
2. Drag-drop seluruh folder `cbr-mobile` ke halaman Netlify
3. Salin URL yang diberikan (contoh: `https://cbr-mobile-xxx.netlify.app`)
4. Buka URL di Chrome Android, lalu Install seperti langkah di atas

### Pilihan 3 — Local Server (untuk testing)

```bash
# Jika punya Python
cd cbr-mobile
python3 -m http.server 8080

# Atau dengan Node.js
npx serve cbr-mobile -p 8080
```

Lalu buka `http://<IP-laptop>:8080` dari Android di jaringan WiFi yang sama.

## Cara Penggunaan

### 1. Memasukkan Data Pengujian

1. Buka tab **Uji Baru**
2. Isi informasi titik uji (Lokasi, Easting, Northing, Tanggal, dsb)
3. Pada tabel **Data Pengujian DCP**:
   - Baris #0 (oranye): isi **Pembacaan Awal** (Kumulatif Penetrasi awal, mm)
   - Tap **Tambah Baris Pengujian** untuk setiap interval (default 10 tumbukan)
   - Isi **Tumbukan** (jumlah pukulan per interval) dan **Kumulatif Penetrasi** (pembacaan mistar saat itu, mm)
   - DCP, CBR, dan status akan terhitung otomatis per baris

### 2. Melihat & Export Hasil

1. Setelah data lengkap, tap **Lihat Hasil** atau buka tab **Hasil**
2. Akan ditampilkan: Status compliance, Rata-rata CBR/DCP, CBR Min, q Ultimate, grafik, dan tabel lengkap
3. Tap **Simpan Riwayat** untuk menyimpan ke perangkat
4. Tap **Export PDF** untuk menghasilkan laporan PDF dengan format resmi

### 3. Mengatur Acuan CBR

Buka tab **Pengaturan**:
- **Rata-Rata Acuan**: nilai minimum rata-rata CBR (default 21.60%)
- **Range Min Acuan**: nilai minimum CBR per layer (default 16.40%)
- **Faktor q Ultimate**: pengali untuk konversi CBR ke kPa (default 6.9)

Status compliance dihitung dengan kriteria:
- ✅ **Sesuai**: Avg CBR ≥ Rata-Rata Acuan **DAN** semua CBR per layer ≥ Range Min Acuan
- ❌ **Tidak Sesuai**: salah satu kriteria di atas tidak terpenuhi

## Verifikasi Perhitungan

Aplikasi telah diverifikasi terhadap data Laporan Geoteknik **PPA-BA-F-ENG-40B** April 2026:

| Titik | DCP Avg (mm/tumb) | CBR Avg (%) | q Ult (kPa) | Status |
|-------|------------------|-------------|-------------|--------|
| RL+32 #1 | 12.98 | 22.64 | 156.24 | Sesuai |
| RL+44 #1 | 11.32 | 26.91 | 185.71 | Sesuai |
| RL+72 #1 | 13.30 | 21.80 | 150.41 | Sesuai |

Untuk verifikasi langsung di aplikasi, tap **Muat Data Contoh (RL+32 #1)** pada tab Uji Baru.

## Struktur File

```
cbr-mobile/
├── index.html              # Aplikasi utama (UI + struktur)
├── app.js                  # Semua logika perhitungan, state, PDF
├── manifest.json           # PWA manifest
├── sw.js                   # Service worker (offline support)
├── icon-192.png            # PWA icon (Android)
├── icon-512.png            # PWA icon (high-res)
├── icon-maskable-512.png   # PWA maskable icon
├── apple-touch-icon.png    # iOS home screen icon
└── README.md               # Dokumentasi ini
```

## Referensi Teknis

- **Webster, S. L., Grau, R. H., Williams, T. P.** (1992). *Description and Application of Dual Mass Dynamic Cone Penetrometer*, Report GL-92-3, Department of the Army, Washington, DC.
- **Kementerian Pekerjaan Umum** (2010). *Pemberlakuan Pedoman Cara Uji California Bearing Ratio (CBR) dengan Dynamic Cone Penetrometer (DCP)*. Jakarta.

## Lisensi & Kontak

Dibuat untuk internal use PT Putra Perkasa Abadi - Jobsite PT Bukit Asam Tbk.
Geotechnology & Development Engineer · Department Engineering · Tanjung Enim, 2026.

## Changelog

### v1.6.1 (Build 2027.01) - Current
- **Perubahan kriteria**: Sesuai hanya bila rata-rata CBR dan CBR minimum sama-sama memenuhi acuan. Riwayat lama ikut dinilai ulang
- **Baru**: Dashboard hasil per rentang tanggal, profil pengguna, cadangan dan pemulihan riwayat
- **Baru**: Bar navigasi di tab Peta, font Open Sauce Sans
- Fix: baris kosong tidak lagi ikut dihitung; penetrasi yang turun, negatif, atau belum diisi ditolak
- Fix: rumus konus 30 derajat di PDF, acuan per titik di Compliance Report, format koordinat, status titik di peta
- Fix: simpan berulang tidak membuat data kembar, hapus memakai konfirmasi, ukuran PDF jauh lebih kecil
- Baru: peringatan bila penetrasi melonjak, tombol kembali Android, ikon aplikasi baru
- Fix: overlay DXF bisa dikelola setelah aplikasi dibuka ulang, DXF di luar UTM Zone 48S ditolak, posisi label tersimpan
- Fix: peta mengarah ke titik uji, "Buka Detail" membuka titik yang dipilih, peta bisa dicoba lagi bila gagal dimuat
- Fix: kop di halaman lanjutan PDF, teks panjang tidak lagi saling menimpa, nilai acuan di Pengaturan diperiksa
- Service worker cache bumped ke `cbr-mobile-v1.6.1`

### v1.5.0 (Build 2026.12)
- **Baru**: Acuan ASTM D6951 (Road/Shallow Pavement) sebagai metode alternatif
- **Baru**: Dropdown "Acuan Metode Uji" di halaman Uji Baru
- **Baru**: Pilihan Hammer Mass (8kg atau 4.6kg) dengan Hammer Factor otomatis
- **Baru**: Formula ASTM: CBR = min(100, 292/DCP^1.12) capped di 100%
- **Baru**: DCP Index per-interval (bukan average kumulatif)
- **Baru**: Compliance Report Summary dengan kolom Metode & breakdown statistik
- **Baru**: History item menampilkan badge metode (SE PU / ASTM)
- Backward compatible — data v1.4 otomatis di-tag sebagai SE PU
- Format PDF per-titik sama seperti v1.4 (hanya label metode ditambah)
- Service worker cache bumped ke `cbr-mobile-v1.5.0`

### v1.4.0 (Build 2026.10)
- **Baru**: GPS Auto-Capture untuk koordinat UTM Zone 48S
- **Baru**: Compliance Report Summary multi-titik dengan filter tanggal
- **Baru**: Dark Mode / Light Mode toggle dengan persistence
- Format PDF per-titik (laporan Excel resmi) tidak berubah
- Fix: Path logo Bukit Asam di partner section
- Service worker cache bumped ke `cbr-mobile-v1.4.0`

### v1.3.0 (Build 2026.04)
- Algoritma penetrasi disesuaikan dengan formula Excel resmi PPA (TOTAL dari start)
- Logo Bukit Asam dan PPA real dengan background removed
- Format PDF identik dengan template Excel PPA

### v1.0.0 (Build 2026.04)
- Rilis awal dengan perhitungan CBR dasar

---
**v1.6.1** · Build 2027.01
