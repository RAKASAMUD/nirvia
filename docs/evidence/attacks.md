# Bukti serangan A1–A9 di testnet (Task 16)

Chain `qorechain-diana`, EVM chain ID 9800. Kontrak dari deploy Task 16 (`deployments/qorechain-diana.json`):
Registry `0x2F4f3950f43F3e0ce6ad96e3A1217407EC52238E`, Escrow `0xC7bB9211262ed9140632701b726eB5D5FDD1Cd64`, Court `0xcE9ba2d950d0F25270BF08A8484E568fF5cC6062`. Token fUSD resmi `0x97143B771D34ddb9130b807b135Ae675A5a963CA` (6 desimal).

Parameter: `minBond` 100 fUSD, `k` 1, `deposit` 5 fUSD, denda merchant 20 fUSD (D1, D2). `disputeWindow` 120 detik, `returnWindow` 600 detik (demo, D3). `withdrawDelay` 120 detik (nilai on-chain, dibaca dari `NirviaRegistry.withdrawDelay()` di testnet `qorechain-diana`, pembacaan terakhir pada pemeriksaan parameter README).

## Jalur yang dipakai

- **A1–A4, A6, A7, A8, A9 (kontrak Escrow dan Court):** dikirim oleh akun EOA `AGENTEOA` sebagai agent. Kontrak memeriksa `msg.sender == mandat.agent`, jadi peran agent di sini adalah EOA biasa. Alasan: uji ini membuktikan **pemeriksaan kontrak**, dan itu tidak bergantung pada jalur pengirim. Jalur produksi (agent lewat `x/abstractaccount`) belum diuji on-chain untuk skenario ini (lihat "Catatan").
- **A5 (rule x/abstractaccount):** tidak dijalankan ulang. Bukti ada di Task 10 (`docs/spike-verification.md`, matriks setelah perbaikan rule).
- **Tx gagal:** dikirim dengan gas eksplisit, jadi tetap punya hash dan status `reverted`. Alasan revert dibaca dari simulasi sebelum kirim.

## Tabel

| # | Serangan | Lapisan yang menolak | Hasil on-chain | Status | Tx hash | Blok |
|---|---|---|---|---|---|---|
| A1 | Cart melebihi `maxTotal` mandat (30 > 20) | Escrow `openOrder` | `ExceedsMaxTotal` | reverted | `0xcbafa39c3e48cc99bc3d945565624dc419b86a2cb2a382eafd161746a14c053a` | 10262942 |
| A2 | Merchant tidak terdaftar di registry | Escrow `openOrder`, **pemeriksaan tanda tangan keranjang** | `InvalidCartSignature` (lihat catatan 1) | reverted | `0xadd16c8f3af74890ced17b0e99d752fd15c22e7acc83eac32887b8b279e2ef1b` | 10262944 |
| A3 | Atribut keranjang berbeda dari mandat (size L vs M) | Escrow `openOrder` | `AttributeMismatch` | reverted | `0x7fb0679c9bcf8fec5e502b72dc9e37e467cbe6501ce79e972544a29270f7f393` | 10262946 |
| A4a | Keranjang lama dipakai untuk mandat lain | Escrow `openOrder` | `IntentMismatch` | reverted | `0x3e7d872a956d6647b38cdb5367b229429c7f5fa05daa2ecf9182f0ff5103a6d4` | 10262948 |
| A4b | Nonce keranjang dipakai ulang dengan mandat baru | Escrow `openOrder` | `CartNonceUsed` | reverted | `0xf4e12fb07d9c20f8e473c23b80d1f84f30462cae66e1bb7ea12e39b049f91c9b` | 10262950 |
| A5 | Kunci agent memanggil kontrak di luar allowlist | x/abstractaccount (`allowed_evm_calls`, `allowed_denoms`) | Dari Task 10: `authenticator not permitted for this action`, code 0, saldo tidak berubah | (lihat Task 10) | Lihat `docs/spike-verification.md` | — |
| A6 | Order melewati bond (outstanding 40 + 70 = 110 > 100) | Escrow `openOrder` cek bond (`registry.requireBondCovers`) | `BondBelowRequired` (didekode dari simulasi, lihat catatan 2) | reverted | `0x1d94d11cfb3326e2721f1a9d28bfaf0374b85a90ce34afce3b20c256c504da93` | 10262952 |
| A7 | Merchant tidak kirim, lalu minta dana | Escrow `release` (`NotShipped`) lalu `refundUnshipped` | a) `NotShipped`; b) refund 20 fUSD ke pembeli setelah `shipBy` | a) reverted; b) sukses | a) `0xb694448ab3a6cd7838312071f0a1e696a70af3d084aec4b40d12be2b408efc25`; b) `0xa037690acf1793bb82632b87a6c586376455de237ee123cebe89fa0a862acfa4` | a) 10262958; b) 10262976 |
| A8 | Sengketa palsu padahal kirim tepat waktu | Court `openDispute` | Sengketa ditolak, deposit 5 fUSD pindah ke merchant (D2) | sukses | `0xf9d57c16ff0178481b1c58ef74a021e75e7184f4ce74fa05d79a4692f8be1f9c` | 10262980 |
| A9 | Keranjang "dari merchant" ditandatangani kunci lain | Escrow `openOrder` (`InvalidCartSignature`) | `InvalidCartSignature` | reverted | `0x33d6b9eec91d9ad0381677588d9743ce5e96de747c1ce73491ef6ca80cfb19b4` | 10262954 |

