// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Mandate, Cart, IERC20Minimal, NirviaTypes} from "../src/NirviaTypes.sol";
import {NirviaRegistry} from "../src/NirviaRegistry.sol";
import {NirviaEscrow} from "../src/NirviaEscrow.sol";
import {PqcVerifyMock, MockFUSD} from "./Mocks.sol";

// Tes urutan pengecekan openOrder (1–11, plan Task 5) dan A1–A4, A9.
contract EscrowTest is Test {
    address constant PQC_VERIFY = 0x0000000000000000000000000000000000000a01;
    address constant KEY_STATUS = 0x0000000000000000000000000000000000000a02;
    uint256 constant MIN_BOND = 100_000_000; // 100 fUSD (D1)
    uint256 constant CHAIN = 9800;

    MockFUSD token;
    NirviaRegistry reg;
    NirviaEscrow escrow;

    address buyer = address(0xB0);
    address agent = address(0xA6);
    address stranger = address(0x5555);
    address merchant = address(0xE1);
    address otherMerchant = address(0xE2);
    address court = address(0xC0);

    bytes pkBuyer = hex"aabbccdd";
    bytes pkMerchant = hex"11223344";
    bytes sigOk = hex"01";
    bytes sigBad = hex"00";
    bytes32 constant HANDLE = keccak256("toko");
    bytes32 constant KEM = keccak256("kem");

    function setUp() public {
        vm.chainId(CHAIN);
        vm.warp(1_700_000_000);
        vm.etch(PQC_VERIFY, type(PqcVerifyMock).runtimeCode);

        token = new MockFUSD();
        reg = new NirviaRegistry(IERC20Minimal(address(token)), MIN_BOND, 1, 1 days);
        reg.setCourt(court);
        escrow = new NirviaEscrow(reg, IERC20Minimal(address(token)), 3 days, 7 days);
        reg.setEscrow(address(escrow));

        _party(merchant, pkMerchant, false);
        _party(otherMerchant, hex"55667788", false);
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

    function _mandate(bytes32 nonce) internal view returns (Mandate memory m) {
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
        m.nonce = nonce;
    }

    function _cart(Mandate memory m, bytes32 cartNonce) internal view returns (Cart memory c) {
        c.escrow = address(escrow);
        c.chainId = CHAIN;
        c.merchant = merchant;
        c.intentHash = keccak256(abi.encode(m));
        c.total = 2_000_000;
        c.unitPrice = 2_000_000;
        c.qty = 1;
        c.attributesHash = keccak256("size=M");
        c.shipBy = uint64(block.timestamp + 3 days);
        c.cartNonce = cartNonce;
    }

    function _open(address sender, Mandate memory m, Cart memory c) internal returns (uint256) {
        vm.prank(sender);
        return escrow.openOrder(abi.encode(m), sigOk, pkBuyer, abi.encode(c), sigOk);
    }

    function _openOk(bytes32 nonce, bytes32 cartNonce) internal returns (uint256) {
        Mandate memory m = _mandate(nonce);
        return _open(agent, m, _cart(m, cartNonce));
    }

    // Gas (Task 9): openOrder ≤ 1.000.000. Pengukuran di mock, bukan testnet (angka testnet di Task 19).
    function test_gas_openOrder_le_1M() public {
        Mandate memory m = _mandate(keccak256("ng"));
        Cart memory c = _cart(m, keccak256("cg"));
        bytes memory mMsg = abi.encode(m);
        bytes memory cMsg = abi.encode(c);
        vm.prank(agent);
        uint256 g0 = gasleft();
        escrow.openOrder(mMsg, sigOk, pkBuyer, cMsg, sigOk);
        uint256 used = g0 - gasleft();
        assertLe(used, 1_000_000);
    }

    // Urutan 1–11 dan kasus sukses
    function test_happyPath_opensOrder() public {
        uint256 id = _openOk(keccak256("n1"), keccak256("c1"));
        assertEq(id, 1);
        assertEq(uint8(escrow.stateOf(id)), uint8(NirviaEscrow.State.Open));
        assertEq(escrow.outstanding(agent), 2_000_000);
        assertEq(token.balanceOf(address(escrow)), 2_000_000);
    }

    // Check 1
    function test_check1_notMandatedAgentReverts() public {
        Mandate memory m = _mandate(keccak256("n1"));
        Cart memory c = _cart(m, keccak256("c1"));
        vm.expectRevert(NirviaEscrow.NotMandatedAgent.selector);
        _open(buyer, m, c);
    }

    // Check 2: domain untuk mandat dan keranjang
    function test_check2_wrongEscrowInMandateReverts() public {
        Mandate memory m = _mandate(keccak256("n1"));
        m.escrow = address(0xBAD);
        Cart memory c = _cart(m, keccak256("c1"));
        vm.expectRevert(NirviaTypes.WrongDomain.selector);
        _open(agent, m, c);
    }

    function test_check2_wrongChainInCartReverts() public {
        Mandate memory m = _mandate(keccak256("n1"));
        Cart memory c = _cart(m, keccak256("c1"));
        c.chainId = 1;
        vm.expectRevert(NirviaTypes.WrongDomain.selector);
        _open(agent, m, c);
    }

    // Check 3: kunci pembeli dan tanda tangan mandat
    function test_check3_invalidMandateSignatureReverts() public {
        Mandate memory m = _mandate(keccak256("n1"));
        Cart memory c = _cart(m, keccak256("c1"));
        vm.prank(agent);
        vm.expectRevert(NirviaEscrow.InvalidMandateSignature.selector);
        escrow.openOrder(abi.encode(m), sigBad, pkBuyer, abi.encode(c), sigOk);
    }

    function test_check3_wrongBuyerKeyReverts() public {
        Mandate memory m = _mandate(keccak256("n1"));
        Cart memory c = _cart(m, keccak256("c1"));
        vm.prank(agent);
        vm.expectRevert(NirviaEscrow.InvalidMandateSignature.selector);
        escrow.openOrder(abi.encode(m), sigOk, hex"deadbeef", abi.encode(c), sigOk);
    }

    // Check 4: kedaluwarsa dan nonce mandat
    function test_check4_mandateExpiredReverts() public {
        Mandate memory m = _mandate(keccak256("n1"));
        Cart memory c = _cart(m, keccak256("c1"));
        vm.warp(uint256(m.expiry) + 1);
        vm.expectRevert(NirviaEscrow.MandateExpired.selector);
        _open(agent, m, c);
    }

    function test_check4_nonceUsedReverts() public {
        _openOk(keccak256("n1"), keccak256("c1"));
        Mandate memory m = _mandate(keccak256("n1"));
        vm.expectRevert(NirviaEscrow.NonceUsed.selector);
        _open(agent, m, _cart(m, keccak256("c2")));
    }

    // Check 5: agent aktif dan bond menutup outstanding
    function test_check5_agentNotActiveReverts() public {
        Mandate memory m = _mandate(keccak256("n1"));
        m.agent = stranger;
        Cart memory c = _cart(m, keccak256("c1"));
        vm.expectRevert(NirviaEscrow.AgentNotActive.selector);
        _open(stranger, m, c);
    }

    function test_check5_bondBelowRequiredReverts() public {
        Mandate memory m = _mandate(keccak256("n1"));
        m.maxTotal = 200_000_000;
        m.maxUnitPrice = 200_000_000;
        Cart memory c = _cart(m, keccak256("c1"));
        c.total = 150_000_000; // agent bond 100 fUSD < 150 fUSD
        c.unitPrice = 150_000_000;
        vm.expectRevert(NirviaRegistry.BondBelowRequired.selector);
        _open(agent, m, c);
    }

    function test_check5_outstandingCountsOpenOrders() public {
        Mandate memory m1 = _mandate(keccak256("n1"));
        m1.maxTotal = 200_000_000;
        m1.maxUnitPrice = 200_000_000;
        Cart memory c1 = _cart(m1, keccak256("c1"));
        c1.total = 60_000_000;
        c1.unitPrice = 60_000_000;
        _open(agent, m1, c1);
        assertEq(escrow.outstanding(agent), 60_000_000);

        Mandate memory m2 = _mandate(keccak256("n2"));
        m2.maxTotal = 200_000_000;
        m2.maxUnitPrice = 200_000_000;
        Cart memory c2 = _cart(m2, keccak256("c2"));
        c2.total = 60_000_000; // 60 + 60 = 120 > bond 100
        c2.unitPrice = 60_000_000;
        vm.expectRevert(NirviaRegistry.BondBelowRequired.selector);
        _open(agent, m2, c2);
    }

    // Check 6: keranjang terikat ke mandat (A4)
    function test_A4_intentMismatchReverts() public {
        Mandate memory m = _mandate(keccak256("n1"));
        Cart memory c = _cart(m, keccak256("c1"));
        c.intentHash = keccak256("mandat-lain");
        vm.expectRevert(NirviaEscrow.IntentMismatch.selector);
        _open(agent, m, c);
    }

    // Check 7: tanda tangan keranjang dari merchant (A9)
    function test_A9_forgedCartSignatureReverts() public {
        Mandate memory m = _mandate(keccak256("n1"));
        Cart memory c = _cart(m, keccak256("c1"));
        vm.prank(agent);
        vm.expectRevert(NirviaEscrow.InvalidCartSignature.selector);
        escrow.openOrder(abi.encode(m), sigOk, pkBuyer, abi.encode(c), sigBad);
    }

    // Check 8: merchant aktif dan allowlist (A2)
    function test_A2_merchantNotActiveReverts() public {
        vm.prank(court);
        reg.slash(merchant, MIN_BOND, buyer); // bond jadi 0, merchant suspended
        Mandate memory m = _mandate(keccak256("n1"));
        vm.expectRevert(NirviaEscrow.MerchantNotActive.selector);
        _open(agent, m, _cart(m, keccak256("c1")));
    }

    function test_A2_merchantNotAllowedReverts() public {
        Mandate memory m = _mandate(keccak256("n1"));
        m.merchantAllowlist = new address[](1);
        m.merchantAllowlist[0] = otherMerchant;
        vm.expectRevert(NirviaEscrow.MerchantNotAllowed.selector);
        _open(agent, m, _cart(m, keccak256("c1")));
    }

    function test_A2_merchantInAllowlistOk() public {
        Mandate memory m = _mandate(keccak256("n1"));
        m.merchantAllowlist = new address[](2);
        m.merchantAllowlist[0] = otherMerchant;
        m.merchantAllowlist[1] = merchant;
        _open(agent, m, _cart(m, keccak256("c1")));
    }

    // Check 9: batas mandat (A1, A3)
    function test_A1_exceedsMaxTotalReverts() public {
        Mandate memory m = _mandate(keccak256("n1"));
        Cart memory c = _cart(m, keccak256("c1"));
        c.total = m.maxTotal + 1;
        vm.expectRevert(NirviaEscrow.ExceedsMaxTotal.selector);
        _open(agent, m, c);
    }

    function test_check9_exceedsMaxUnitPriceReverts() public {
        Mandate memory m = _mandate(keccak256("n1"));
        m.maxUnitPrice = 1_000_000;
        vm.expectRevert(NirviaEscrow.ExceedsMaxUnitPrice.selector);
        _open(agent, m, _cart(m, keccak256("c1")));
    }

    function test_check9_quantityMismatchReverts() public {
        Mandate memory m = _mandate(keccak256("n1"));
        Cart memory c = _cart(m, keccak256("c1"));
        c.qty = 2;
        vm.expectRevert(NirviaEscrow.QuantityMismatch.selector);
        _open(agent, m, c);
    }

    function test_A3_attributeMismatchReverts() public {
        Mandate memory m = _mandate(keccak256("n1"));
        Cart memory c = _cart(m, keccak256("c1"));
        c.attributesHash = keccak256("size=L");
        vm.expectRevert(NirviaEscrow.AttributeMismatch.selector);
        _open(agent, m, c);
    }

    function test_check9_deliverByExceededReverts() public {
        Mandate memory m = _mandate(keccak256("n1"));
        Cart memory c = _cart(m, keccak256("c1"));
        c.shipBy = m.deliverBy + 1;
        vm.expectRevert(NirviaEscrow.DeliverByExceeded.selector);
        _open(agent, m, c);
    }

    // Check 10: nonce keranjang per merchant (A4)
    function test_A4_cartNonceUsedReverts() public {
        _openOk(keccak256("n1"), keccak256("c1"));
        Mandate memory m2 = _mandate(keccak256("n2"));
        vm.expectRevert(NirviaEscrow.CartNonceUsed.selector);
        _open(agent, m2, _cart(m2, keccak256("c1")));
    }
}
