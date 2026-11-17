// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// SPIKE S4 only. Not production code. Models openOrder: two ML-DSA-87 checks through
// the pqcVerify precompile (0x...0a01), then one ERC-20 transferFrom into escrow.
interface IQorePQC {
    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external view returns (bool valid);
}

interface IERC20Minimal {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

contract SpikeEscrow {
    address public constant PQC_VERIFY = 0x0000000000000000000000000000000000000a01;
    IERC20Minimal public immutable token;
    mapping(bytes32 => bool) public orderUsed;

    struct Signed {
        bytes pubkey;     // ML-DSA-87 public key, 2592 bytes
        bytes signature;  // ML-DSA-87 signature, 4627 bytes
        bytes message;    // signed bytes
    }

    event OrderOpened(bytes32 indexed orderId, address indexed buyer, uint256 total);

    error PqcCallFailed();
    error PqcInvalidSignature();
    error OrderReplay();
    error TransferFailed();

    constructor(IERC20Minimal _token) {
        token = _token;
    }

    // Typed check: an inactive precompile returns 0x, so the return length is checked before decoding.
    function _requireValid(Signed calldata s) internal view {
        (bool ok, bytes memory ret) =
            PQC_VERIFY.staticcall(abi.encodeCall(IQorePQC.pqcVerify, (s.pubkey, s.signature, s.message)));
        if (!ok || ret.length != 32) revert PqcCallFailed();
        if (!abi.decode(ret, (bool))) revert PqcInvalidSignature();
    }

    function openOrder(Signed calldata intent, Signed calldata cart, uint256 total)
        external
        returns (bytes32 orderId)
    {
        _requireValid(intent);
        _requireValid(cart);
        orderId = keccak256(abi.encode(intent.message, cart.message));
        if (orderUsed[orderId]) revert OrderReplay();
        orderUsed[orderId] = true;
        if (!token.transferFrom(msg.sender, address(this), total)) revert TransferFailed();
        emit OrderOpened(orderId, msg.sender, total);
    }
}
