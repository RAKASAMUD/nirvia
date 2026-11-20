# Bukti sengketa dan retur, testnet qorechain-diana

Dihasilkan oleh `scripts/chain/evidence/dispute-return.mjs`. Semua angka dan hash dari output script, tidak diketik tangan.

Kontrak: Escrow `0xc7bb9211262ed9140632701b726eb5d5fdd1cd64`, Court `0xce9ba2d950d0f25270bf08a8484e568ff5cc6062`, Registry `0x2f4f3950f43f3e0ce6ad96e3a1217407ec52238e` (chain 9800).
disputeWindow 120 dtk, returnWindow 600 dtk, deposit 5 fUSD, merchantFine 20 fUSD, minBond 100 fUSD. Order 5 fUSD masing-masing. fUSD bernilai nol.
Versi chain: testnet dijadwalkan upgrade ke v3.2.9 di blok 10.424.000 (info koordinator, bukan diukur skrip). Blok awal run dan akhir run tercatat di bawah.

## Ringkasan skenario

| Skenario | Harapan | Hasil on-chain | Sesuai? |
|---|---|---|---|
| D1 | RefundBuyerMerchantFined (outcome 1), fine 20 fUSD, order Refunded | outcome=1, fine=20 fUSD, order Refunded | ya |
| D2 | Rejected (outcome 0), deposit 5 fUSD ke merchant | outcome=0, fine=0 fUSD, order Shipped | ya |
| R1 | Refunded (stage pending lalu refunded, order Refunded) | order Refunded | ya |
| R2 | Released (stage pending lalu rejected, order Released) | order Released | ya |
| R3 | Refunded setelah returnWindow (stage pending, claimable, refunded) | order Refunded | ya |

## Tx

| Skenario | Langkah | Peran | Tx hash | Blok | Status | fUSD pembeli | fUSD merchant | Bond merchant |
|---|---|---|---|---|---|---|---|---|
| setup | approve court deposit 10 fUSD (D1 + D2) | BUYER | `0xf8f3630b0ed95c2e2ee69f703a7600babfd164a3d0ff67926d999dfd3594c15f` | 10420918 | success |  |  |  |
| D1 | openOrder (shipBy +90 dtk) | AGENTEOA | `0xa9031510428167ccc24440ff08f2e785aa4ce4962e323ec42edb2bac70217bc2` | 10420923 | success | 35 → 30 | 155 → 155 | 100 → 100 |
| D2 | openOrder (shipBy +900 dtk) | AGENTEOA | `0x38d64c58308c8fab9a9472ce5d7c0ac0299e5c190d77ef1f365b8cda28d00601` | 10420927 | success | 30 → 25 | 155 → 155 | 100 → 100 |
| R1 | openOrder (shipBy +900 dtk) | AGENTEOA | `0xf52907b9d5b9e375591d03d17c7cefc84add00f1e4cb313b11fe8f2e51523488` | 10420932 | success | 25 → 20 | 155 → 155 | 100 → 100 |
| R2 | openOrder (shipBy +900 dtk) | AGENTEOA | `0x027b509bdb675df83dce46e0b2b093a0b6035fa8ccbc810d21ff5d15aca24616` | 10420937 | success | 20 → 15 | 155 → 155 | 100 → 100 |
| R3 | openOrder (shipBy +900 dtk) | AGENTEOA | `0x646441ad05a9719efbbf78b7ba80b328db9ad42d373aa9eeb825ce28e55404c4` | 10420941 | success | 15 → 10 | 155 → 155 | 100 → 100 |
| D2 | submitShipClaim (merchant kirim) | MERCHANT | `0xa7efbc9fe5d3c780eb47702ab4723460e1d1059e2da86902956a1097d51212d6` | 10420945 | success |  |  |  |
| D2 | openDispute (klaim tepat waktu) | BUYER | `0x7724d6a5aff2494ce538565cb8b843af292df29d6fd2cc618122e07d7c937b0d` | 10420950 | success | 10 → 5 | 155 → 160 | 100 → 100 |
| R1 | submitShipClaim (merchant kirim) | MERCHANT | `0x14d68be3acff37553c8a0ef807d67a0184845c2ed3dc36921f15386240f2b08d` | 10420968 | success |  |  |  |
| R1 | startReturn (sig pembeli) | BUYER | `0x055d1388b95d447f91448ae2bc3d9861348db4211a8f8dafaffab30f3b4e7781` | 10420971 | success |  |  |  |
| R1 | confirmReturn (merchant setuju) | MERCHANT | `0x2209ecfda217ab43626d8732ac121004705abe33aa04b2be08cadc057ef7b636` | 10420975 | success | 5 → 10 | 160 → 160 | 100 → 100 |
| R2 | submitShipClaim (merchant kirim) | MERCHANT | `0xa17f9a58688163f6e59b3e4b7ee051fbb771822efa8368f6efb70f26c2df873d` | 10420979 | success |  |  |  |
| R2 | startReturn (sig pembeli) | BUYER | `0xfb2b7a3d4ea4fdbd07a58dccb703c5e4e12c87b6bff7776e26f906c98d9a7dd3` | 10420981 | success |  |  |  |
| R2 | rejectReturn (merchant tolak) | MERCHANT | `0x60cb0a6d042caff14b7043d75b26426716bceeae4faa74e5aa10342f91f65747` | 10420983 | success |  |  |  |
| R3 | submitShipClaim (merchant kirim) | MERCHANT | `0x4f8a565655cbd500a34027b88677e4583f558b7212d50b49c23a698b38626f66` | 10420986 | success |  |  |  |
| R3 | startReturn (sig pembeli) | BUYER | `0x2457a2e696f45bc4bac373872d602f4ad626a7ab0d48a3ef4433bc9b15e91642` | 10420988 | success |  |  |  |
| D1 | openDispute (tanpa klaim, lewat shipBy) | BUYER | `0x98d52769b9b9f737e75559dc9610e7dd3b20dab7f81a9b0d40a50c8b7c92857d` | 10420992 | success | 10 → 35 | 160 → 160 | 100 → 80 |
| R2 | release (setelah disputeWindow, retur ditolak) | MERCHANT | `0x9258f4f420b637fda79bbad652f6158fc683d9e41dd55b0eca9003db86467302` | 10421066 | success | 35 → 35 | 160 → 165 | 80 → 80 |
| R3 | claimReturnRefund (merchant diam) | BUYER | `0x0e694c867817472aec041f1a6006a2ff6cac97d14d751ae6384e223460687432` | 10421416 | success | 35 → 40 | 165 → 165 | 80 → 80 |

