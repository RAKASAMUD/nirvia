// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {PqcCall} from "../src/PqcCall.sol";

contract ShortReturnMock {
    fallback() external {
        assembly {
            mstore8(0, 1)
            return(0, 1)
        }
    }
}

contract TrueMock {
    fallback() external {
        assembly {
            mstore(0, 1)
            return(0, 32)
        }
    }
}

contract FalseMock {
    fallback() external {
        assembly {
            mstore(0, 0)
            return(0, 32)
        }
    }
}

contract PqcHarness {
    function verify(bytes memory pk, bytes memory sig, bytes memory m) external view returns (bool) {
        return PqcCall.verify(pk, sig, m);
    }
}

contract PqcCallTest is Test {
    address constant VERIFY = 0x0000000000000000000000000000000000000a01;
    PqcHarness h;

    function setUp() public {
        h = new PqcHarness();
    }

    // R4: precompile mati mengembalikan 0x, dan itu harus gagal, bukan lolos.
    function test_R4_emptyReturnReverts() public {
        vm.etch(VERIFY, hex""); // precompile mati: return 0x
        vm.expectRevert(PqcCall.PqcCallFailed.selector);
        h.verify("pk", "sig", "msg");
    }

    function test_R4_shortReturnReverts() public {
        vm.etch(VERIFY, address(new ShortReturnMock()).code);
        vm.expectRevert(PqcCall.PqcCallFailed.selector);
        h.verify("pk", "sig", "msg");
    }

    function test_R4_validReturnPasses() public {
        vm.etch(VERIFY, address(new TrueMock()).code);
        assertTrue(h.verify("pk", "sig", "msg"));
    }

    // Signature tidak valid: verify mengembalikan false. Pemanggil yang revert dengan PqcInvalidSignature.
    function test_R4_invalidSigReturnsFalse() public {
        vm.etch(VERIFY, address(new FalseMock()).code);
        assertFalse(h.verify("pk", "sig", "msg"));
    }
}
