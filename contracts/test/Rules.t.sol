// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Mandate, Cart, IERC20Minimal} from "../src/NirviaTypes.sol";
import {NirviaRegistry} from "../src/NirviaRegistry.sol";
import {NirviaEscrow} from "../src/NirviaEscrow.sol";
import {PqcVerifyMock, MockFUSD} from "./Mocks.sol";

// Aturan desain §4.2 sebagai tes (R1, R2). R3 dicek di Task 6 (pembayaran ke cart.merchant) dan lewat ABI di Task 5 Step 4.
contract RulesTest is Test {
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

    function _mandate() internal view returns (Mandate memory m) {
        m.escrow = address(escrow);
        m.chainId = CHAIN;
        m.buyer = buyer;
        m.agent = agent;
        m.buyerKeyHash = keccak256(pkBuyer);
        m.maxTotal = 3_000_000;
        m.maxUnitPrice = 3_000_000;
        m.quantity = 1;
        m.merchantAllowlist = new address[](0);
        m.attributesHash = keccak256("size=M");
        m.deliverBy = uint64(block.timestamp + 7 days);
        m.expiry = uint64(block.timestamp + 1 days);
        m.nonce = keccak256("n1");
    }

    function _cart(Mandate memory m) internal view returns (Cart memory c) {
        c.escrow = address(escrow);
        c.chainId = CHAIN;
        c.merchant = merchant;
        c.intentHash = keccak256(abi.encode(m));
        c.total = 2_000_000;
        c.unitPrice = 2_000_000;
        c.qty = 1;
        c.attributesHash = keccak256("size=M");
        c.shipBy = uint64(block.timestamp + 3 days);
        c.cartNonce = keccak256("c1");
    }

    // R1: nominal ERC-20 diambil dari cart bertanda tangan, bukan argumen agent.
    function test_R1_totalFromSignedCart() public {
        Mandate memory m = _mandate();
        Cart memory c = _cart(m);
        uint256 before = token.balanceOf(buyer);
        vm.prank(agent);
        escrow.openOrder(abi.encode(m), sigOk, pkBuyer, abi.encode(c), sigOk);
        assertEq(before - token.balanceOf(buyer), c.total);
        assertEq(token.balanceOf(address(escrow)), c.total);
    }

    // R2: tidak ada entrypoint permit. Panggilan ke selector permit harus gagal.
    function test_R2_noPermitEntrypoint() public {
        (bool ok,) = address(escrow).call(
            abi.encodeWithSignature(
                "permit(address,address,uint256,uint256,uint8,bytes32,bytes32)",
                buyer,
                address(escrow),
                1,
                block.timestamp + 1,
                uint8(27),
                bytes32(0),
                bytes32(0)
            )
        );
        assertFalse(ok);
    }

    // R2: tanpa approve dari pembeli, openOrder gagal (approve dilakukan pembeli langsung, A-6).
    function test_R2_openOrderNeedsBuyerApproval() public {
        Mandate memory m = _mandate();
        Cart memory c = _cart(m);
        vm.prank(buyer);
        token.approve(address(escrow), 0);
        vm.prank(agent);
        vm.expectRevert();
        escrow.openOrder(abi.encode(m), sigOk, pkBuyer, abi.encode(c), sigOk);
    }
}
