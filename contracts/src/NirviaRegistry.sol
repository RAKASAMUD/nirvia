// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20Minimal} from "./NirviaTypes.sol";
import {PqcCall} from "./PqcCall.sol";

// Registry merchant dan agent: bond fUSD, kunci PQC merchant (dengan bukti kepemilikan), status aktif.
// minBond dan k diberikan saat deploy (D1). Tidak ada hardcode nilai ekonomi di sini.
contract NirviaRegistry {
    address internal constant PQC_KEY_STATUS = 0x0000000000000000000000000000000000000a02;

    error PossessionNotProven();
    error BondBelowMin();
    error BondBelowRequired();
    error NotCourt();
    error NotDeployer();
    error CourtAlreadySet();
    error AlreadyRegistered();
    error NotRegistered();
    error SlashExceedsBond();

    struct Party {
        bool registered;
        bool suspended;
        uint256 bond;
        bytes pubkey;
        bytes32 handle;
        bytes32 kemKeyRef;
    }

    IERC20Minimal public immutable token;
    uint256 public immutable minBond;
    uint256 public immutable k;
    address public immutable deployer;
    address public court;

    mapping(address => Party) internal parties;

    constructor(IERC20Minimal _token, uint256 _minBond, uint256 _k) {
        token = _token;
        minBond = _minBond;
        k = _k;
        deployer = msg.sender;
    }

    // Satu kali, oleh deployer. Court di-deploy setelah Registry.
    function setCourt(address _court) external {
        if (msg.sender != deployer) revert NotDeployer();
        if (court != address(0)) revert CourtAlreadySet();
        court = _court;
    }

    function registerMerchant(bytes32 handle, bytes32 kemKeyRef, uint256 bond) external {
        _register(handle, kemKeyRef, bond);
    }

    function registerAgent(bytes32 handle, bytes32 kemKeyRef, uint256 bond) external {
        _register(handle, kemKeyRef, bond);
    }

    function topUpBond(uint256 amount) external {
        Party storage p = parties[msg.sender];
        if (!p.registered) revert NotRegistered();
        p.bond += amount;
        require(token.transferFrom(msg.sender, address(this), amount), "transferFrom");
    }

    // Dipanggil hanya oleh Court. Potongan dikirim ke `to` (D2).
    function slash(address who, uint256 amount, address to) external {
        if (msg.sender != court) revert NotCourt();
        Party storage p = parties[who];
        if (amount > p.bond) revert SlashExceedsBond();
        p.bond -= amount;
        if (p.bond < minBond) p.suspended = true;
        require(token.transfer(to, amount), "transfer");
    }

    function requireBondCovers(address agent, uint256 outstanding) external view {
        if (parties[agent].bond < k * outstanding) revert BondBelowRequired();
    }

    function isActive(address who) public view returns (bool) {
        Party storage p = parties[who];
        return p.registered && !p.suspended && p.bond >= minBond;
    }

    function pubkeyOf(address who) external view returns (bytes memory) {
        return parties[who].pubkey;
    }

    function bondOf(address who) external view returns (uint256) {
        return parties[who].bond;
    }

    function _register(bytes32 handle, bytes32 kemKeyRef, uint256 bond) internal {
        if (parties[msg.sender].registered) revert AlreadyRegistered();
        (bool registered, bool possessionProven, bytes memory pubkey) = _keyStatus(msg.sender);
        if (!registered || !possessionProven) revert PossessionNotProven();
        if (bond < minBond) revert BondBelowMin();

        Party storage p = parties[msg.sender];
        p.registered = true;
        p.bond = bond;
        p.pubkey = pubkey;
        p.handle = handle;
        p.kemKeyRef = kemKeyRef;
        require(token.transferFrom(msg.sender, address(this), bond), "transferFrom");
    }

    // Return pqcKeyStatus: (bool registered, uint8 algorithmId, bytes pubkey, bool possessionProven).
    // Precompile mati mengembalikan 0x. Panjang di bawah 128 byte (kepala tuple 4 field) dianggap gagal.
    function _keyStatus(address who) internal view returns (bool registered, bool possessionProven, bytes memory pubkey) {
        (bool ok, bytes memory ret) =
            PQC_KEY_STATUS.staticcall(abi.encodeWithSignature("pqcKeyStatus(address)", who));
        if (!ok || ret.length < 128) revert PqcCall.PqcCallFailed();
        (registered, , pubkey, possessionProven) = abi.decode(ret, (bool, uint8, bytes, bool));
    }
}
