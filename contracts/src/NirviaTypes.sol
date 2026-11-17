// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// Mandate: dibuat pembeli, ditandatangani ML-DSA-87. Escrow dan chainId mengikat domain (cegah replay lintas kontrak/chain).
struct Mandate {
    address escrow;          // domain: alamat kontrak Escrow
    uint256 chainId;         // domain: 9800
    address buyer;
    address agent;
    bytes32 buyerKeyHash;    // keccak256(buyerPk)
    uint256 maxTotal;
    uint256 maxUnitPrice;
    uint32 quantity;
    address[] merchantAllowlist; // kosong = semua merchant terdaftar
    bytes32 attributesHash;  // hash requiredAttributes (A-2)
    uint64 deliverBy;
    uint64 expiry;
    bytes32 nonce;
}

// Cart: dibuat merchant, ditandatangani ML-DSA-87. Escrow hanya membayar ke cart.merchant.
struct Cart {
    address escrow;
    uint256 chainId;
    address merchant;
    bytes32 intentHash;      // keccak256(mandateMsg)
    uint256 total;
    uint256 unitPrice;
    uint32 qty;
    bytes32 attributesHash;
    uint64 shipBy;
    bytes32 cartNonce;
}

struct ShipClaim {
    uint256 orderId;
    bytes32 cartHash;        // keccak256(cartMsg)
    string courier;
    string waybill;
    uint64 shippedAt;
}

interface IERC20Minimal {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
}

library NirviaTypes {
    error WrongDomain();

    // Domain binding: escrow dan chainId di pesan harus sama dengan nilai yang diharapkan kontrak.
    function requireDomain(address expectedEscrow, uint256 expectedChainId, address escrow, uint256 chainId) internal pure {
        if (escrow != expectedEscrow || chainId != expectedChainId) revert WrongDomain();
    }
}
