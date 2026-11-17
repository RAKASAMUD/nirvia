// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Mandate, Cart, ShipClaim, IERC20Minimal} from "../src/NirviaTypes.sol";
import {NirviaRegistry} from "../src/NirviaRegistry.sol";
import {NirviaEscrow} from "../src/NirviaEscrow.sol";
import {NirviaCourt} from "../src/NirviaCourt.sol";
import {PqcVerifyMock, MockFUSD} from "./Mocks.sol";

// Sengketa (Task 8): A8 dan putusan deterministik. D1: deposit 5 fUSD, denda 20 fUSD. D2: denda dan deposit sah ke pembeli,
// deposit hangus ke merchant.
contract CourtTest is Test {
    address constant PQC_VERIFY = 0x0000000000000000000000000000000000000a01;
    address constant KEY_STATUS = 0x0000000000000000000000000000000000000a02;
    uint256 constant MIN_BOND = 100_000_000;
    uint256 constant CHAIN = 9800;
    uint256 constant DEPOSIT = 5_000_000;
    uint256 constant FINE = 20_000_000;
    uint256 constant TOTAL = 2_000_000;
    bytes32 constant HANDLE = keccak256("toko");
    bytes32 constant KEM = keccak256("kem");

    MockFUSD token;
    NirviaRegistry reg;
    NirviaEscrow escrow;
    NirviaCourt court;
    address buyer = address(0xB0);
    address agent = address(0xA6);
    address merchant = address(0xE1);
    bytes pkBuyer = hex"aabbccdd";
    bytes sigOk = hex"01";

    bytes mMsg;
    bytes cMsg;
    uint64 shipBy;
    uint256 orderId;

    function setUp() public {
        vm.chainId(CHAIN);
        vm.warp(1_700_000_000);
        vm.etch(PQC_VERIFY, type(PqcVerifyMock).runtimeCode);
        token = new MockFUSD();
        reg = new NirviaRegistry(IERC20Minimal(address(token)), MIN_BOND, 1, 1 days);
        escrow = new NirviaEscrow(reg, IERC20Minimal(address(token)), 3 days, 7 days);
        reg.setEscrow(address(escrow));
        court = new NirviaCourt(escrow, reg, IERC20Minimal(address(token)), DEPOSIT, FINE);
        reg.setCourt(address(court));
        escrow.setCourt(address(court));

        _party(merchant, hex"11223344", false);
        _party(agent, hex"99aa", true);
        token.mint(buyer, 1_000_000_000);
        vm.startPrank(buyer);
        token.approve(address(escrow), type(uint256).max);
        token.approve(address(court), type(uint256).max);
        vm.stopPrank();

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

        mMsg = abi.encode(m);
        cMsg = abi.encode(c);
        vm.prank(agent);
        id = escrow.openOrder(mMsg, sigOk, pkBuyer, cMsg, sigOk);
    }

    function _claim(uint64 shippedAt) internal view returns (bytes memory) {
        ShipClaim memory s = ShipClaim({orderId: orderId, cartHash: keccak256(cMsg), courier: "JNE", waybill: "JNE0001", shippedAt: shippedAt});
        return abi.encode(s);
    }

    function _submitClaim(uint64 shippedAt) internal returns (bytes memory claim) {
        claim = _claim(shippedAt);
        escrow.submitShipClaim(orderId, claim, sigOk);
    }

    function _dispute(bytes memory shipMsg) internal returns (NirviaCourt.Outcome) {
        vm.prank(buyer);
        return court.openDispute(orderId, NirviaCourt.Clause.NotShippedOrLate, mMsg, cMsg, shipMsg);
    }

    // A8: pembeli membuka sengketa palsu padahal mandat ditaati dan kirim tepat waktu. Deposit hangus ke merchant (D2).
    function test_A8_falseDispute_depositForfeited() public {
        bytes memory claim = _submitClaim(uint64(block.timestamp)); // tepat waktu, shippedAt <= shipBy
        uint256 escrowBefore = token.balanceOf(address(escrow));
        uint256 merchantBefore = token.balanceOf(merchant);

        NirviaCourt.Outcome o = _dispute(claim);

        assertEq(uint8(o), uint8(NirviaCourt.Outcome.Rejected));
        assertEq(token.balanceOf(address(escrow)), escrowBefore); // escrow tidak berubah
        assertEq(token.balanceOf(merchant) - merchantBefore, DEPOSIT); // deposit hangus ke merchant
        assertEq(uint8(escrow.stateOf(orderId)), uint8(NirviaEscrow.State.Shipped)); // tetap bisa cair
    }

    // Tanpa klaim, sudah lewat shipBy: refund penuh, denda merchant ke pembeli, deposit kembali.
    function test_noClaimAfterShipBy_refundsAndFines() public {
        vm.warp(shipBy + 1);
        uint256 buyerBefore = token.balanceOf(buyer);
        uint256 bondBefore = reg.bondOf(merchant);

        NirviaCourt.Outcome o = _dispute("");

        assertEq(uint8(o), uint8(NirviaCourt.Outcome.RefundBuyerMerchantFined));
        // Pembeli bayar deposit (-DEPOSIT), dapat kembali deposit (+DEPOSIT), refund penuh (+TOTAL), denda (+FINE).
        assertEq(token.balanceOf(buyer) - buyerBefore, TOTAL + FINE);
        assertEq(bondBefore - reg.bondOf(merchant), FINE);
        assertEq(uint8(escrow.stateOf(orderId)), uint8(NirviaEscrow.State.Refunded));
        assertEq(escrow.outstanding(agent), 0);
    }

    // Klaim dengan shippedAt setelah shipBy: dianggap terlambat, refund dan denda.
    function test_lateClaim_refundsAndFines() public {
        bytes memory claim = _submitClaim(shipBy + 1);
        NirviaCourt.Outcome o = _dispute(claim);
        assertEq(uint8(o), uint8(NirviaCourt.Outcome.RefundBuyerMerchantFined));
        assertEq(uint8(escrow.stateOf(orderId)), uint8(NirviaEscrow.State.Refunded));
    }

    function test_tooEarlyReverts() public {
        vm.expectRevert(NirviaCourt.TooEarly.selector);
        _dispute("");
    }

    function test_revealMismatch_mandateReverts() public {
        bytes memory wrong = abi.encode(uint256(1));
        vm.prank(buyer);
        vm.expectRevert(NirviaCourt.RevealMismatch.selector);
        court.openDispute(orderId, NirviaCourt.Clause.NotShippedOrLate, wrong, cMsg, "");
    }

    function test_revealMismatch_claimReverts() public {
        _submitClaim(uint64(block.timestamp));
        vm.prank(buyer);
        vm.expectRevert(NirviaCourt.RevealMismatch.selector);
        court.openDispute(orderId, NirviaCourt.Clause.NotShippedOrLate, mMsg, cMsg, _claim(uint64(block.timestamp) + 1));
    }

    function test_revealMismatch_shipMsgWithoutClaimReverts() public {
        vm.prank(buyer);
        vm.expectRevert(NirviaCourt.RevealMismatch.selector);
        court.openDispute(orderId, NirviaCourt.Clause.NotShippedOrLate, mMsg, cMsg, _claim(0));
    }

    function test_disputeOnce() public {
        vm.warp(shipBy + 1);
        _dispute("");
        vm.prank(buyer);
        vm.expectRevert(NirviaCourt.AlreadyDisputed.selector);
        court.openDispute(orderId, NirviaCourt.Clause.NotShippedOrLate, mMsg, cMsg, "");
    }

    function test_notDisputableAfterRelease() public {
        bytes memory claim = _submitClaim(uint64(block.timestamp));
        vm.warp(block.timestamp + 3 days);
        escrow.release(orderId);
        vm.prank(buyer);
        vm.expectRevert(NirviaCourt.NotDisputable.selector);
        court.openDispute(orderId, NirviaCourt.Clause.NotShippedOrLate, mMsg, cMsg, claim);
    }

    // Bond merchant (5 fUSD) lebih kecil dari denda (20 fUSD): denda dipotong sampai habis, sengketa tetap selesai.
    function test_fineCappedAtBond() public {
        vm.prank(address(court));
        reg.slash(merchant, MIN_BOND - 5_000_000, address(0xDEAD));
        assertEq(reg.bondOf(merchant), 5_000_000);

        vm.warp(shipBy + 1);
        uint256 buyerBefore = token.balanceOf(buyer);
        NirviaCourt.Outcome o = _dispute("");

        assertEq(uint8(o), uint8(NirviaCourt.Outcome.RefundBuyerMerchantFined));
        assertEq(reg.bondOf(merchant), 0);
        assertEq(token.balanceOf(buyer) - buyerBefore, TOTAL + 5_000_000); // refund + bond yang tersisa
    }

    // Gas (Task 9): sengketa diputus dalam satu tx dengan gas ≤ 1.500.000 (refund + denda + deposit).
    function test_gas_dispute_le_1_5M() public {
        vm.warp(shipBy + 1);
        vm.prank(buyer);
        uint256 g0 = gasleft();
        court.openDispute(orderId, NirviaCourt.Clause.NotShippedOrLate, mMsg, cMsg, "");
        uint256 used = g0 - gasleft();
        assertLe(used, 1_500_000);
    }

    function test_onlyCourtCanRefundEscrow() public {
        vm.expectRevert(NirviaEscrow.OnlyCourt.selector);
        escrow.courtRefund(orderId);
    }

    function testFuzz_verdictMatchesSpec(bool hasClaim, uint64 shipBy_, uint64 shippedAt, uint64 nowTs) public view {
        vm.assume(nowTs > shipBy_ || hasClaim);
        NirviaCourt.Outcome got = court.verdict(hasClaim, shipBy_, shippedAt, nowTs);
        NirviaCourt.Outcome want =
            (!hasClaim || shippedAt > shipBy_) ? NirviaCourt.Outcome.RefundBuyerMerchantFined : NirviaCourt.Outcome.Rejected;
        assertEq(uint8(got), uint8(want));
    }
}
