# Pemeriksaan setelah upgrade testnet v3.2.9

Dibuat oleh `scripts/chain/verify/post-upgrade-check.mjs` (read-only, tanpa tx). Chain qorechain-diana, RPC https://evm-testnet.qore.host, REST https://api-testnet.qore.host. Angka dan hasil dari output skrip.

## Tahap sebelum top-up bond merchant

Waktu cek (UTC): 2026-11-20T08:16:35.935Z. Blok head: 10422254.

| Cek | Hasil | Bukti |
|---|---|---|
| Jaringan dan versi node | network qorechain-diana, cometbft 0.38.26, app name qorechain, app version "" | GET /cosmos/base/tendermint/v1beta1/node_info |
| Precompile pqcVerify 0x0a01 | sampel valid: panjang return 32 byte, hasil true; pesan diubah: hasil false | eth_call pqcVerify ke 0x...0a01 dengan kunci dan tanda tangan BUYER |
| Precompile pqcKeyStatus 0x0a02 (agent EOA) | registered true, algorithmId 1, panjang pubkey 2592 byte, possessionProven true | eth_call pqcKeyStatus ke 0x...0a02 |
| Authenticator agent-ed25519-relink | ada: scheme ed25519, permissions evm, revoked false, expiry 1795441028 (sisa 77 jam) | GET /qorechain/abstractaccount/v1/accounts/qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc/authenticators |
| Rule agent-evm (allowed_evm_calls) | alamat = escrow terdeploy, selector rule 0x1521e685; selector openOrder(bytes x5) sekarang 0x1521e685: cocok; selector signature lama 0x3dcbae65: tidak cocok | GET /qorechain/abstractaccount/v1/accounts/qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc/spending_rules; selector dihitung dari signature |
| Simulasi openOrder dari agent EOA | gagal: MerchantNotActive | pub.simulateContract openOrder, account = AGENTEOA, tanpa tx |

## Tahap sesudah top-up bond merchant (MERCHANT2)

Waktu cek (UTC): 2026-11-20T08:25:09.777Z. Blok head: 10422614.

| Cek | Hasil | Bukti |
|---|---|---|
| Jaringan dan versi node | network qorechain-diana, cometbft 0.38.26, app name qorechain, app version "" | GET /cosmos/base/tendermint/v1beta1/node_info |
| Precompile pqcVerify 0x0a01 | sampel valid: panjang return 32 byte, hasil true; pesan diubah: hasil false | eth_call pqcVerify ke 0x...0a01 dengan kunci dan tanda tangan BUYER |
| Precompile pqcKeyStatus 0x0a02 (agent EOA) | registered true, algorithmId 1, panjang pubkey 2592 byte, possessionProven true | eth_call pqcKeyStatus ke 0x...0a02 |
| Authenticator agent-ed25519-relink | ada: scheme ed25519, permissions evm, revoked false, expiry 1795441028 (sisa 77 jam) | GET /qorechain/abstractaccount/v1/accounts/qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc/authenticators |
| Rule agent-evm (allowed_evm_calls) | alamat = escrow terdeploy, selector rule 0x1521e685; selector openOrder(bytes x5) sekarang 0x1521e685: cocok; selector signature lama 0x3dcbae65: tidak cocok | GET /qorechain/abstractaccount/v1/accounts/qor16hzcleyeqq847qaawjmfjlp0dde8nlgnvx9lzc/spending_rules; selector dihitung dari signature |
| Bond dan isActive MERCHANT2 (0xEffE2A5bE1AaF5E19358D989C2adFD6B6eB38Fd8) | bondOf 100000000 (raw), isActive true | eth_call bondOf dan isActive di NirviaRegistry |
| Simulasi openOrder dari agent EOA | sukses (simulasi), orderId 8 | pub.simulateContract openOrder, account = AGENTEOA, tanpa tx |

## Catatan batch 9: top-up bond MERCHANT2

Merchant demo: MERCHANT2 `0xEffE2A5bE1AaF5E19358D989C2adFD6B6eB38Fd8`, `isActive` = true sesudah top-up. MERCHANT `0xDB47B50454C50061a61F2180acA482651478cc5e` tetap tersuspend (bond 80 fUSD, `isActive` = false, lihat tahap sebelum).

Urutan tx dari wallet MERCHANT2 (`scripts/chain/verify/merchant2-topup.mjs`, simulasi dulu sebelum tiap tx):

| Langkah | Hasil | Bukti |
|---|---|---|
| Sebelum | bond 99999999 (raw), isActive false, saldo fUSD 1 unit mentah | eth_call |
| Buka window EVM MERCHANT2 | opened true, maxTxs 4, blocks 1800 | tx `0x55E3201CC2F3D3352ED01CF76DD5D6549F2BEA0F2B10EA68EB8DCBA8E7BC8049` |
| approve Registry 1 unit | success, blok 10422464 | tx `0x52d8f040e74781833427a5cdb39dcc50fba2a65b796e02e7272d186d2ad09486` |
| topUpBond 1 unit | success, blok 10422466 | tx `0xd29977a0e33f1d46f0b79f509572c250eefb5792ca7178b58e8ee5d3fd877c13` |
| Sesudah | bond 100000000 (raw), isActive true | eth_call |

Percobaan pertama top-up gagal sebelum tx terkirim karena window EVM MERCHANT2 sudah habis (`remaining: 0 blocks`). Window dibuka ulang dengan `ensureWindow`, lalu top-up berhasil.

Fakta kontrak (NirviaRegistry.sol):
- Flag `suspended` hanya di-set di `slash` (baris 122) dan tidak ada jalur kode yang meresetnya.
- `isActive` memeriksa `!suspended` (baris 132). Akibatnya merchant yang di-slash di bawah `minBond` tersuspend permanen, dan `topUpBond` tidak memulihkannya. Itulah yang terjadi pada MERCHANT 0xDB47 (bond 80 setelah denda 20 di D1).
- MERCHANT2 punya bond di bawah minBond tanpa flag suspended, jadi `topUpBond` memulihkannya. Penyebab bond 99,999999 fUSD tidak tercatat di repo. Karena `isActive` berubah menjadi true, flag suspended tidak pernah di-set, jadi kekurangannya bukan dari `slash`.
