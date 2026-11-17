// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20Minimal} from "../src/NirviaTypes.sol";

// Mock pqcVerify (0x...0a01) untuk tes logika kontrak. Tanda tangan valid kalau bukan satu byte 0x00.
// Tanda tangan ML-DSA-87 nyata diuji di Task 16 (testnet) dan Task 14 (browser).
contract PqcVerifyMock {
    fallback() external {
        (, bytes memory sig,) = abi.decode(msg.data[4:], (bytes, bytes, bytes));
        bool ok = !(sig.length == 1 && sig[0] == 0x00);
        assembly {
            mstore(0, ok)
            return(0, 32)
        }
    }
}

// Token uji untuk bond dan escrow. Bukan fUSD resmi: fUSD resmi dipakai di testnet (Task 16).
contract MockFUSD is IERC20Minimal {
    mapping(address => uint256) internal _bal;
    mapping(address => mapping(address => uint256)) internal _allow;

    function mint(address to, uint256 amount) external {
        _bal[to] += amount;
    }

    function balanceOf(address who) external view returns (uint256) {
        return _bal[who];
    }

    function allowance(address owner, address spender) external view returns (uint256) {
        return _allow[owner][spender];
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        _allow[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _bal[msg.sender] -= amount;
        _bal[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        if (from != msg.sender) {
            _allow[from][msg.sender] -= amount;
        }
        _bal[from] -= amount;
        _bal[to] += amount;
        return true;
    }
}
