// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Mandate} from "../src/NirviaTypes.sol";
import {NirviaTypes} from "../src/NirviaTypes.sol";

contract TypesHarness {
    function check(address expectedEscrow, uint256 expectedChainId, address escrow, uint256 chainId) external pure {
        NirviaTypes.requireDomain(expectedEscrow, expectedChainId, escrow, chainId);
    }
}

contract TypesTest is Test {
    TypesHarness h;

    function setUp() public {
        h = new TypesHarness();
        vm.chainId(9800);
    }

    function test_mandateRoundtrip() public pure {
        Mandate memory m;
        m.maxTotal = 500_000;
        m.quantity = 1;
        Mandate memory d = abi.decode(abi.encode(m), (Mandate));
        assertEq(d.maxTotal, 500_000);
        assertEq(d.quantity, 1);
    }

    function test_domainMatchPasses() public view {
        h.check(address(0xE5), 9800, address(0xE5), 9800);
    }

    function test_wrongChainIdReverts() public {
        vm.expectRevert(NirviaTypes.WrongDomain.selector);
        h.check(address(0xE5), 9800, address(0xE5), 1);
    }

    function test_wrongEscrowReverts() public {
        vm.expectRevert(NirviaTypes.WrongDomain.selector);
        h.check(address(0xE5), 9800, address(0xBAD), 9800);
    }
}
