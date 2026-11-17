# Verifikasi celah spike (Task 0)

Chain: `qorechain-diana`, EVM chain ID 9800. RPC `https://rpc-testnet.qore.host`, REST `https://api-testnet.qore.host`, EVM `https://evm-testnet.qore.host`. Explorer `https://explore.qore.network/tx/<HASH>`.

Semua tx di bawah dicek di chain (code, status receipt). Skrip ada di `scripts/chain/verify/`. Nilai secret tidak pernah dicetak.

## Tabel hasil

| # | Cek | Hasil | Bukti (tx hash / output) | Keputusan |
|---|---|---|---|---|
| 1 | ABI `pqcKeyStatus` (0x…0a02) | **Lulus.** Return tetap berbentuk tuple 4 field, bisa di-decode typed. | Docs `developer-guide/evm-precompiles.md`: `pqcKeyStatus(address) returns (bool registered, uint8 algorithmId, bytes pubkey, bool possessionProven)`. Akun tanpa kunci mengembalikan `false, 0, 0x, false`. Panjang minimal 96 byte (menurut docs). | **Task 4 harus memakai 4 field.** Mock di `Registry.t.sol` pada plan (`mockKeyStatus(possessionProven, PK)`) salah bentuk: harus `(registered, algorithmId, pubkey, possessionProven)`. Cek `possessionProven`, bukan `registered` saja. |
| 2 | Agent `MsgExecuteEVM` tanpa EVM window | **Lulus.** Window owner ditutup, agent (yang memang tidak punya window) tetap bisa eksekusi. | Tutup window owner: `4FACEE61CAC6F2DB9CCB816E84C9D3F3ED6FB9A01B25DD64F7441DAD98690A47` (code 0). Window owner setelah tutup: `found=false, live=false`. Agent `MsgExecuteEVM` approve(ESCROW, 0): `233383E4ABD00925A9BC85B97205E72A3A5C78EECB36AE7ACAB7F8C82E99C240` (code 0, gas 516.455, tanpa event `abstractaccount_execution_failed`). | D17 tidak diperlukan. Klaim "agent tanpa window" boleh dipakai. |
| 3 | Approve oleh pembeli (root key), bukan agent (A-6) | **Lulus sebagian.** Approve root berhasil dan set allowance. Pengukuran `spent` agent belum bisa dilakukan. | Approve root: `0x14a7b90892c248f921361cc0350ca76a38b362ed3d1aa16b55b6adb4f387ce79` (status success, allowance 0 → 1.000.000). Buka window owner dulu: `C3076F0F2787626B80525FAAA12345368DC3F2178C88839837C3E8F788B7921` (code 0). | Lihat temuan T3-a dan T3-b di bawah. |
| 4 | Kode numerik error limit | **Lulus.** Kode daily/per-tx limit = **5**. | `qorechain-core` `x/abstractaccount/types/errors.go`: `ErrSpendingLimitExceeded = Register(ModuleName, 5, "spending limit exceeded")`. `ErrPermissionDenied` = 10 (sesuai S1). `ErrAuthenticatorReplay` = 11. | Angka 5 sesuai PRD. Kode 5 dipakai untuk per-tx dan daily. Bedanya ada di teks log. |
| 5 | Decode revert custom error lewat `eth_call` | **Lulus.** RPC mengembalikan data revert, dan viem bisa mendekodenya. | `eth_call` openOrder dengan cart yang diubah satu byte: pesan RPC generik (`Execution reverted for an unknown reason`), tetapi field `data` = `0x0f9b5aa2`, didekode viem menjadi `PqcInvalidSignature`. | Catatan S4 ("data revert tidak terbaca") tidak berlaku untuk jalur `eth_call` viem. Pesan error di UI tetap harus memakai dekode ini. |
| 6 | Alamat penuh fUSD + `MsgConvertCoin` | **Lulus.** Saldo ERC-20 fUSD terbaca di EVM. | Alamat dari `docs/dashboard/faucet.md`: `0x97143B771D34ddb9130b807b135Ae675A5a963CA` (6 desimal). Denom bank: `erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA`. `MsgConvertCoin` 1 fUSD: `C54FCAB653473C2310713CE4CBD454337385DC1EC8D6218AFF0211B001C900DD` (code 0, gas 449.777). `balanceOf`: 0 → 1.000.000. | Pakai alamat ini untuk `NEXT_PUBLIC_FUSD` dan token produksi. Mock `0x81002be9…495B3e` yang dipakai spike bukan fUSD resmi. |
| 7 | SDK QoreSeal (seal ke tiga penerima) | **Lulus.** API tercatat. | Paket `@qorechain/qoreseal` 0.1.0 (diunduh untuk dibaca, tidak dijalankan). `seal({chainId, purpose, recipients[], plaintext, mode?})`. `recipients` berisi `{mlkemPublicKey, x25519PublicKey?}`, maksimal `MAX_RECIPIENTS = 1024`. Kartu penerima ditandatangani dengan `signRecipientCard` / `verifyRecipientCard`. | D19 tidak diperlukan. Catatan: paket ini memakai `@qorechain/qoresign` 0.1.0, sedangkan plan memakai 0.2.0. **Keputusan (jawaban koordinator):** pakai `@qorechain/qoresign` **0.1.0** sebagai versi tunggal (exact). S2 diuji ulang dengan 0.1.0 di salinan (`spikes/S2` tidak diubah): keygen, sign, verify, dan cek negatif lulus. Ukuran sama: pubkey 2592 B, secret 4896 B, sig 4627 B. Satu-satunya console error adalah favicon 404. |
| 8 | 404 di halaman S2 | **Lulus.** Satu-satunya 404 adalah `/favicon.ico`. | Cek read-only di Chromium headless (tanpa mengubah `spikes/**`). `notFound: [/favicon.ico]`. | Tambahkan `public/favicon.ico` di Task 14. |

