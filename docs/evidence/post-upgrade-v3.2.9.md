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
