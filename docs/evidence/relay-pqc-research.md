# Riset time-box: registrasi kunci PQC untuk akun abstrak X_QOR

Tujuan (msg_3c448089ecfc): mencari jalur resmi agar akun abstrak X_QOR punya kunci ML-DSA terdaftar dan terbukti kepemilikannya (`pqcKeyStatus.possessionProven = true`), supaya `registerAgent` bisa lolos.

Temuan (read-only, SDK `@qorechain/sdk` di node_modules):
- `buildRegisterPqcKeyMsg(sender, opts)` membangun `MsgRegisterPQCKey` untuk alamat pengirim. Bukti kepemilikan dibuat dengan `signProofOfPossession({ chainId, account, keypair })`, yaitu ditandatangani keypair akun itu sendiri.
- X_QOR hanya punya authenticator ed25519 (`agent-ed25519-relink`). Tidak ada keypair ML-DSA yang dikaitkan dengan alamat X_QOR. Jadi jalur bukti kepemilikan di atas tidak bisa dipakai untuk X_QOR.
- Tidak ditemukan dokumentasi atau fungsi SDK yang mendaftarkan kunci PQC untuk akun abstrak lewat `MsgExecuteEVM` atau `x/abstractaccount`.
- Riset dihentikan di grep yang terlalu lambat. Belum diperiksa: modul `x/pqc` di sisi chain (kode sumber, bukan SDK), dan dokumen resmi QoreChain.

Keputusan: fallback (3) dari koordinator. Relay sukses on-chain lewat agen abstrak diblokir. Bukti openOrder sukses memakai agen EOA terdaftar (AGENTEOA). Kontrak tidak dilonggarkan.

Yang sudah dilakukan: pra-cek read-only `docs/evidence/agent-register-precheck.json`. Rule agen tidak diubah.
