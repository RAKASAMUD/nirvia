# Nirvia UI spec (disetujui user 18 Nov 2026)

Referensi visual: `docs/screenshots/landing-design/` → `desktop-1440.png`, `mobile-390.png`, `app-buyer-mandate.png`, `app-merchant-dashboard.png`, `app-order-dispute.png`. Ikuti PNG ini. Kalau spec dan PNG beda, PNG yang menang; kalau ragu, tanya.

## Token warna (60-30-10, latar terang)
| Token | Hex | Pakai |
|---|---|---|
| bg | `#EDEFF0` | 60% latar halaman |
| surface | `#FFFFFF` | kartu putih |
| ink | `#191B1C` | teks utama |
| ink-dim | `#383B3D` | teks sekunder |
| ink-faint | `#595F61` | teks paling redup (jangan lebih terang dari ini) |
| line | `#D5DADC` | garis halus |
| green | `#1C6230` | 30% brand: kartu uang, langkah aktif, judul aksen |
| green-2 | `#2B8946` | status OK |
| lime | `#C2DC65` | 30% pendukung: kartu terang, putusan |
| lime-soft | `#EFFDCC` | teks di atas hijau tua |
| green-deep | `#0D3A1A` | section penutup bertekstur |
| (tanpa oranye di halaman app) | — | Tombol utama dan aksen memakai hijau. Landing tidak disentuh. |
| warn-text | `#843C0D` / `#B75516` | teks peringatan |

Latar halaman: `#EDEFF0` + 3 radial gradient (lime `#C2DC6599` kanan-atas, mint `#9CFBAE66` kiri-tengah, peach `#FDDAC980` bawah).

## Stroke
- Kotak berwarna (bukan putih): stroke putih 3px.
- Kotak putih: stroke `#1C6230` 2px.

## Font (Google Fonts via next/font)
- **Syne**: judul (700–800) dan isi (400–600).
- **Jersey 10**: teks sekunder (eyebrow, label, meta, alamat/hash) DAN semua teks berwarna hijau. Ukuran ±1,4× ukuran Syne setara.
- **Poppins**: angka uang besar (25.00, 100.00, 44.00, 18.00 fUSD) + unit "fUSD" di sebelahnya.
- Pengecualian: kata "first." di hero pakai Syne 800 sama dengan "HOLD".

## Aset
- `public/images/hero.png`: hero (1376×768, object-fit cover).
- `public/images/grain.png`: tekstur grain hijau. Dipakai: section penutup landing (overlay `#0D3A1A80`) dan kartu hijau (lapisan: `#1C6230` → grain → `#1C6230A6`).

## Hero landing
- "HOLD" (Syne 800, ~196px desktop) baris 1; "first." baris 2, mulai tepat di bawah huruf L (offset = lebar teks "HO").
- "first." berada DI BELAKANG peti kaca: render potongan gambar hero area peti (pada kanvas 1440×900: x 820, y 190, w 610, h 540) sebagai layer di atas teks dengan opacity 0.62. "HOLD" tetap di depan.
- Mobile: tanpa efek tumpuk; gambar di atas, teks di bawah.

## Pola app
- Header app (setelah login): logo kiri, pil wallet kanan. Tanpa tab navigasi: buyer dan merchant adalah dua akun berbeda. Landing memakai header ngambang sendiri.
- Info sekunder: ikon ⓘ → popup kecil (putih, stroke hijau). Detail teknis (nonce, alamat, hash, tx, model LLM) → dropdown "Technical details" tertutup default.
- **Buyer = chat** ("Buyer Agent Chat"): kotak langkah kecil di kiri ("STEP a OF 5", progress bar, bisa diciutkan; di mobile jadi pil di atas). Aksi (kunci, mandat, approve, permintaan keranjang, terima) hanya lewat kartu di chat. Chat tidak pernah memicu tanda tangan, tx, atau perubahan mandat. Tombol pertanyaan cepat berisi jawaban tetap tanpa LLM.
- **Merchant = sidebar**: Orders, Cart requests (antrean permintaan buyer, merchant klik Sign cart), Sign a cart (cadangan manual), Store & bond. Di bawah sidebar: profil dan Log out. Orders dikelompokkan: Ship now, Needs attention, In progress, Done.
- **Order (status-driven)**: satu kalimat status dan satu kartu aksi per keadaan. Sengketa hanya ditawarkan saat ship-by lewat atau klaim kirim terlambat. Linimasa hanya tahap yang sudah terjadi plus satu tahap berikutnya. Aturan dilipat ("See the rules"). Teks hasil sengketa mengikuti kode, tidak diubah.

## Aturan data
- Semua angka, alamat, tx hash, status di mockup adalah CONTOH. Implementasi wajib ambil dari chain / state nyata.
- Teks hasil sengketa (refund/denda/deposit) harus dicocokkan dengan kode NirviaCourt sebelum ditulis; jangan klaim yang tidak ada di kontrak.
- Kontras: semua teks lulus WCAG AA 4.5:1 (teks besar 3:1). Cek grayscale.
