// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// Wrapper precompile pqcVerify (0x...0a01). Typed, dan cek panjang return.
// Precompile mati mengembalikan 0x (bukan revert), jadi panjang return wajib dicek: 0x berarti gagal, bukan lolos.
library PqcCall {
    address internal constant VERIFY = 0x0000000000000000000000000000000000000a01;

    error PqcCallFailed();
    error PqcInvalidSignature();

    // Mengembalikan false kalau signature tidak valid. Pemanggil yang memutuskan revert dengan PqcInvalidSignature.
    function verify(bytes memory pk, bytes memory sig, bytes memory message) internal view returns (bool ok) {
        (bool success, bytes memory ret) =
            VERIFY.staticcall(abi.encodeWithSignature("pqcVerify(bytes,bytes,bytes)", pk, sig, message));
        if (!success || ret.length != 32) revert PqcCallFailed();
        ok = abi.decode(ret, (bool));
    }
}
