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

## Task 10: A5 merah (temuan keamanan, belum diubah)

**Tx A5:** `B417445E7E67537F40F5D1A67FC1EED3AFAD92232E0A2AF1EBC5B882D207FC9F`, tinggi blok `10257444`, `code 0`, gas 434.494. Agent (ed25519, authenticator `agent-ed25519`) mengirim `MsgExecuteEVM` berisi `transfer(owner, 1)` pada token fUSD `0x81002be9…`. Method `transfer` (`0xa9059cbb`) tidak ada di `allowed_evm_calls`.

**Bukti saldo (read-only, `scripts/chain/verify/a5-evidence.mjs`):**

| Akun | Sebelum (blok 10257443) | Sesudah (blok 10257444) | Delta |
|---|---|---|---|
| Agent `0xd5c58fe4…` | 49.999.999 | 49.999.998 | −1 unit |
| Owner | 190.000.001 | 190.000.002 | +1 unit |

Saldo berpindah. `eth_getLogs` untuk token di blok itu kosong, jadi bukti utama adalah saldo, bukan log Transfer.

**Koreksi klaim awal:** saya sebelumnya menulis "execution-ok" hanya dari aturan skrip (code 0 dan tidak ada event `abstractaccount_execution_failed`). Saya tidak memeriksa saldo. REST untuk tx ini hanya berisi `pqc_verify`, `pqc_hybrid_verify`, `ai_anomaly_check`, `coin_spent`, `coin_received`, `transfer` (biaya), `message`, dan `tx`. Tidak ada event EVM dan tidak ada event `abstractaccount`. Sumber "execution-ok" adalah skrip, bukan bukti on-chain.

**Snapshot rule sebelum setup** (REST mentah, `scripts/chain/out/rules-before-a5-setup.json`):
`agent-evm`, `per_tx 1.000.000 uqor`, `daily 2.000.000 uqor`, `denom erc20/0x81002be9…` `per_tx 3.000.000`, `daily 5.000.000`, `allowed_evm_calls = [0x5c817A22…/0x3dcbae65 (openOrder spike), 0x81002be9…/0x095ea7b3 (approve)]`, `authenticator_rules = []`.

**Snapshot authenticator** (`scripts/chain/out/authenticators-before-setup.json`): `agent-ed25519` (ed25519, permission `evm`, expiry `1795520988`, `has_spend_rule: false`, tidak revoke). Ada juga `agent-s1` dan `agent-s1-33` (secp256k1, permission `evm`, tidak revoke) dan `probe-send` (ed25519, permission **`send`**, tidak revoke). Authenticator sisa dari S1 ini masih hidup dan harus dicabut sebelum uji akhir.

**Matriks A5 (setelah setup-agent, rule masih punya `erc20/fUSD` di `allowed_denoms`):**

| Kasus | Tx | Outcome | Event / alasan | Delta saldo (agent, owner) |
|---|---|---|---|---|
| (a) selector di luar allowlist pada ESCROW (`approve`) | `A917D374FB3862C396C2B3A428BD1B86429A67B91F71DEB820E1E380CCDE2733` | `execution-failed` (code 0) | `authenticator not permitted for this action` | 0, 0 |
| (b) `transfer` fUSD pada TOKEN | `575E0FCA7B76F0980394062AFB2124A9E5D27AAB05D484698C91EB6C5579DB80` | `execution-ok` | tidak ada event kegagalan | −1, +1 |
| (c) kontrol: `openOrder` ESCROW (di-allow), argumen dummy | `009394D77B58B04C54443DE0A92121342A53BDECEF2A3B5A12E50B5253C816BF` | `execution-failed` (code 0) | `execution reverted: evm transaction execution failed` (sampai EVM) | 0, 0 |

**Akar masalah (bukan bug chain):** pesan error (a) menyatakan bahwa kunci yang tertaut dengan spending rule boleh memanggil kontrak hanya jika call ada di `allowed_evm_calls`, *atau* token tercantum sebagai `erc20/<addr>` untuk transfer atau approval. `erc20/fUSD` ada di `allowed_denoms` (terbawa dari S1), jadi transfer fUSD lolos. `allowed_evm_calls` tidak pernah menjadi gerbang untuk fUSD. Koreksi: klaim awal "allowlist tidak ditegakkan" salah, dan hasil A5 pra-setup (`B417445E…`) juga dijelaskan oleh config ini.

