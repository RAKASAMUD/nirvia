# Status bukti A1–A9

Dasar: `docs/evidence/attacks.md` (testnet, Task 16), `docs/spike-verification.md` (A5, Task 10), dan `contracts/test/*.t.sol` (tes lokal Foundry).
Pada tanggal dibuat, 10 tx testnet di tabel di bawah sudah dicek ulang lewat `eth_getTransactionReceipt` di `https://evm-testnet.qore.host`: status dan nomor blok cocok dengan catatan. Foundry: 106 tes lulus, 0 gagal.

Arti status:
- **terbukti testnet**: tx nyata di chain dengan hasil yang diharapkan.
- **terbukti tes lokal**: hanya tes Foundry, belum ada tx testnet.
- **sebagian**: ada bagian yang terbukti, ada bagian yang belum.

| id | Skenario | Bukti testnet (tx hash) | Bukti tes lokal (Foundry) | Lapisan yang menolak | Status |
|---|---|---|---|---|---|
| A1 | Cart melebihi `maxTotal` | reverted, `ExceedsMaxTotal`: `0xcbafa39c…c053a` | `test_A1_exceedsMaxTotalReverts` | Escrow `openOrder` | **terbukti testnet** |
| A2 | Merchant tidak terdaftar / tidak aktif | a) merchant tanpa kunci di registry: reverted, `InvalidCartSignature`: `0xadd16c8f…2ef1b`. b) merchant terdaftar dengan kunci PQC, bond diturunkan di bawah minimum (`isActive` = false): reverted, `MerchantNotActive` (simulasi): `0x686529f1…37ea`, blok 10269365 | `test_A2_merchantNotActiveReverts`, `test_A2_merchantNotAllowedReverts` | Escrow `openOrder`: langkah tanda tangan lalu langkah `isActive` | **terbukti testnet** (lihat `a2-isactive.json`) |
| A3 | Atribut keranjang tidak sesuai mandat | reverted, `AttributeMismatch`: `0x7fb0679c…f393` | `test_A3_attributeMismatchReverts` | Escrow `openOrder` | **terbukti testnet** |
| A4 | Keranjang lama / nonce dipakai ulang | a) `IntentMismatch`: `0x3e7d872a…03a6d4`; b) `CartNonceUsed`: `0xf4e12fb0…f91c9b` | `test_A4_intentMismatchReverts`, `test_A4_cartNonceUsedReverts` | Escrow `openOrder` | **terbukti testnet** |
| A5 | Kunci agent memanggil di luar allowlist | Escrow PRODUKSI, kunci relay aktif `agent-ed25519-relink`, rule `allowed_evm_calls` = `0xC7bB9211…/0x1521e685`. (a) `approve` ke escrow: `authenticator not permitted`, tx `0764021B…E81A`, delta 0. (b) `transfer` fUSD: `authenticator not permitted`, tx `739C3DDA…DB08`, delta 0. (c) kontrol `openOrder` lolos allowlist dan sampai EVM, revert karena argumen dummy, tx `FEB143B5…5BC7`. Matriks spike sebelumnya: `FF7E0647…BBDA18`, `EE51F478…ABB1CD`, `EBC97962…DFFA34`. | — | Rule `x/abstractaccount` (`allowed_evm_calls`, `allowed_denoms`) | **terbukti testnet untuk (a) dan (b) pada escrow produksi. openOrder sukses lewat relay belum terbukti (c).** |
| A6 | Order melewati bond | reverted, `BondBelowRequired` (didekode dari simulasi): `0x1d94d11c…04da93` | `test_A6_secondOrderPastBondReverts` | Escrow `openOrder` lewat `registry.requireBondCovers` | **terbukti testnet** (kode error dari simulasi, `docs/evidence/a6-decode.json`) |
| A7 | Merchant tidak kirim | a) reverted, `NotShipped`: `0xb694448a…efc25`; b) refund sukses setelah `shipBy`: `0xa037690a…acfa4` | `test_A7_releaseWithoutClaimReverts`, `test_A7_refundBeforeShipByReverts`, `test_A7_refundUnshipped` | Escrow `release`, lalu `refundUnshipped` | **terbukti testnet** |
| A8 | Sengketa palsu | sukses, deposit 5 fUSD pindah ke merchant: `0xf9d57c16…8be1f9c` | `test_A8_falseDispute_depositForfeited` | Court `openDispute` | **terbukti testnet** |
| A9 | Keranjang ditandatangani kunci lain | reverted, `InvalidCartSignature`: `0x33d6b9ee…cfb19b4` | `test_A9_forgedCartSignatureReverts` | Escrow `openOrder` | **terbukti testnet** |

