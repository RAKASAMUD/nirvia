// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Mandate, Cart, ShipClaim, IERC20Minimal, NirviaTypes} from "./NirviaTypes.sol";
import {NirviaRegistry} from "./NirviaRegistry.sol";
import {PqcCall} from "./PqcCall.sol";

// Escrow pembelian oleh agent. Keputusan uang hanya di sini (PRD §4.2).
// Aturan: nominal ERC-20 dari cart bertanda tangan (R1), tanpa permit (R2), penerima selalu cart.merchant (R3).
contract NirviaEscrow {
    enum State { None, Open, Shipped, Released, Refunded }

    struct Order {
        address buyer;
        address agent;
        address merchant;
        uint256 total;
        uint64 shipBy;
        uint64 paidAt;
        uint64 shippedAt;
        bytes32 intentHash;
        bytes32 cartHash;
        bytes32 shipHash; // keccak256(shipMsg) klaim kirim yang sudah diverifikasi; 0 kalau belum ada klaim
        State state;
    }

    error NotMandatedAgent();
    error InvalidMandateSignature();
    error MandateExpired();
    error NonceUsed();
    error AgentNotActive();
    error IntentMismatch();
    error InvalidCartSignature();
    error MerchantNotActive();
    error MerchantNotAllowed();
    error ExceedsMaxTotal();
    error ExceedsMaxUnitPrice();
    error QuantityMismatch();
    error AttributeMismatch();
    error DeliverByExceeded();
    error CartNonceUsed();
    error TransferFailed();
    error NotOpen();
    error AlreadyShipped();
    error InvalidShipSignature();
    error NotShipped();
    error DisputeWindowOpen();
    error ShipWindowOpen();
    error NotDeployer();
    error CourtAlreadySet();
    error OnlyCourt();
    error NotRefundable();

    event OrderOpened(uint256 indexed orderId, address indexed buyer, address indexed merchant, uint256 total);
    event ShipClaimSubmitted(uint256 indexed orderId, uint64 shippedAt);
    event Released(uint256 indexed orderId, address indexed merchant, uint256 total);
    event Refunded(uint256 indexed orderId, address indexed buyer, uint256 total);

    NirviaRegistry public immutable registry;
    IERC20Minimal public immutable token;
    uint64 public immutable disputeWindow;
    address public immutable deployer;
    address public court; // diset sekali oleh deployer setelah Court di-deploy
    uint256 public nextOrderId = 1;

    mapping(address => mapping(bytes32 => bool)) public usedNonce; // buyer => nonce mandat
    mapping(address => mapping(bytes32 => bool)) public usedCartNonce; // merchant => cartNonce
    mapping(address => uint256) public outstanding; // agent => total order yang masih terbuka
    mapping(uint256 => Order) internal orders;

    constructor(NirviaRegistry _registry, IERC20Minimal _token, uint64 _disputeWindow) {
        registry = _registry;
        token = _token;
        disputeWindow = _disputeWindow;
        deployer = msg.sender;
    }

    // Satu kali, oleh deployer.
    function setCourt(address _court) external {
        if (msg.sender != deployer) revert NotDeployer();
        if (court != address(0)) revert CourtAlreadySet();
        court = _court;
    }

    // Dipanggil Court saat sengketa diputus refund. Hanya untuk order yang belum selesai.
    function courtRefund(uint256 orderId) external {
        if (msg.sender != court) revert OnlyCourt();
        Order storage o = orders[orderId];
        if (o.state != State.Open && o.state != State.Shipped) revert NotRefundable();
        o.state = State.Refunded;
        outstanding[o.agent] -= o.total;
        if (!token.transfer(o.buyer, o.total)) revert TransferFailed();
        emit Refunded(orderId, o.buyer, o.total);
    }

    // Urutan pengecekan sesuai plan (Task 5). Jangan tambah pengecekan lain di sini.
    function openOrder(
        bytes calldata mandateMsg,
        bytes calldata mandateSig,
        bytes calldata buyerPk,
        bytes calldata cartMsg,
        bytes calldata cartSig
    ) external returns (uint256 orderId) {
        Mandate memory m = abi.decode(mandateMsg, (Mandate));
        Cart memory c = abi.decode(cartMsg, (Cart));

        // 1. Pengirim harus agent yang ditunjuk mandat.
        if (msg.sender != m.agent) revert NotMandatedAgent();
        // 2. Domain: escrow dan chainId di mandat dan keranjang harus cocok dengan kontrak ini.
        NirviaTypes.requireDomain(address(this), block.chainid, m.escrow, m.chainId);
        NirviaTypes.requireDomain(address(this), block.chainid, c.escrow, c.chainId);
        // 3. Kunci pembeli cocok dengan hash di mandat, dan tanda tangan mandat valid.
        if (keccak256(buyerPk) != m.buyerKeyHash || !PqcCall.verify(buyerPk, mandateSig, mandateMsg)) {
            revert InvalidMandateSignature();
        }
        // 4. Mandat belum kedaluwarsa dan nonce belum dipakai.
        if (block.timestamp > m.expiry) revert MandateExpired();
        if (usedNonce[m.buyer][m.nonce]) revert NonceUsed();
        usedNonce[m.buyer][m.nonce] = true;
        // 5. Agent aktif dan bond-nya menutup outstanding ditambah total keranjang ini.
        if (!registry.isActive(m.agent)) revert AgentNotActive();
        registry.requireBondCovers(m.agent, outstanding[m.agent] + c.total);
        // 6. Keranjang terikat ke mandat ini.
        if (c.intentHash != keccak256(mandateMsg)) revert IntentMismatch();
        // 7. Keranjang ditandatangani merchant (kunci dari Registry).
        if (!PqcCall.verify(registry.pubkeyOf(c.merchant), cartSig, cartMsg)) revert InvalidCartSignature();
        // 8. Merchant aktif dan (kalau allowlist tidak kosong) ada di dalamnya.
        if (!registry.isActive(c.merchant)) revert MerchantNotActive();
        if (m.merchantAllowlist.length != 0 && !_contains(m.merchantAllowlist, c.merchant)) {
            revert MerchantNotAllowed();
        }
        // 9. Batas mandat: total, harga satuan, jumlah, atribut, tenggat kirim.
        if (c.total > m.maxTotal) revert ExceedsMaxTotal();
        if (c.unitPrice > m.maxUnitPrice) revert ExceedsMaxUnitPrice();
        if (c.qty != m.quantity) revert QuantityMismatch();
        if (c.attributesHash != m.attributesHash) revert AttributeMismatch();
        if (c.shipBy > m.deliverBy) revert DeliverByExceeded();
        // 10. Nonce keranjang belum dipakai untuk merchant ini.
        if (usedCartNonce[c.merchant][c.cartNonce]) revert CartNonceUsed();
        usedCartNonce[c.merchant][c.cartNonce] = true;
        // 11. Dana ditarik dari pembeli sebesar total keranjang (R1). Tidak ada argumen jumlah dari agent.
        if (!token.transferFrom(m.buyer, address(this), c.total)) revert TransferFailed();

        outstanding[m.agent] += c.total;
        orderId = nextOrderId++;
        orders[orderId] = Order({
            buyer: m.buyer,
            agent: m.agent,
            merchant: c.merchant,
            total: c.total,
            shipBy: c.shipBy,
            paidAt: uint64(block.timestamp),
            shippedAt: 0,
            intentHash: c.intentHash,
            cartHash: keccak256(cartMsg),
            shipHash: bytes32(0),
            state: State.Open
        });
        emit OrderOpened(orderId, m.buyer, c.merchant, c.total);
    }

    // Merchant menandatangani klaim kirim. Siapa pun boleh menyampaikannya; yang diperiksa adalah tanda tangan merchant.
    function submitShipClaim(uint256 orderId, bytes calldata shipMsg, bytes calldata shipSig) external {
        Order storage o = orders[orderId];
        if (o.state == State.Shipped) revert AlreadyShipped();
        if (o.state != State.Open) revert NotOpen();
        ShipClaim memory s = abi.decode(shipMsg, (ShipClaim));
        if (s.orderId != orderId || s.cartHash != o.cartHash) revert IntentMismatch();
        if (!PqcCall.verify(registry.pubkeyOf(o.merchant), shipSig, shipMsg)) revert InvalidShipSignature();
        o.shippedAt = s.shippedAt;
        o.shipHash = keccak256(shipMsg);
        o.state = State.Shipped;
        emit ShipClaimSubmitted(orderId, s.shippedAt);
    }

    // Dana cair ke cart.merchant (R3) setelah jendela sengketa lewat sejak klaim kirim. Boleh dipanggil siapa saja.
    // Sengketa diputus atomik di Court (D10), jadi tidak ada sengketa terbuka yang perlu dicek di sini.
    function release(uint256 orderId) external {
        Order storage o = orders[orderId];
        if (o.state != State.Shipped) revert NotShipped();
        if (block.timestamp < uint256(o.shippedAt) + disputeWindow) revert DisputeWindowOpen();
        o.state = State.Released;
        outstanding[o.agent] -= o.total;
        if (!token.transfer(o.merchant, o.total)) revert TransferFailed();
        emit Released(orderId, o.merchant, o.total);
    }

    // Dana kembali ke pembeli kalau merchant tidak mengirim sampai shipBy lewat dan tidak ada klaim kirim.
    function refundUnshipped(uint256 orderId) external {
        Order storage o = orders[orderId];
        if (o.state == State.Shipped) revert AlreadyShipped();
        if (o.state != State.Open) revert NotOpen();
        if (block.timestamp <= o.shipBy) revert ShipWindowOpen();
        o.state = State.Refunded;
        outstanding[o.agent] -= o.total;
        if (!token.transfer(o.buyer, o.total)) revert TransferFailed();
        emit Refunded(orderId, o.buyer, o.total);
    }

    function stateOf(uint256 orderId) external view returns (State) {
        return orders[orderId].state;
    }

    function orderOf(uint256 orderId) external view returns (Order memory) {
        return orders[orderId];
    }

    function _contains(address[] memory list, address who) internal pure returns (bool) {
        for (uint256 i = 0; i < list.length; i++) {
            if (list[i] == who) return true;
        }
        return false;
    }
}