## Temuan

**T3-a. Akun pembeli butuh EVM window untuk transaksi EVM apa pun.** Setelah window owner ditutup (langkah 2), approve root ditolak dengan `no open EVM authorisation window`. Docs (`developer-guide/evm-development.md`) juga menyatakan: transaksi EVM diterima hanya kalau pengirim punya kunci PQC terdaftar dan window yang masih hidup. Agent sendiri tidak butuh window (langkah 2). **Dampak desain:** di alur A-6, pembeli harus membuka window sebelum approve. UI pembeli harus menampilkan langkah ini, dan README harus menyebutkannya. Ini tidak mengubah klaim "approve tidak memakan limit agent", karena approve root bukan eksekusi authenticator.

**T3-b. Pengukuran `spent` agent belum bisa dilakukan lewat REST.** Endpoint `spending_rules` tidak menampilkan `spent`. `spending_usage`, `spent`, dan `spending_status` mengembalikan `code 12, Not Implemented`. `spent` hanya muncul di teks error limit (S3 F2: `spent 3000001, remaining 1999999, attempted 3000000`). Docs menyatakan limit dihitung per eksekusi yang diotorisasi, dan approve root tidak lewat authenticator. Jadi klaim "approve root tidak memakan limit agent" didukung docs, tetapi belum diukur langsung. **Yang belum dibuktikan:** `openOrder` menambah tepat `total` pada limit. Spike `openOrder` menarik `total` dari `msg.sender` (agent), bukan dari pembeli (K7). Jadi uji ini tidak bisa mewakili desain produksi (A-6). Pengukuran ini dilakukan ulang di Task 5 dan Task 10 dengan kontrak produksi.

**T5-a. Nama error di RPC sering generik, tetapi data-nya ada.** Pesan `Execution reverted for an unknown reason` berasal dari node. Data hex tetap dikirim dan bisa didekode. Yang belum dicek: apakah jalur tx (bukan `eth_call`) juga mengirim data yang sama. Tes Foundry tetap jadi bukti nama error (`vm.expectRevert(X.selector)`).

**T1-a. Panjang return `pqcKeyStatus` tidak tetap.** Pubkey ML-DSA-87 panjangnya 2.592 byte, jadi panjang return bergantung pada akun. Decoder typed (`abi.decode` dengan 4 tipe) menangani ini. Pemeriksaan panjang minimal tetap wajib (R4).

## Keputusan yang dipakai dari jawaban koordinator (D1, D2, D3, D11)

- D1: `minBond` = 100 fUSD (merchant dan agent). `k` = 1. Deposit sengketa = 5 fUSD. Denda tetap merchant = 20 fUSD. Disimpan sebagai parameter konstruktor/immutable.
- D2: tanpa treasury. Denda merchant → pembeli. Potongan bond agent → pembeli (sebesar kerugian). Deposit sengketa hangus (A8) → merchant. Deposit sah dikembalikan ke pembeli.
- D3: `returnWindow` = parameter konstruktor. Produksi 7 hari. Demo testnet 10 menit. Dicatat di README.
- D11: kalau waktu mepet, urutan pemangkasan: (1) Task 18 tracking kurir, (2) jumlah sampel eval Task 20, (3) Task 7 retur disederhanakan. Belum ada yang dipotong.

## Yang belum dicek

- Gas `openOrder` produksi dan pengukuran `spent` (lihat T3-b). Dicek di Task 5, 16, 19. Keputusan koordinator: ukur di Task 5/10 dengan approve dari PEMBELI. Kalau REST tetap tidak punya field `spent`, buktikan lewat perilaku: tx berikutnya yang melewati limit harus ditolak dengan code 5. Angka tidak dipakai.
- Jendela EVM pembeli (T3-a): keputusan koordinator, sesempit mungkin. Target hanya kontrak fUSD, nilai 0, durasi pendek, maks 1 tx, lalu ditutup atau kedaluwarsa. Ditampilkan jelas di UI dan dicatat di README (Task 14, 21).
- `qorechain-core` `x/abstractaccount` hanya dibaca dari `errors.go`. Sumber lain tidak dibaca.
- Kompatibilitas `@qorechain/qoresign` 0.2.0 dengan `@qorechain/qoreseal` 0.1.0 (lihat tabel baris 7).