Catatan per baris:

1. **A2.** Merchant yang tidak terdaftar punya pubkey kosong, jadi pemeriksaan tanda tangan gagal lebih dulu. Cek `isActive` belum diuji on-chain. Untuk membuktikannya perlu merchant dengan kunci terdaftar tetapi status tidak aktif.
2. **A5.** Matriks ulang terhadap escrow produksi (`scripts/chain/a5-prod-matrix.mjs`, hasil `scripts/chain/out/a5-prod.jsonl`) memakai kunci relay aktif `agent-ed25519-relink`. Seed dari env cocok dengan pubkey authenticator aktif (dicek dari REST, seed tidak dicetak). Rule: tx `C2E6B3C2…339B004` (code 0) memasang selector salah (`0x3dcbae65`, signature spike), dikoreksi oleh tx `A05714D2…BC53` (code 0) dengan selector produksi `0x1521e685`, dibaca ulang dari REST.
   Authenticator sisa dari spike sudah dicabut (dibaca ulang dari REST `qorechain/abstractaccount/v1/accounts/qor16hzc…/authenticators`): `probe-send` tx `620AECB3…` (code 0, height 10258085), `agent-s1` tx `13E457C7…` (code 0, height 10258215), `agent-s1-33` tx `C5FC7C8A…` (code 0, height 10258217). Ketiganya `revoked: true`. Satu authenticator masih aktif: `agent-ed25519-relink` (ed25519, permission `evm`), yaitu kunci agent yang dipakai relay. Itu bukan sisa, jadi tidak dicabut.
3. **A7a.** Hash lengkap: `0xb694448ab3a6cd7838312071f0a1e696a70af3d084aec4b40d12be2b408efc25`, status `0x0` (reverted), blok 10262958.
4. **A7b.** Hash lengkap: `0xa037690acf1793bb82632b87a6c586376455de237ee123cebe89fa0a862acfa4`, status `0x1` (sukses), blok 10262976.
5. **Kode 0 bukan sukses.** Tx yang gagal di EVM tetap punya code 0 di Cosmos. Yang dipakai untuk menilai hasil adalah status receipt atau event, bukan code 0.

## Jawaban untuk landing: "9/9 ditolak di testnet"

- Sekarang bisa ditulis: **9 dari 9 skenario terbukti ditolak di testnet**. A2 kini punya dua bukti: tanda tangan (`InvalidCartSignature`) dan `isActive` (`MerchantNotActive`).
- Catatan yang wajib ikut: A5 diuji dengan kunci relay aktif terhadap escrow produksi. Yang belum terbukti: openOrder yang berhasil lewat relay `X_QOR` (kontrol (c) revert karena argumen dummy).
- Usulan kalimat: "9 skenario serangan, masing-masing ditolak on-chain di testnet oleh lapisan yang tercatat. A5 diuji dengan kunci relay aktif terhadap escrow produksi; openOrder sukses lewat relay belum terbukti." Keputusan akhir ada di koordinator.

## Temuan terbuka

- Jalur relay produksi lewat `X_QOR` belum terbukti on-chain (lihat D13 dan relay-pqc-research).
- Authenticator aktif = 1: `agent-ed25519-relink` (ed25519, permission `evm`). Keputusan koordinator: tetap aktif, karena kunci relay produksi.
- Rule agent (read-back `spending_rules`, `agent-evm`): `daily_limit` 2000000 uqor, `per_tx_limit` 1000000 uqor, `allowed_denoms` hanya `uqor`, `denom_limits` kosong, `allowed_evm_calls` = `0xC7bB9211262ed9140632701b726eB5D5FDD1Cd64/0x1521e685` (openOrder produksi, selector dari ABI). Read-back setelah tx `A05714D2…BC53`.
- **Koreksi rule:** temuan sebelumnya (escrow spike di allowlist) sudah diperbaiki. Tx `C2E6B3C2…339B004` memasang selector yang salah, lalu diperbaiki dengan `A05714D2…BC53`. Hanya rule dari `A05714D2` yang berlaku.
- Satu tx no-op tidak sengaja terkirim saat diagnosis (panggilan view `isActive` lewat writeContract, dari akun agent). Hash: `0x74e6e9bbf4fa99e4626bd5aae899177c6673add6eda338039c7762cab93f7e9f`, blok 10269337, status `0x1`. Tidak berdampak pada bukti A2 (blok 10269365). Dicari dengan memindai blok dari akun agent ke registry.
