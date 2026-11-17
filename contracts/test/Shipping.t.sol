// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Mandate, Cart, ShipClaim, IERC20Minimal, NirviaTypes} from "../src/NirviaTypes.sol";
import {NirviaRegistry} from "../src/NirviaRegistry.sol";
import {NirviaEscrow} from "../src/NirviaEscrow.sol";
import {PqcVerifyMock, MockFUSD} from "./Mocks.sol";

// Pengiriman, release, dan refund (Task 6). A7 dan R3.
contract ShippingTest is Test {
    address constant PQC_VERIFY = 0x0000000000000000000000000000000000000a01;
    address constant KEY_STATUS = 0x0000000000000000000000000000000000000a02;
    uint256 constant MIN_BOND = 100_000_000;
    uint256 constant CHAIN = 9800;
    uint64 constant DISPUTE_WINDOW = 3 days;
    bytes32 constant HANDLE = keccak256("toko");
    bytes32 constant KEM = keccak256("kem");
    uint256 constant TOTAL = 2_000_000;

    MockFUSD token;
    NirviaRegistry reg;
    NirviaEscrow escrow;
    address buyer = address(0xB0);
    address agent = address(0xA6);
    address merchant = address(0xE1);
    address randomPerson = address(0x7777);
    bytes pkBuyer = hex"aabbccdd";
    bytes sigOk = hex"01";
    bytes sigBad = hex"00";

    uint64 shipBy;
    uint256 orderId;

    function setUp() public {
        vm.chainId(CHAIN);
        vm.warp(1_700_000_000);
        vm.etch(PQC_VERIFY, type(PqcVerifyMock).runtimeCode);
        token = new MockFUSD();
        reg = new NirviaRegistry(IERC20Minimal(address(token)), MIN_BOND, 1, 1 days);
        reg.setCourt(address(0xC0));
        escrow = new NirviaEscrow(reg, IERC20Minimal(address(token)), DISPUTE_WINDOW, 7 days);
        reg.setEscrow(address(escrow));

        _party(merchant, hex"11223344", false);
        _party(agent, hex"99aa", true);
        token.mint(buyer, 1_000_000_000);
        vm.prank(buyer);
        token.approve(address(escrow), type(uint256).max);

        orderId = _openOrder();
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

    function _openOrder() internal returns (uint256 id) {
        Mandate memory m;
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

        Cart memory c;
        c.escrow = address(escrow);
        c.chainId = CHAIN;
        c.merchant = merchant;
        c.intentHash = keccak256(abi.encode(m));
        c.total = TOTAL;
        c.unitPrice = TOTAL;
        c.qty = 1;
        c.attributesHash = keccak256("size=M");
        c.shipBy = uint64(block.timestamp + 3 days);
        c.cartNonce = keccak256("c1");
        shipBy = c.shipBy;

        vm.prank(agent);
        id = escrow.openOrder(abi.encode(m), sigOk, pkBuyer, abi.encode(c), sigOk);
    }

    function _shipClaim(uint256 id, bytes32 cartHash, uint64 shippedAt) internal pure returns (bytes memory) {
        ShipClaim memory s = ShipClaim({orderId: id, cartHash: cartHash, courier: "JNE", waybill: "JNE0001", shippedAt: shippedAt});
        return abi.encode(s);
    }

    function _cartHashOf(uint256 id) internal view returns (bytes32) {
        return escrow.orderOf(id).cartHash;
    }

    function _submitOk(uint256 id, uint64 shippedAt) internal {
        bytes memory claim = _shipClaim(id, _cartHashOf(id), shippedAt);
        vm.prank(randomPerson); // relay boleh siapa saja; yang diverifikasi adalah tanda tangan merchant
        escrow.submitShipClaim(id, claim, sigOk);
    }

    // A7: merchant tidak mengirim, lalu mencoba mencairkan dana.
    function test_A7_releaseWithoutClaimReverts() public {
        vm.warp(block.timestamp + DISPUTE_WINDOW + 1);
        vm.expectRevert(NirviaEscrow.NotShipped.selector);
        escrow.release(orderId);
    }

    function test_A7_refundUnshipped() public {
        vm.warp(shipBy + 1);
        uint256 before = token.balanceOf(buyer);
        escrow.refundUnshipped(orderId);
        assertEq(token.balanceOf(buyer) - before, TOTAL);
        assertEq(uint8(escrow.stateOf(orderId)), uint8(NirviaEscrow.State.Refunded));
    }

    function test_A7_refundBeforeShipByReverts() public {
        vm.expectRevert(NirviaEscrow.ShipWindowOpen.selector);
        escrow.refundUnshipped(orderId);
    }

    function test_refundAfterClaimReverts() public {
        _submitOk(orderId, uint64(block.timestamp));
        vm.warp(shipBy + 1);
        vm.expectRevert(NirviaEscrow.AlreadyShipped.selector);
        escrow.refundUnshipped(orderId);
    }

    // R3: pembayaran selalu ke cart.merchant, walaupun pemanggil release bukan merchant maupun agent.
    function test_R3_releasePaysCartMerchant() public {
        _submitOk(orderId, uint64(block.timestamp));
        vm.warp(block.timestamp + DISPUTE_WINDOW);
        uint256 before = token.balanceOf(merchant);
        vm.prank(randomPerson);
        escrow.release(orderId);
        assertEq(token.balanceOf(merchant) - before, TOTAL);
        assertEq(uint8(escrow.stateOf(orderId)), uint8(NirviaEscrow.State.Released));
        assertEq(escrow.outstanding(agent), 0);
    }

    function test_release_beforeDisputeWindowReverts() public {
        _submitOk(orderId, uint64(block.timestamp));
        vm.warp(block.timestamp + DISPUTE_WINDOW - 1);
        vm.expectRevert(NirviaEscrow.DisputeWindowOpen.selector);
        escrow.release(orderId);
    }

    function test_release_twiceReverts() public {
        _submitOk(orderId, uint64(block.timestamp));
        vm.warp(block.timestamp + DISPUTE_WINDOW);
        escrow.release(orderId);
        vm.expectRevert(NirviaEscrow.NotShipped.selector);
        escrow.release(orderId);
    }

    function test_submit_badSignatureReverts() public {
        bytes memory claim = _shipClaim(orderId, _cartHashOf(orderId), uint64(block.timestamp));
        vm.expectRevert(NirviaEscrow.InvalidShipSignature.selector);
        escrow.submitShipClaim(orderId, claim, sigBad);
    }

    function test_submit_wrongCartHashReverts() public {
        bytes memory claim = _shipClaim(orderId, keccak256("keranjang-lain"), uint64(block.timestamp));
        vm.expectRevert(NirviaEscrow.IntentMismatch.selector);
        escrow.submitShipClaim(orderId, claim, sigOk);
    }

    function test_submit_twiceReverts() public {
        _submitOk(orderId, uint64(block.timestamp));
        bytes memory claim = _shipClaim(orderId, _cartHashOf(orderId), uint64(block.timestamp));
        vm.expectRevert(NirviaEscrow.AlreadyShipped.selector);
        escrow.submitShipClaim(orderId, claim, sigOk);
    }

    function test_submit_unknownOrderReverts() public {
        bytes memory claim = _shipClaim(99, keccak256("x"), uint64(block.timestamp));
        vm.expectRevert(NirviaEscrow.NotOpen.selector);
        escrow.submitShipClaim(99, claim, sigOk);
    }

    // Hitungan order aktif (dipakai penarikan bond) naik saat openOrder dan turun saat order selesai.
    function test_activeOrders_trackOpenAndRelease() public {
        assertEq(reg.activeOrders(merchant), 1);
        assertEq(reg.activeOrders(agent), 1);
        _submitOk(orderId, uint64(block.timestamp));
        vm.warp(block.timestamp + DISPUTE_WINDOW);
        escrow.release(orderId);
        assertEq(reg.activeOrders(merchant), 0);
        assertEq(reg.activeOrders(agent), 0);
    }
}