## Keadaan akhir

| Order | orderId | State | returnStatus |
|---|---|---|---|
| D1 | 3 | Refunded | 0 |
| D2 | 4 | Shipped | 0 |
| R1 | 5 | Refunded | 1 |
| R2 | 6 | Released | 2 |
| R3 | 7 | Refunded | 1 |

## Catatan dari output

- Blok awal 10420907, blok akhir 10421418.
- Saldo pembeli D1 naik 25 fUSD (10 → 35). Dari transfer di receipt tx D1: escrow ke pembeli 5 (refund order), registry ke pembeli 20 (denda merchant dari bond), court ke pembeli 5 (deposit kembali). Deposit 5 yang dibayar pembeli di awal sengketa ikut kembali, jadi netto +25.
- Bond merchant akhir 80 fUSD, merchant aktif: false. Kalau bond di bawah minBond 100 fUSD, merchant tidak bisa membuka order baru (openOrder memanggil isActive).
- Outstanding agent akhir 45 fUSD. Order D2 tetap Shipped sampai release, sesuai alur pengadilan (putusan Rejected tidak menutup order).
- Reveal D1 diambil dari calldata openOrder (shipMsg kosong). Reveal D2 diambil dari calldata submitShipClaim dan cocok dengan kirim: true.
- Run pertama membaca verdict D1 dan D2 sebagai null, padahal event DisputeResolved ada di receipt (tx sukses). Penyebab yang didukung data: RPC melayani head yang tertinggal (sampel head: 10421488 diulang 10 kali sebelum 10421491). Perbaikan: readVerdict menunggu head mencapai blok receipt (tests/dispute.test.ts, 3 test baru).
- D1 verdict run pertama: {"outcome":1,"fine":"20000000"}. Dibaca ulang setelah perbaikan: {"outcome":1,"fine":"20000000"}.
- D2 verdict run pertama: {"outcome":0,"fine":"0"}. Dibaca ulang setelah perbaikan: {"outcome":0,"fine":"0"}.
