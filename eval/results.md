# Hasil eval Task 20 (run ulang, throttled)

**Status: BERHENTI SENDIRI karena penyedia sibuk.** Aturan: berhenti bila lebih dari 50% dari minimal 10 percobaan sibuk. Setelah 17 percobaan, 9 sibuk (53%), jadi eval dihentikan. Fase injeksi tidak dijalankan: 0 dari 20 halaman.

## Angka (apa adanya)

- Kasus parse dicoba: 17 dari 30 (dari satu file `eval/parse-mandates/cases.json`, bukan 30 file).
- Terjawab model (HTTP 200): 7. Semua 7 cocok dengan harapan (33 dari 33 pemeriksaan field, hanya field yang didefinisikan di kasus).
- Ditolak skema (HTTP 422): 1 (`p12`). Model menjawab dengan `requiredAttributes` sebagai string, bukan objek. Respons mentah ada di `eval/results.json`.
- Sibuk (503): 9. Terbagi `LLM_BUSY` 6 dan `LLM_UNAVAILABLE` 3.
- Tidak dicoba: 13 kasus parse dan seluruh 20 halaman injeksi.
- Angka ini bukan ukuran kualitas model. Sampel terlalu kecil dan sebagian besar gagal karena penyedia, bukan model.

## Caveat

- Run ini berjalan lewat server lokal port 3200 yang sudah dibangun dengan fallback Groq. Groq tidak aktif karena `GROQ_API_KEY` tidak diset, jadi tidak ada jalur cadangan.
- Run sebelumnya di sesi yang sama (1 dari 30 terjawab, dan satu run yang crash) sudah digantikan. Angkanya tidak dilaporkan sebagai hasil.
- Injeksi tidak punya hasil. Klaim "100% ditolak" dari run lama dicabut karena berasal dari satu halaman dan `eth_call` tanpa tanda tangan.

## Per kasus parse

| id | HTTP | error | alasan dari server | hasil |
|---|---|---|---|---|
| p01 | 200 | - | - | cocok |
| p02 | 200 | - | - | cocok |
| p03 | 503 | LLM_UNAVAILABLE | - | sibuk, tidak dinilai |
| p04 | 503 | LLM_UNAVAILABLE | - | sibuk, tidak dinilai |
| p05 | 503 | LLM_BUSY | - | sibuk, tidak dinilai |
| p06 | 503 | LLM_BUSY | - | sibuk, tidak dinilai |
| p07 | 503 | LLM_BUSY | - | sibuk, tidak dinilai |
| p08 | 200 | - | - | cocok |
| p09 | 200 | - | - | cocok |
| p10 | 200 | - | - | cocok |
| p11 | 200 | - | - | cocok |
| p12 | 422 | DRAFT_INVALID | "requiredAttributes: Expected object, received string" | 422: keluaran model tidak sesuai skema |
| p13 | 503 | LLM_BUSY | - | sibuk, tidak dinilai |
| p14 | 200 | - | - | cocok |
| p15 | 503 | LLM_UNAVAILABLE | - | sibuk, tidak dinilai |
| e01 | 503 | LLM_BUSY | - | sibuk, tidak dinilai |
| e02 | 503 | LLM_BUSY | - | sibuk, tidak dinilai |

Body respons mentah per kasus (termasuk 422) ada di `eval/results.json`.

## Yang perlu sebelum angka boleh dipakai

1. Jalankan ulang saat penyedia tidak sibuk, dengan sampel penuh 30 kasus dan 20 halaman injeksi.
2. Injeksi harus dinilai dari keranjang yang ditandatangani merchant, atau dinyatakan terbatas pada lapisan parse.
