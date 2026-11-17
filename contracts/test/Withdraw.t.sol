// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20Minimal} from "../src/NirviaTypes.sol";
import {NirviaRegistry} from "../src/NirviaRegistry.sol";
import {MockFUSD} from "./Mocks.sol";

// Penarikan bond dengan withdrawDelay dan penjagaan order aktif (sisa Task 4, dikerjakan di Task 10).
// Hanya escrow yang boleh menambah/mengurangi hitungan order aktif.
contract WithdrawTest is Test {
    address constant KEY_STATUS = 0x0000000000000000000000000000000000000a02;
    uint256 constant MIN_BOND = 100_000_000;
    uint64 constant DELAY = 1 days;
    bytes32 constant HANDLE = keccak256("toko");
    bytes32 constant KEM = keccak256("kem");

    MockFUSD token;
    NirviaRegistry reg;
    address merchant = address(0x1111);
    address escrowAddr = address(0xE5C0);
    address court = address(0xC0);
    address stranger = address(0x5555);

    function setUp() public {
        token = new MockFUSD();
        reg = new NirviaRegistry(IERC20Minimal(address(token)), MIN_BOND, 1, DELAY);
        reg.setCourt(court);
        reg.setEscrow(escrowAddr);
        token.mint(merchant, 1_000_000_000);
        vm.prank(merchant);
        token.approve(address(reg), type(uint256).max);
        vm.mockCall(KEY_STATUS, abi.encodeWithSignature("pqcKeyStatus(address)", merchant), abi.encode(true, uint8(1), hex"11", true));
        vm.prank(merchant);
        reg.registerMerchant(HANDLE, KEM, MIN_BOND);
    }

    // Bond disisihkan 50 fUSD lebih dulu supaya sisa penarikan tetap di atas minBond (merchant tetap aktif).
    function test_withdraw_afterDelay() public {
        vm.prank(merchant);
        reg.topUpBond(50_000_000);
        vm.prank(merchant);
        reg.requestWithdraw(10_000_000);
        vm.warp(block.timestamp + DELAY);
        uint256 before = token.balanceOf(merchant);
        vm.prank(merchant);
        reg.withdrawBond();
        assertEq(token.balanceOf(merchant) - before, 10_000_000);
        assertEq(reg.bondOf(merchant), MIN_BOND + 50_000_000 - 10_000_000);
        assertTrue(reg.isActive(merchant));
    }

    function test_withdraw_beforeDelayReverts() public {
        vm.prank(merchant);
        reg.requestWithdraw(10_000_000);
        vm.prank(merchant);
        vm.expectRevert(NirviaRegistry.WithdrawNotReady.selector);
        reg.withdrawBond();
    }

    function test_withdraw_withoutRequestReverts() public {
        vm.prank(merchant);
        vm.expectRevert(NirviaRegistry.WithdrawNotReady.selector);
        reg.withdrawBond();
    }

    function test_requestWithdraw_overBondReverts() public {
        vm.prank(merchant);
        vm.expectRevert(NirviaRegistry.WithdrawExceedsBond.selector);
        reg.requestWithdraw(MIN_BOND + 1);
    }

    function test_requestWithdraw_unregisteredReverts() public {
        vm.prank(stranger);
        vm.expectRevert(NirviaRegistry.NotRegistered.selector);
        reg.requestWithdraw(1);
    }

    // Order aktif menahan penarikan. Setelah order selesai (dec), penarikan boleh.
    function test_withdraw_blockedByActiveOrders() public {
        vm.prank(escrowAddr);
        reg.incActive(merchant);
        vm.prank(merchant);
        reg.requestWithdraw(10_000_000);
        vm.warp(block.timestamp + DELAY);
        vm.prank(merchant);
        vm.expectRevert(NirviaRegistry.ActiveOrders.selector);
        reg.withdrawBond();

        vm.prank(escrowAddr);
        reg.decActive(merchant);
        vm.prank(merchant);
        reg.withdrawBond();
        assertEq(reg.bondOf(merchant), MIN_BOND - 10_000_000);
    }

    function test_incActive_onlyEscrow() public {
        vm.prank(stranger);
        vm.expectRevert(NirviaRegistry.NotEscrow.selector);
        reg.incActive(merchant);
    }

    function test_decActive_onlyEscrow() public {
        vm.prank(stranger);
        vm.expectRevert(NirviaRegistry.NotEscrow.selector);
        reg.decActive(merchant);
    }

    function test_setEscrow_onlyDeployerOnce() public {
        vm.prank(stranger);
        vm.expectRevert(NirviaRegistry.NotDeployer.selector);
        reg.setEscrow(address(0xAB));
        vm.expectRevert(NirviaRegistry.EscrowAlreadySet.selector);
        reg.setEscrow(address(0xAB));
    }
}
