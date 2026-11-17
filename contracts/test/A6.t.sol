// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Mandate, Cart, IERC20Minimal} from "../src/NirviaTypes.sol";
import {NirviaRegistry} from "../src/NirviaRegistry.sol";
import {NirviaEscrow} from "../src/NirviaEscrow.sol";
import {PqcVerifyMock, MockFUSD} from "./Mocks.sol";

// A6 (PRD): kunci agent bocor dipakai membuka order melebihi bond-nya.
// Lapisan penolak = Escrow, bukan x/abstractaccount: bond agent >= k x outstanding (k = 1).
contract A6Test is Test {
    address constant PQC_VERIFY = 0x0000000000000000000000000000000000000a01;
    address constant KEY_STATUS = 0x0000000000000000000000000000000000000a02;
    uint256 constant MIN_BOND = 100_000_000;
    uint256 constant CHAIN = 9800;
    bytes32 constant HANDLE = keccak256("toko");
    bytes32 constant KEM = keccak256("kem");

    MockFUSD token;
    NirviaRegistry reg;
    NirviaEscrow escrow;
    address buyer = address(0xB0);
    address agent = address(0xA6);
    address merchant = address(0xE1);
    bytes pkBuyer = hex"aabbccdd";
    bytes sigOk = hex"01";

    function setUp() public {
        vm.chainId(CHAIN);
        vm.warp(1_700_000_000);
        vm.etch(PQC_VERIFY, type(PqcVerifyMock).runtimeCode);
        token = new MockFUSD();
        reg = new NirviaRegistry(IERC20Minimal(address(token)), MIN_BOND, 1, 1 days);
        reg.setCourt(address(0xC0));
        escrow = new NirviaEscrow(reg, IERC20Minimal(address(token)), 3 days, 7 days);
        reg.setEscrow(address(escrow));

        _party(merchant, hex"11223344", false);
        _party(agent, hex"99aa", true);
        token.mint(buyer, 1_000_000_000);
        vm.prank(buyer);
        token.approve(address(escrow), type(uint256).max);
    }

    function _party(address who, bytes memory key, bool asAgent) internal {
        token.mint(who, 1_000_000_000);
        vm.prank(who);
        token.approve(address(reg), type(uint256).max);
        vm.mockCall(KEY_STATUS, abi.encodeWithSignature("pqcKeyStatus(address)", who), abi.encode(true, uint8(1), key, true));
        vm.prank(who);
        if (asAgent) reg.registerAgent(HANDLE, KEM, MIN_BOND);
        else reg.registerMerchant(HANDLE, KEM, MIN_BOND);
    }

    function _open(uint256 total, bytes32 mNonce, bytes32 cNonce) internal returns (uint256) {
        Mandate memory m;
        m.escrow = address(escrow);
        m.chainId = CHAIN;
        m.buyer = buyer;
        m.agent = agent;
        m.buyerKeyHash = keccak256(pkBuyer);
        m.maxTotal = total;
        m.maxUnitPrice = total;
        m.quantity = 1;
        m.merchantAllowlist = new address[](0);
        m.attributesHash = keccak256("size=M");
        m.deliverBy = uint64(block.timestamp + 7 days);
        m.expiry = uint64(block.timestamp + 1 days);
        m.nonce = mNonce;

        Cart memory c;
        c.escrow = address(escrow);
        c.chainId = CHAIN;
        c.merchant = merchant;
        c.intentHash = keccak256(abi.encode(m));
        c.total = total;
        c.unitPrice = total;
        c.qty = 1;
        c.attributesHash = keccak256("size=M");
        c.shipBy = uint64(block.timestamp + 3 days);
        c.cartNonce = cNonce;

        vm.prank(agent);
        return escrow.openOrder(abi.encode(m), sigOk, pkBuyer, abi.encode(c), sigOk);
    }

    // Relay memverifikasi order lewat hash keranjang (deterministik, bukan nextOrderId yang bisa balapan).
    function test_orderIdByCartHash_matchesOpenedOrder() public {
        uint256 id = _open(10_000_000, keccak256("n9"), keccak256("c9"));
        bytes32 h = escrow.orderOf(id).cartHash;
        assertEq(escrow.orderIdByCartHash(h), id);
        assertEq(escrow.orderIdByCartHash(keccak256("tidak-ada")), 0);
    }

    // Order yang tepat sebesar bond masih diterima.
    function test_A6_orderUpToBondAccepted() public {
        _open(MIN_BOND, keccak256("n1"), keccak256("c1"));
        assertEq(escrow.outstanding(agent), MIN_BOND);
    }

    // Kunci agent bocor: order kedua yang membuat outstanding melewati bond harus ditolak.
    function test_A6_secondOrderPastBondReverts() public {
        _open(60_000_000, keccak256("n1"), keccak256("c1"));
        vm.expectRevert(NirviaRegistry.BondBelowRequired.selector);
        _open(50_000_000, keccak256("n2"), keccak256("c2"));
        assertEq(escrow.outstanding(agent), 60_000_000);
    }
}