**Dampak sebelum perbaikan:** agent yang kuncinya bocor bisa memindahkan fUSD milik agent sendiri sampai `denom_limits` (5 fUSD/hari). Dana pembeli tidak di akun agent (escrow menarik dari pembeli), jadi dampaknya terbatas pada saldo agent.

**Keputusan koordinator (disetujui):** hapus `erc20/<fUSD>` dan `denom_limits`-nya dari `allowed_denoms`. Sisakan `uqor` dan `allowed_evm_calls` = `openOrder` escrow. Tidak ada fungsi produksi yang hilang, karena agent tidak memindahkan fUSD (escrow menarik dari pembeli). Hasil yang ditargetkan: (b) `execution-failed` dengan delta 0, (a) tetap gagal, (c) tetap sampai EVM.

**Matriks A5 ulang (setelah rule diperbaiki: `allowed_denoms` = `uqor` saja, `denom_limits` kosong, `allowed_evm_calls` = openOrder escrow; tx setup `916C9B7DA38A55024589E2FB3A71A655F1DEBFE38E463080DED9FF30D2468A49`):**

| Kasus | Tx | Outcome | Event / alasan | Delta saldo (agent, owner) |
|---|---|---|---|---|
| (a) selector di luar allowlist pada ESCROW | `FF7E06474A0739CF38DD70A7E77C8D54E7C9E678171C46E8410E6DA431BBDA18` | `execution-failed` (code 0) | `authenticator not permitted for this action` | 0, 0 |
| (b) `transfer` fUSD pada TOKEN | `EE51F47845369A600A34FAB5C12A084198E4D385A06F8535C7A7C1AEC7ABB1CD` | `execution-failed` (code 0) | `authenticator not permitted for this action` | 0, 0 |
| (c) kontrol: `openOrder` ESCROW | `EBC97962A819FA61399D75A2EBC6CE6C7DF3B1AEF486A83DA2A60CF4C5DFFA34` | `execution-failed` (code 0) | `execution reverted: evm transaction execution failed` (sampai EVM) | 0, 0 |

Target tercapai: (a) dan (b) gagal tanpa perpindahan saldo, (c) sampai EVM.

**Catatan untuk desain:**
- Code 0 tidak berarti sukses. Relayer (Task 11) wajib memeriksa outcome dan event eksekusi, dan delta saldo bila relevan.
- Rule agent tanpa denom token di `allowed_denoms`. Di produksi agent tidak memindahkan fUSD.
- Authenticator sisa S1 (`probe-send`, permission `send`, belum dicabut) masih hidup. Belum dicabut, menunggu keputusan.
  - **Koreksi (dibaca ulang dari REST pada tanggal berikutnya):** ketiganya sudah dicabut: `probe-send` `620AECB3…` (code 0, height 10258085), `agent-s1` `13E457C7…` (height 10258215), `agent-s1-33` `C5FC7C8A…` (height 10258217). `revoked: true` untuk ketiganya. Satu authenticator aktif: `agent-ed25519-relink` (ed25519, permission `evm`), kunci agent yang dipakai relay.

## Deviasi D13: relayer khusus sebagai fee payer (Task 11)

**Keputusan koordinator (msg_c488ce7a1a1e):** pilih A (agent sebagai fee payer). Kalau chain tidak mendukung, pakai relayer khusus dengan dana QOR untuk fee, tanpa hak atas akun agent, bukan owner. Catat sebagai deviasi D13.

**Hasil:** chain tidak mendukung agent sebagai fee payer. Dasarnya dari dokumen chain (`developer-guide/account-abstraction.md`, bagian "Spend via a linked key"): *relayer adalah penandatangan dan pembayar fee*, dan *submit tx serta membayar fee (akun berbeda)*. Selain itu, setiap tx Cosmos wajib membawa ko-tanda tangan hybrid ML-DSA-87 (`developer-guide` baris 21). Agent hanya punya ed25519 dan belum punya kunci ML-DSA terdaftar, jadi tidak bisa menandatangani tx. **Ini dasar dokumen, belum diuji langsung di testnet.** Uji langsung (agent sebagai signer) tidak dilakukan karena butuh tx hybrid yang tidak bisa dibentuk dengan kunci agent.

**Fallback yang dipakai:** relayer khusus `qor1kgwvwra8755uudh2qeq5nn002jvjt0yk4wee8h` (EVM `0xB21cC70fA7F529ce36ea064149CDEf549925Bc96`). Kunci di `.env.local` sebagai `RELAYER_PRIVATE_KEY` dan `RELAYER_PQC_SEED` (tidak dicetak). Relayer dibiayai 2 QOR dari owner (tx `29AFBAD2…`), kunci ML-DSA didaftarkan (tx `861D780B…`). Relayer tidak punya hak atas akun agent, dan bukan owner atau deployer.

