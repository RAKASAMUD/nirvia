// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Mandate, Cart, ShipClaim, IERC20Minimal} from "../src/NirviaTypes.sol";
import {NirviaRegistry} from "../src/NirviaRegistry.sol";
import {NirviaEscrow} from "../src/NirviaEscrow.sol";
import {PqcVerifyMock, MockFUSD} from "./Mocks.sol";

// Retur (Task 7, US-7). Keputusan koordinator: opsi B. Penolakan merchant dicatat on-chain tanpa memindahkan dana.
// Diam sampai returnWindow habis: pembeli bisa claimReturnRefund. Tanpa arbiter (v1.1).
contract ReturnTest is Test {
    address constant PQC_VERIFY = 0x0000000000000000000000000000000000000a01;
    address constant KEY_STATUS = 0x0000000000000000000000000000000000000a02;
    uint256 constant MIN_BOND = 100_000_000;
    uint256 constant CHAIN = 9800;
    uint64 constant DISPUTE_WINDOW = 3 days;
    uint64 constant RETURN_WINDOW = 7 days;
    uint256 constant TOTAL = 2_000_000;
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
    bytes sigBad = hex"00";
    uint256 orderId;
    bytes32 cartHash;

    function setUp() public {
        vm.chainId(CHAIN);
        vm.warp(1_700_000_000);
        vm.etch(PQC_VERIFY, type(PqcVerifyMock).runtimeCode);
        token = new MockFUSD();
        reg = new NirviaRegistry(IERC20Minimal(address(token)), MIN_BOND, 1, 1 days);
        reg.setCourt(address(0xC0));
        escrow = new NirviaEscrow(reg, IERC20Minimal(address(token)), DISPUTE_WINDOW, RETURN_WINDOW);
        reg.setEscrow(address(escrow));

        _party(merchant, hex"11223344", false);
        _party(agent, hex"99aa", true);
        token.mint(buyer, 1_000_000_000);
        vm.prank(buyer);
        token.approve(address(escrow), type(uint256).max);

        orderId = _openOrder();
        cartHash = escrow.orderOf(orderId).cartHash;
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

        vm.prank(agent);
        id = escrow.openOrder(abi.encode(m), sigOk, pkBuyer, abi.encode(c), sigOk);
    }

    // Klaim kirim tepat waktu. ShipClaim = (orderId, cartHash, courier, waybill, shippedAt).
    function _submitShip() internal {
        ShipClaim memory s = ShipClaim({orderId: orderId, cartHash: cartHash, courier: "JNE", waybill: "JNE0001", shippedAt: uint64(block.timestamp)});
        escrow.submitShipClaim(orderId, abi.encode(s), sigOk);
    }

    function _returnMsg(uint256 id, bytes32 hash) internal pure returns (bytes memory) {
        return abi.encode(id, hash);
    }

    function _startReturn() internal {
        vm.prank(buyer);
        escrow.startReturn(orderId, _returnMsg(orderId, cartHash), sigOk, pkBuyer);
    }

    // Pembeli membuka retur, merchant diam, pembeli mengklaim refund setelah returnWindow habis.
    function test_return_merchantSilent_refundsBuyer() public {
        _submitShip();
        _startReturn();
        uint256 before = token.balanceOf(buyer);
        vm.warp(block.timestamp + RETURN_WINDOW + 1);
        vm.prank(buyer);
        escrow.claimReturnRefund(orderId);
        assertEq(token.balanceOf(buyer) - before, TOTAL);
        assertEq(uint8(escrow.stateOf(orderId)), uint8(NirviaEscrow.State.Refunded));
    }

    function test_startReturn_recordsRequest() public {
        _submitShip();
        _startReturn();
        NirviaEscrow.Order memory o = escrow.orderOf(orderId);
        assertEq(uint8(o.returnStatus), uint8(NirviaEscrow.ReturnStatus.Requested));
        assertEq(uint256(o.returnedAt), block.timestamp);
    }

    function test_startReturn_notShippedReverts() public {
        vm.prank(buyer);
        vm.expectRevert(NirviaEscrow.NotReturnable.selector);
        escrow.startReturn(orderId, _returnMsg(orderId, cartHash), sigOk, pkBuyer);
    }

    function test_startReturn_twiceReverts() public {
        _submitShip();
        _startReturn();
        vm.prank(buyer);
        vm.expectRevert(NirviaEscrow.ReturnAlreadyRequested.selector);
        escrow.startReturn(orderId, _returnMsg(orderId, cartHash), sigOk, pkBuyer);
    }

    function test_startReturn_wrongBuyerKeyReverts() public {
        _submitShip();
        vm.prank(buyer);
        vm.expectRevert(NirviaEscrow.InvalidBuyerSignature.selector);
        escrow.startReturn(orderId, _returnMsg(orderId, cartHash), sigOk, hex"deadbeef");
    }

    function test_startReturn_badSignatureReverts() public {
        _submitShip();
        vm.prank(buyer);
        vm.expectRevert(NirviaEscrow.InvalidBuyerSignature.selector);
        escrow.startReturn(orderId, _returnMsg(orderId, cartHash), sigBad, pkBuyer);
    }

    function test_startReturn_wrongCartHashReverts() public {
        _submitShip();
        vm.prank(buyer);
        vm.expectRevert(NirviaEscrow.ReturnMismatch.selector);
        escrow.startReturn(orderId, _returnMsg(orderId, keccak256("lain")), sigOk, pkBuyer);
    }

    function test_confirmReturn_refundsBuyer() public {
        _submitShip();
        _startReturn();
        uint256 before = token.balanceOf(buyer);
        vm.prank(merchant);
        escrow.confirmReturn(orderId);
        assertEq(token.balanceOf(buyer) - before, TOTAL);
        assertEq(uint8(escrow.stateOf(orderId)), uint8(NirviaEscrow.State.Refunded));
    }

    function test_confirmReturn_onlyMerchant() public {
        _submitShip();
        _startReturn();
        vm.prank(buyer);
        vm.expectRevert(NirviaEscrow.NotMerchant.selector);
        escrow.confirmReturn(orderId);
    }

    function test_confirmReturn_noPendingReverts() public {
        _submitShip();
        vm.prank(merchant);
        vm.expectRevert(NirviaEscrow.NoReturnPending.selector);
        escrow.confirmReturn(orderId);
    }

    // Opsi B: penolakan dicatat, dana tidak bergerak, release tetap berjalan.
    function test_rejectReturn_recordsAndKeepsFunds() public {
        _submitShip();
        _startReturn();
        uint256 escrowBefore = token.balanceOf(address(escrow));
        vm.prank(merchant);
        escrow.rejectReturn(orderId, keccak256("barang tidak rusak"));
        assertEq(token.balanceOf(address(escrow)), escrowBefore);
        NirviaEscrow.Order memory o = escrow.orderOf(orderId);
        assertEq(uint8(o.returnStatus), uint8(NirviaEscrow.ReturnStatus.Rejected));
        assertEq(uint8(o.state), uint8(NirviaEscrow.State.Shipped));
    }

    function test_rejectReturn_thenReleasePaysMerchant() public {
        _submitShip();
        _startReturn();
        vm.prank(merchant);
        escrow.rejectReturn(orderId, keccak256("alasan"));
        vm.warp(block.timestamp + DISPUTE_WINDOW);
        escrow.release(orderId);
        // Saldo awal merchant dikurangi bond saat registrasi, lalu bertambah total saat release.
        assertEq(token.balanceOf(merchant), 1_000_000_000 - MIN_BOND + TOTAL);
    }

    function test_rejectReturn_onlyMerchant() public {
        _submitShip();
        _startReturn();
        vm.prank(buyer);
        vm.expectRevert(NirviaEscrow.NotMerchant.selector);
        escrow.rejectReturn(orderId, keccak256("x"));
    }

    function test_rejectReturn_afterWindowReverts() public {
        _submitShip();
        _startReturn();
        vm.warp(block.timestamp + RETURN_WINDOW);
        vm.prank(merchant);
        vm.expectRevert(NirviaEscrow.ReturnWindowClosed.selector);
        escrow.rejectReturn(orderId, keccak256("x"));
    }

    function test_rejectReturn_noPendingReverts() public {
        _submitShip();
        vm.prank(merchant);
        vm.expectRevert(NirviaEscrow.NoReturnPending.selector);
        escrow.rejectReturn(orderId, keccak256("x"));
    }

    function test_claimReturnRefund_beforeWindowReverts() public {
        _submitShip();
        _startReturn();
        vm.warp(block.timestamp + RETURN_WINDOW - 1);
        vm.prank(buyer);
        vm.expectRevert(NirviaEscrow.ReturnWindowOpen.selector);
        escrow.claimReturnRefund(orderId);
    }

    function test_claimReturnRefund_noPendingReverts() public {
        _submitShip();
        vm.prank(buyer);
        vm.expectRevert(NirviaEscrow.NoReturnPending.selector);
        escrow.claimReturnRefund(orderId);
    }

    function test_claimReturnRefund_onlyBuyer() public {
        _submitShip();
        _startReturn();
        vm.warp(block.timestamp + RETURN_WINDOW);
        vm.prank(merchant);
        vm.expectRevert(NirviaEscrow.NotBuyer.selector);
        escrow.claimReturnRefund(orderId);
    }

    // Retur pending menahan release sampai diselesaikan.
    function test_release_blockedWhileReturnPending() public {
        _submitShip();
        _startReturn();
        vm.warp(block.timestamp + DISPUTE_WINDOW);
        vm.expectRevert(NirviaEscrow.ReturnPending.selector);
        escrow.release(orderId);
    }

    function test_silentReturnThenReleaseIsNotShipped() public {
        _submitShip();
        _startReturn();
        vm.warp(block.timestamp + RETURN_WINDOW);
        vm.prank(buyer);
        escrow.claimReturnRefund(orderId);
        vm.expectRevert(NirviaEscrow.NotShipped.selector);
        escrow.release(orderId);
    }
}
