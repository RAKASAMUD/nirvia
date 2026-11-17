// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20Minimal} from "./NirviaTypes.sol";
import {NirviaRegistry} from "./NirviaRegistry.sol";
import {NirviaEscrow} from "./NirviaEscrow.sol";

// Sengketa diputus dalam satu tx (D10). Putusan murni dari kontrak, tanpa AI (R5, PRD §2.4).
// Deposit dan denda: D1 (nilai di konstruktor), D2 (denda dan deposit sah ke pembeli, deposit hangus ke merchant).
contract NirviaCourt {
    // D7 default: clause CartViolatesMandate tidak dibuat. Hanya NotShippedOrLate.
    enum Clause { NotShippedOrLate }
    enum Outcome { Rejected, RefundBuyerMerchantFined }

    error TooEarly();
    error RevealMismatch();
    error AlreadyDisputed();
    error NotDisputable();
    error DepositTransferFailed();
    error PayoutFailed();

    event DisputeResolved(uint256 indexed orderId, Outcome outcome, uint256 fine);

    NirviaEscrow public immutable escrow;
    NirviaRegistry public immutable registry;
    IERC20Minimal public immutable token;
    uint256 public immutable deposit;
    uint256 public immutable merchantFine;
    mapping(uint256 => bool) public disputed;

    constructor(
        NirviaEscrow _escrow,
        NirviaRegistry _registry,
        IERC20Minimal _token,
        uint256 _deposit,
        uint256 _merchantFine
    ) {
        escrow = _escrow;
        registry = _registry;
        token = _token;
        deposit = _deposit;
        merchantFine = _merchantFine;
    }

    // Reveal: mandat dan keranjang harus cocok dengan hash di escrow. Klaim kirim harus cocok dengan hash klaim
    // yang sudah diverifikasi escrow (kosong kalau tidak ada klaim).
    function openDispute(
        uint256 orderId,
        Clause clause,
        bytes calldata mandateMsg,
        bytes calldata cartMsg,
        bytes calldata shipMsg
    ) external returns (Outcome outcome) {
        clause; // hanya NotShippedOrLate di MVP (D7)
        if (disputed[orderId]) revert AlreadyDisputed();
        NirviaEscrow.Order memory o = escrow.orderOf(orderId);
        if (o.state != NirviaEscrow.State.Open && o.state != NirviaEscrow.State.Shipped) revert NotDisputable();
        if (keccak256(mandateMsg) != o.intentHash || keccak256(cartMsg) != o.cartHash) revert RevealMismatch();
        bool hasClaim = o.shipHash != bytes32(0);
        if (hasClaim ? keccak256(shipMsg) != o.shipHash : shipMsg.length != 0) revert RevealMismatch();

        outcome = verdict(hasClaim, o.shipBy, o.shippedAt, uint64(block.timestamp)); // revert TooEarly kalau belum waktunya
        disputed[orderId] = true;
        if (!token.transferFrom(o.buyer, address(this), deposit)) revert DepositTransferFailed();

        uint256 fine = 0;
        if (outcome == Outcome.RefundBuyerMerchantFined) {
            escrow.courtRefund(orderId);
            // Denda tetap, dipotong sampai habis kalau bond merchant lebih kecil (D1, D2).
            uint256 bond = registry.bondOf(o.merchant);
            fine = merchantFine < bond ? merchantFine : bond;
            registry.slash(o.merchant, fine, o.buyer);
            if (!token.transfer(o.buyer, deposit)) revert PayoutFailed(); // deposit sah dikembalikan
        } else {
            if (!token.transfer(o.merchant, deposit)) revert PayoutFailed(); // deposit hangus ke merchant (D2)
        }
        emit DisputeResolved(orderId, outcome, fine);
    }

    // Spesifikasi putusan (oracle). Dipakai fuzz dan openDispute.
    function verdict(bool hasClaim, uint64 shipBy, uint64 shippedAt, uint64 nowTs) public pure returns (Outcome) {
        if (!hasClaim) {
            if (nowTs <= shipBy) revert TooEarly();
            return Outcome.RefundBuyerMerchantFined;
        }
        return shippedAt > shipBy ? Outcome.RefundBuyerMerchantFined : Outcome.Rejected;
    }
}