**Uji fee (tx `CF2A2FB8…`):** relayer menandatangani `MsgExecuteEVM` atas nama agent. Saldo uqor relayer turun `156.001` (fee). Saldo `X_QOR` tidak berubah (delta 0), jadi fee tidak mengurangi limit uqor agent. Outcome `execution-failed` karena EVM revert pada argumen dummy. Ini kontrol, bukan keberhasilan. **Keberhasilan tx (outcome ok) belum terbukti.** Itu perlu kontrak produksi dan dana pembeli, jadi diuji setelah deploy Task 16.

**Dampak:** relayer punya 2 QOR, cukup untuk sekitar 12 tx dengan fee sekitar 0,156 QOR. Dicatat di README (Task 21) sebagai deviasi D13.

**Probe-send dicabut:** tx `620AECB3A43B5AAB3469E87325962DF2E7451F7E40059A12A0CB0F0F864676CE`, `revoked: true` (pembacaan mentah di `scripts/chain/out/authenticators-after-probe-revoke.json`).

**Temuan terbuka:** `agent-s1` dan `agent-s1-33` (secp256k1, permission `evm`, belum dicabut) masih aktif di `X_QOR`. Keduanya sisa S1. Keputusan ada di koordinator.

## Deviasi receipt: outcome dan state menggantikan receipt EVM (Task 11)

**Temuan:** receipt EVM tidak tersedia untuk `MsgExecuteEVM`. Tx EVM biasa punya receipt (mint S1 `0x8b3740…`: status `0x1`). Tx lewat authenticator tidak muncul sebagai tx EVM di blok: blok tx A5 `10257444` berisi 0 tx, dan blok S1 E1 `10253444` juga 0 tx. REST juga tidak punya `ethereum_tx`. Akibatnya `classifyTx` yang mensyaratkan receipt status 1 tidak pernah bisa `ok`.

**Keputusan (msg_095d720943b2):** sukses hanya kalau semua benar: (a) code 0, (b) outcome `execution-ok` dari sumber yang sama dengan matriks A5 (event `abstractaccount_execution_failed`), (c) tanpa event gagal, (d) state di blok tx: `orderIdByCartHash(keccak256(cartMsg))` (getter baru, TDD merah dulu) menunjuk order yang Open dengan buyer, merchant, dan total cocok dengan keranjang, serta saldo fUSD escrow naik tepat `total`. Selain itu gagal dengan alasan (422). Kalau state belum terbaca, retry beberapa kali lalu `pending` (202), bukan `ok`.

**Implementasi:** `src/lib/relay/decide.ts` (`decideOpenOrder`, 10 tes), `src/lib/relay/classify.ts` (`classifyTx`, receipt diisi dari outcome: 1 kalau `execution-ok`), `src/lib/relay/open-order.ts` (orkestrasi), `src/app/api/relay/open-order/route.ts`. Tes wiring 12 kasus dengan chain di-mock. Kontrak: `orderIdByCartHash` ditambahkan, tes merah dulu, lalu hijau (106 tes Foundry lulus).

**Belum terbukti:** keberhasilan on-chain (outcome ok). Butuh escrow produksi dan dana pembeli, jadi diuji setelah deploy Task 16.

## Yang belum dicek

- Gas `openOrder` produksi dan pengukuran `spent` (lihat T3-b). Dicek di Task 5, 16, 19. Keputusan koordinator: ukur di Task 5/10 dengan approve dari PEMBELI. Kalau REST tetap tidak punya field `spent`, buktikan lewat perilaku: tx berikutnya yang melewati limit harus ditolak dengan code 5. Angka tidak dipakai.
- Jendela EVM pembeli (T3-a): keputusan koordinator, sesempit mungkin. Target hanya kontrak fUSD, nilai 0, durasi pendek, maks 1 tx, lalu ditutup atau kedaluwarsa. Ditampilkan jelas di UI dan dicatat di README (Task 14, 21).
- `qorechain-core` `x/abstractaccount` hanya dibaca dari `errors.go`. Sumber lain tidak dibaca.
- Kompatibilitas `@qorechain/qoresign` 0.2.0 dengan `@qorechain/qoreseal` 0.1.0 (lihat tabel baris 7).
