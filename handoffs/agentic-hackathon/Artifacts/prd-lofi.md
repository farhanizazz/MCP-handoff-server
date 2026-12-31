# PRD — Lo-Fi Wireframe: Open Agentic Game Store

> **Konteks:** Hackathon [The Open Agentic Web Challenge (Cognizant / Devpost)](https://cognizant-agenticweb.devpost.com/) — Deadline **11 Januari 2027, 08:00 PST (16:00 UTC)**  
> **Basis Arsitektur:** [ideation-blueprint.md](./ideation-blueprint.md) & [ideation-board.md](./ideation-board.md)  
> **Target Pembaca:** UI/UX Designer (Friend 1), Lead Architect (Anda), Tech/QA (Friend 2), Videographer (Friend 3)

---

## 1. Ringkasan Produk & Tujuan Lo-Fi

**Konsep Produk:**  
Toko top-up game otomatis berbasis **Open Agentic Web** yang terinspirasi dari bisnis top-up WhatsApp manual seorang reseller (GR). Seluruh **jaringan AI agent berjalan di browser** lintas **4 HTTPS origins** (`store.pages.dev` + 3 website supplier independen), didukung **backend ringan Cloudflare Pages Functions / Workers (KV/D1)** khusus untuk **Midtrans Sandbox QRIS** (request QR code, cek status settlement, refund saat stok habis) dan penyimpanan stok/pesanan yang persisten.

*(Sesuai aturan hackathon, backend untuk pembayaran & state persisten diperbolehkan — selama agent runtime dan API key LLM pengunjung tetap berada di browser.)*

Alih-alih memaksa pengguna mengetik di chatbot, pengalaman utama adalah **storefront berbasis tombol (*implicit agent-powered UI*)**. Di balik layar, jaringan **3 AI agent di browser** (`concierge_agent`, `payment_verifier`, `supplier_router_agent`) meminta QRIS Midtrans & memverifikasi pembayaran, menghubungi **3 website supplier lintas-origin**, memilih supplier terbaik secara deterministik (*"code decides, model explains"*), menangani *stockout* dengan aman, dan mengeluarkan **struk verifikasi SHA-256**.

**Branding Transparan:**  
Karena browser runtime wajib menampilkan *consent card* saat memanggil website supplier lain, toko diposisikan secara terbuka sebagai **"Open-Network Automated Top-Up Store"** — toko yang merutekan setiap pesanan ke jaringan supplier independen terverifikasi demi harga terbaik & pengiriman tercepat.

**Tujuan Dokumen Lo-Fi Ini:**
1. Menyamakan **struktur layar, hierarki informasi, dan urutan interaksi** sebelum masuk tahap hi-fi maupun *styling* kode.
2. Memastikan **seluruh state kritis (termasuk Midtrans QRIS & Stockout Protection) serta syarat *conformance* hackathon (`check_site.mjs`)** terakomodasi sejak sketsa awal.
3. Memberi batas jelas antara **kebutuhan MVP** vs **placeholder sementara** yang menunggu hasil wawancara GR.

---

## 2. Target Pengguna & Mode Akses

| Pengguna | Kebutuhan Utama | Pengalaman di UI |
| :--- | :--- | :--- |
| **Pembeli Game (Persona Utama)** | Top-up cepat, aman tanpa password, pembayaran QRIS jelas, terlindungi jika stok habis, dan struk terverifikasi. | Langsung pilih game → isi UID → scan/bayar Midtrans Sandbox QRIS → lihat *Fulfillment Pipeline* otomatis berjalan → terima struk SHA-256 (atau opsi swap/refund jika stok habis). Tanpa wajib mengetik chat. |
| **Juri Hackathon (Reviewer)** | Memahami nilai *Open Agentic Web* dalam <15 detik, melihat kolaborasi lintas-origin & consent card, serta menguji dengan API key sendiri (*BYOK*). | Tersedia **Zero-Key Guided Walkthrough** (demo deterministik berlabel jelas) saat pertama kali membuka halaman tanpa memaksa pindah tab, plus mode **BYOK / Custom Proxy** (Otari, OpenRouter, LiteLLM/Ollama) & pembayaran live via **Midtrans Sandbox Simulator**. |

---

## 3. Alur Pengguna Utama (End-to-End Happy Path)

Satu alur kontinu dalam **1 halaman utama** (tanpa pindah ke halaman admin `/reseller/`):

1. **Pilih Game & Paket** — Klik kartu game & nominal/pass (dengan indikator *bundle math* jika ada paket lebih hemat; paket yang habis di semua supplier langsung nonaktif dengan saran alternatif).
2. **Input Akun Game & Validasi Guardrail** — Isi `UID`/`Server`/`RiotID#Tag`; sistem validasi format deterministik & menolak input sensitif (password/OTP).
3. **Konfirmasi Order & Request Midtrans Sandbox QRIS** — Ringkasan harga → **Modal Konfirmasi Irreversible** → `Concierge` memanggil Worker (`POST /api/qris/create`) → tampil **QR code Midtrans Sandbox asli**, link **Simulator**, dan tombol cek pembayaran.
4. **Verifikasi Pembayaran (`payment_verifier`)** — Memeriksa status ke Midtrans (`GET /api/qris/status`): `settlement` + `gross_amount` exact (menolak pending/expired/nominal kurang).
5. **Routing Supplier Lintas-Origin (`supplier_router_agent`)** — Muncul **Visitor Consent Card** yang mencantumkan 3 origin supplier → panggilan baca lintas-origin → tabel perbandingan langsung (`Alpha`, `Beta ★`, `Gamma`) → kode deterministik memilih pemenang → **Dialog Konfirmasi Pembelian Fulfillment** *(atau kartu Stockout Protection jika semua stok habis)*.
6. **Selesai & Struk Verifikasi** — Status berubah menjadi **DONE** (atau **REFUNDED** jika total stockout di-refund), *live trace* semua langkah tampil lengkap, disertai **Struk Web Crypto SHA-256** (tombol *Copy* & *Verify*).

---

## 4. Spesifikasi Layar & Komponen Lo-Fi

> **Catatan Layout:** Rancang **desktop-first (1280px–1440px)** dengan susunan **grid responsif ke mobile (375px)**. Gunakan wireframe grayscale/kotak sederhana — fokus pada posisi, proporsi, prioritas teks, dan alur tombol.

### A. Halaman Utama — Storefront (`store.pages.dev`)

#### A1. Top Bar (Sticky / Ringkas)
- **Kiri:** Placeholder logo + nama toko + *tagline* singkat (mis. *"Open-Network Automated Top-Up"*).
- **Kanan:**
  - Badge/Switcher mode: **`Zero-Key Demo`** vs **`BYOK Live`**.
  - Tombol utilitas demo: **`Reset Demo Stock`** (agar juri bisa memulihkan stok jika habis oleh tester sebelumnya).
  - Tombol **`⚙ AI Model Settings`** (buka modal/panel pengaturan provider, URL proxy, model, & API key).
  - Tombol **`Agent Console`** (buka/tutup *Collapsible Agent Drawer*).

#### A2. Hero Banner Tipis / Progress Indicator
- Penjelasan 1 kalimat nilai utama + *banner* ringkas saat berada di mode **`Zero-Key Demo`** (dengan CTA *"Hubungkan Key / Proxy Sendiri"*).
- **Progress Stepper** horizontal sederhana: `1. Pilih Paket` → `2. Akun` → `3. Bayar QRIS` → `4. Fulfillment` → `5. Struk`.

#### A3. Section 1 — Katalog Game & Paket *(Placeholder pasca wawancara GR)*
- **Tab / Kartu 3 Game Utama:**
  - `Mobile Legends (MLBB)`
  - `Valorant`
  - `Genshin Impact`
- **Grid Nominal / Pass** di bawah tab terpilih:
  - Menampilkan nama item, jumlah unit/bonus, harga retail (Rp), status stok agregat (`Tersedia` / `Stok Terbatas` / `Habis`), dan *tag* opsional.
  - **Badge Rekomendasi Bundle Math** (contoh lo-fi: kartu *Weekly Diamond Pass* diberi highlight *"Lebih hemat dibanding beli diamond eceran"*).
  - **Total Stockout Sebelum Bayar:** Kartu yang habis di semua 3 supplier otomatis *disabled* + saran 1-klik ke paket alternatif (mis. *"344 Diamonds habis — pilih 2× 172 Diamonds?"*).

#### A4. Section 2 — Form Akun Game & Anti-Password Guardrail
- **Field input dinamis** sesuai game yang dipilih:
  - *MLBB:* `User ID` + `Zone ID`
  - *Valorant:* `RiotID#Tag` + indikator/peringatan **region lock** (APAC/ID vs NA/EU)
  - *Genshin Impact:* `UID (9 digit)` + badge **Auto-Detect Server** (`8` = Asia, `6` = America, `7` = Europe) + info aturan *stacking* Welkin
- **Banner Keamanan Eksplisit (Always Visible):** *"Aman: Toko ini HANYA meminta UID / Server ID. Jangan pernah memasukkan password atau kode OTP."*
- **Slot Pesan Validasi / Inline Alert:** untuk kesalahan format UID, peringatan region, atau penolakan otomatis jika teks terindikasi password/OTP.

#### A5. Section 3 — Ringkasan Order & Panel Midtrans Sandbox QRIS
*(Disarankan tampil sebagai kolom kanan sticky di desktop, dan menumpuk rapi di bawah form pada mobile.)*
- **Ringkasan Pesanan:** Game, paket, akun tervalidasi, estimasi harga retail, label *"0% Password Collected"*.
- **CTA Utama:** **`Buat Pesanan & Request QRIS`** → wajib memicu **Modal Konfirmasi Irreversible** sebelum membuat tagihan Midtrans.
- **Panel Midtrans Sandbox QRIS (muncul setelah konfirmasi):**
  - Gambar **QR Code Midtrans asli** (dari `POST /api/qris/create`) + badge jelas **`MIDTRANS SANDBOX — Tanpa Uang Asli`**.
  - Detail: nominal exact (Rp), `Order ID`, batas waktu (countdown timer), status (`MENUNGGU PEMBAYARAN` / `SETTLEMENT` / `EXPIRED`).
  - **Kontrol Pembayaran Live & Demo:**
    - Tombol utama: **`Buka Midtrans Sandbox Simulator ↗`** (`simulator.sandbox.midtrans.com`) + tombol **`Copy QR URL`**.
    - Tombol cek: **`Cek Status Pembayaran`** (memicu `Concierge` / `payment_verifier` memanggil `GET /api/qris/status`).
    - Opsi di mode **`Zero-Key Demo`**: **`Simulasikan Sudah Bayar`** / **`Simulasikan Nominal Kurang`** agar juri tetap bisa mencoba tanpa membuka tab simulator.

#### A6. Section 4 — Live Fulfillment Pipeline *(Area Hero untuk Video Demo <2 Menit)*
Tampil jelas setelah langkah QRIS dimulai. Berisi **5 kartu/baris status berurutan** secara *real-time*:
1. **Verifikasi Pembayaran Midtrans** (`payment_verifier`): menampilkan hasil `transaction_status`, `gross_amount`, `Order ID`, & timestamp dari Worker API (tanpa OCR screenshot).
2. **Consent Card Lintas-Origin** (`allowed_peers`): card izin eksplisit sebelum `supplier_router_agent` menghubungi 3 origin supplier (`supplier-alpha`, `supplier-beta`, `supplier-gamma`), dengan tombol **`Izinkan & Cek 3 Supplier`** / **`Tolak`**.
3. **Tabel Perbandingan 3 Supplier (Live Quotes):**
   - Kolom: *Supplier Origin*, *Status Stok*, *Harga Wholesale/Rate*, *Estimasi Kecepatan*, *Keputusan Kode*.
   - Contoh baris placeholder lo-fi:
     - `supplier-alpha.pages.dev` — In Stock | Lebih mahal | ~1 menit (`Instant`)
     - `supplier-beta.pages.dev` — In Stock | Best Value (mis. Rp 71.000) | ~2 menit **`[★ TERPILIH]`**
     - `supplier-gamma.pages.dev` — **Out of Stock / Stale Quote** | Rp 70.000 | **`[DILEWATI — FALLBACK]`**
   - Catatan tenang saat *partial stockout*: *"Supplier Gamma sedang habis — otomatis dialihkan ke Supplier Beta tanpa biaya tambahan."*
   - Catatan kecil di bawah tabel: *"Dipilih oleh kode deterministik (bukan tebakan LLM)."*
4. **Konfirmasi Pembelian Fulfillment (Irreversible)** *atau* **Kartu Stockout Protection** (jika semua 3 supplier habis setelah bayar — lihat State #8 di Bagian 5):
   - *Happy path:* ringkasan supplier pemenang + tombol konfirmasi sebelum status ditandai terbeli (via modal konfirmasi / *bridge confirmation window* milik supplier pemenang).
   - *Total stockout pasca-bayar:* kartu amber *"Pembayaran Anda Aman — Stok Mendadak Habis"* dengan 3 tombol: **`Ganti ke Paket Setara`**, **`Refund Penuh ke QRIS`**, dan **`Cek Ulang 3 Supplier`**.
5. **Struk Verifikasi Web Crypto SHA-256 (`DONE` atau `REFUNDED`):**
   - Status besar: **`SELESAI (DONE)`** atau **`DI-REFUND (REFUNDED)`** + ringkasan waktu proses.
   - Detail pinned: `Order ID (#ORD)`, `Midtrans Transaction ID`, `Verified UID`, `Supplier Pemenang` *(atau alasan stockout refund)*, `Timestamp`, dan **Hash SHA-256** (truncated + tombol `Copy Hash` / `Lihat Detail JSON` / `Verifikasi Ulang`).

#### A7. Komponen Global — Collapsible Agent Drawer & AI Model Settings
- **Default:** **Terlipat** (berupa tombol di top bar / tab tipis di sisi kanan atau bawah layar) agar tampilan utama tetap bersih seperti toko top-up asli.
- **Saat Dibuka (Drawer):**
  - Riwayat percakapan singkat & log *tool call* (`website_*` calls, `/api/qris/*`, delegasi `payment_verifier` / `supplier_router_agent`).
  - Input teks manual + contoh *quick prompt* (contoh: *"Cek stok termurah untuk MLBB Weekly Pass"* atau *"Cek status pembayaran Midtrans #ORD-1042"*) — dipakai juga oleh power user & script *conformance*.
  - Akses cepat ke **`⚙ AI Model Settings`**: pilihan provider (Otari default `alibaba/qwen3.8-flash`, OpenRouter, **Custom OpenAI-Compatible Proxy / Ollama**), input Endpoint URL, Model ID, API Key, serta tombol `Save & Start` + catatan privasi *"API key LLM Anda hanya dikirim ke provider pilihan Anda — tidak ke backend toko maupun website supplier."*

---

### B. Template Ringkas — Supplier Agentic Website (`supplier-alpha / beta / gamma`)

Cukup **1 template lo-fi** yang dipakai ulang untuk ke-3 origin independen (berbeda nama, warna aksen di hi-fi, SLA, harga, dan ketersediaan stok):

1. **Header Supplier:** Nama supplier (`Alpha` / `Beta` / `Gamma`), badge origin (`*.pages.dev`), badge status **`Open Agentic Bridge Active`**.
2. **Ringkasan SLA & Katalog Wholesale Publik:** Tabel ringkas SKU, harga wholesale, stok (`In Stock` / `Low` / `Out of Stock`), dan estimasi waktu kirim (~1m / ~2m / dll.).
3. **Catatan Hak Akses Interoperabilitas:** Daftar aksi yang dibagikan lewat `bridge/`:
   - `read` (hidden iframe): cek stok & quote harga
   - `irreversible write` (hanya origin storefront): eksekusi pembelian wholesale
4. **Collapsible Agent Drawer + AI Model Settings** (pola seragam dengan Storefront agar lolos *conformance* per-site).
5. **Tampilan Pop-up / Dialog Konfirmasi Bridge (Shared Write):** Kotak dialog ringkas saat `supplier-beta` menerima permintaan beli dari Storefront (`Order ID`, `SKU`, `UID tujuan`, `Total`, tombol `Konfirmasi Beli` / `Batalkan`).

---

## 5. Daftar UI States & Edge Cases Wajib di Lo-Fi

UI/UX Designer (Friend 1) wajib membuat frame atau variasi lo-fi untuk **9 state** berikut:

- [ ] **1. Default / Zero-Key Demo Mode:** Halaman pertama dibuka tanpa API key; banner demo jelas, katalog & stepper siap diklik.
- [ ] **2. Validasi UID / Region Error:** Contoh input salah format (mis. Valorant tanpa `#Tag`, atau peringatan region lock berbeda) + auto-detect server Genshin.
- [ ] **3. Anti-Password Guardrail Triggered:** Tampilan peringatan tegas saat pengguna mengetik kata sandi/OTP di form atau di *Agent Drawer* (pesanan ditahan / input dibersihkan).
- [ ] **4. Midtrans QRIS Pending / Expired / Underpaid / Settled:**
  - *Pending:* QR code aktif + countdown + tombol Buka Simulator & Cek Status.
  - *Expired / Unpaid / Nominal Kurang:* `payment_verifier` menolak dengan alasan jelas + tombol buat ulang QRIS.
  - *Settled:* lanjut otomatis ke tahap routing supplier.
- [ ] **5. Visitor Consent Card (Cross-Origin):** Menampilkan daftar 3 origin supplier yang akan dihubungi, ringkasan teks permintaan (tanpa API key!), dan tombol Setujui / Tolak.
- [ ] **6. Irreversible Action Confirmation Modal:** Muncul sebelum aksi permanen (buat pesanan/request QRIS, konfirmasi pembelian fulfillment supplier, dan eksekusi refund).
- [ ] **7. Partial Stockout Fallback:** Menampilkan `Supplier Gamma` sebagai termurah namun **Out of Stock — Skipped**, sementara `Supplier Beta ★` otomatis terpilih tanpa biaya tambahan.
- [ ] **8. Total Stockout (Sebelum Bayar & Pasca-Bayar + Refund Receipt):**
  - *Sebelum bayar:* tombol checkout nonaktif + saran 1-klik paket alternatif.
  - *Pasca-bayar:* kartu amber **"Payment Safe — Stockout Protection"** berisi 3 tombol: `Ganti ke Paket Setara`, `Refund Penuh ke QRIS` (menghasilkan status **`REFUNDED`** + **Struk SHA-256 Refund**), dan `Cek Ulang 3 Supplier`.
- [ ] **9. Completed (`DONE`) + Web Crypto SHA-256 Receipt:** Layar akhir memuaskan yang menjadi *closing shot* video demo <2 menit.

---

## 6. Batasan Teknis & Syarat Wajib Conformance (`check_site.mjs`)

Elemen berikut **tidak boleh dihilangkan atau disembunyikan tanpa akses jelas** saat lanjut ke tahap hi-fi:

1. **Pengaturan LLM / BYOK (`⚙ AI Model Settings`)** harus tetap terlihat jelas dan mendukung input provider/URL/model/key (termasuk *custom proxy*).
2. **Antarmuka Agent Runtime (`Agent Drawer`)** harus tetap mudah diakses oleh pengunjung maupun script otomatis `conformance/check_site.mjs`.
3. **Visitor Consent Card** wajib tampil *sebelum* data apa pun dikirim ke 3 origin supplier lintas-domain.
4. **Konfirmasi Eksplisit untuk Aksi *Irreversible*** tidak boleh diganti menjadi *auto-confirm* diam-diam (termasuk konfirmasi order, pembelian supplier, dan refund).
5. **Label Jujur untuk Sandbox & Demo:** Semua elemen Midtrans Sandbox & Zero-Key Guided Walkthrough harus berlabel jelas sebagai simulasi/sandbox tanpa uang asli.
6. **Isolasi Kunci:** `MIDTRANS_SERVER_KEY` hanya ada di backend Worker; API key LLM pengunjung hanya dikirim dari browser ke provider LLM pilihan pengunjung.
7. **Tampilan Zero-Key:** Pengunjung tanpa API key tetap bisa melihat alur utama produk tanpa mentok di halaman kosong.

---

## 7. Out of Scope (Jangan Didesain di Lo-Fi)

- Halaman login / register / profil akun pembeli.
- Halaman admin terpisah `/reseller/` *(sudah digabung ke satu alur tunggal).*
- Form upload bukti transfer / OCR screenshot WhatsApp.
- Form pengumpulan username/password/OTP game (*via-login* dilarang di MVP).
- Transaksi Midtrans **Production** (uang sungguhan) — wajib **Sandbox** saja.
- Riwayat multi-transaksi kompleks atau grafik analitik penjualan.

---

## 8. Catatan Handoff ke UI/UX (Friend 1) & Ketergantungan Wawancara GR

- **Sudah siap dikerjakan sekarang di Lo-Fi:** Seluruh struktur halaman, grid layout, panel Midtrans Sandbox QRIS, stepper *Fulfillment Pipeline*, state Stockout Protection + Refund Receipt, modal konfirmasi, consent card, *Agent Drawer*, template supplier, dan ke-9 UI states di atas.
- **Data yang masih placeholder (akan diperbarui pasca wawancara Mom Test GR):**
  - Konfirmasi akhir **3 game terlaris** (sementara: MLBB, Valorant, Genshin Impact).
  - Daftar **nominal paket / pass** & aturan *bundle math* riil.
  - Kisaran **harga retail vs wholesale** autentik di tabel perbandingan supplier.
  - Contoh nyata **error validasi ID** & **alasan supplier termurah dilewati** (untuk naskah microcopy & state `Supplier Gamma`).
- **Sinkronisasi dengan Friend 3 (Videographer):** Pastikan area **Live Fulfillment Pipeline (Section A6)** memiliki komposisi visual yang padat dan mudah dibaca di layar 16:9 karena bagian tersebut adalah momen utama video demo <2 menit.