Transaksi pendukung: approve bond pembeli `0x2617952d61d1e4354e6eaff28f5ac1e4a0722ec11d6daf7be356f7e1e3c2c6b1` (blok 10262936), approve deposit court `0x27c19053e3173e126537ca37b77fe6a669fc1b8f34e9a72668393e45b47e69a3` (blok 10262938), order sukses baseline B1 `0xd406b92115a244e1eb40bc482442796184e30774559a13a5b590afe4506df2c8` (blok 10262940, total 40 fUSD), order O2 untuk A7 `0x6299d35ce982ed8df4e4f3e14881678397c39aa12bd3792e61c7d2d19efb68ee` (blok 10262956), klaim kirim merchant `0xc5c8135f9c9f1e19b86b0713d0ef776bd93fe607f39dd0a8264b931040672097` (blok 10262978).

Deploy: registry `0x307aa5741d0024b006184e01989b9e418c9ce2f828012a19a15ad6bf0796089e`, escrow `0x6faff07706bc82e1088305b0f2d51de58faf54b80a1b6402b8507046a119de8f`, court `0x8dffe55b2edb28b680ebc8f4ee0de4c829011da70f1105cd1b8b0fafff0fbcf3` (blok 10260422, status success).

Pendaftaran: merchant `0x54141160a7913fa98a9b4ebb4c98c4c4803a237d4bcaee373f3521374cc3449e`, agen EOA `0x425a8a1ec5066c4f2fa5228b5ea17a6a25a1fe172f51aca78b0e82f24be99a08` (keduanya status success, bukti kepemilikan PQC lolos on-chain).

## Catatan

1. **A2 tidak mencapai `MerchantNotActive`.** Merchant yang tidak terdaftar punya pubkey kosong di registry, jadi pemeriksaan tanda tangan keranjang (langkah 7 di `openOrder`) gagal lebih dulu. Itu sebabnya hasilnya `InvalidCartSignature`, bukan `MerchantNotActive` seperti di rencana. Pemeriksaan `isActive` (langkah 8) tetap ada sebagai lapisan kedua, tapi belum diuji sendiri di testnet. Uji terpisah perlu merchant yang punya kunci terdaftar tetapi status tidak aktif. Belum dibuat.
2. **A6 dibaca lewat simulasi terpisah.** Error `BondBelowRequired` dari Registry tidak ada di ABI Escrow, jadi tidak terdekode saat tx dikirim. Simulasi ulang dengan mandat dan keranjang baru (tanpa tx, `docs/evidence/a6-decode.json`) menghasilkan `BondBelowRequired`, selector `0xdb4a263a`.
3. **Batas EVM window (T3-a).** Setiap akun perlu EVM window terbuka sebelum tx EVM. Window dibuat sempit: merchant dan agen 1800 blok dengan 12 tx, pembeli 1800 blok dengan 12 tx, batas nilai 5 QOR.
4. **Jalur produksi belum diuji on-chain.** Relay sukses (agent `X_QOR` lewat `x/abstractaccount`) butuh agent itu terdaftar di registry. Pendaftaran perlu `approve` dan `registerAgent` dari akun abstrak, dan aturan agent saat ini hanya mengizinkan `openOrder` di escrow. Mengubah aturan itu adalah keputusan yang perlu koordinator. Belum diubah.
5. **Akun uji (merchant, pembeli, agen EOA, merchant2)** kuncinya ada di `.env.local` dan tidak pernah dicetak. Alamat dan tx hash saja yang tercatat di sini.
