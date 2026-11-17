// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20Minimal} from "../src/NirviaTypes.sol";
import {NirviaRegistry} from "../src/NirviaRegistry.sol";
import {NirviaEscrow} from "../src/NirviaEscrow.sol";
import {NirviaCourt} from "../src/NirviaCourt.sol";

// Deploy ke QoreChain testnet. Semua nilai ekonomi dari env (D1, D2, D3). Tidak ada hardcode.
contract Deploy is Script {
    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address token = vm.envAddress("TOKEN");
        uint256 minBond = vm.envUint("MIN_BOND");
        uint256 k = vm.envUint("K");
        uint64 withdrawDelay = uint64(vm.envUint("WITHDRAW_DELAY"));
        uint256 deposit = vm.envUint("DEPOSIT");
        uint256 merchantFine = vm.envUint("MERCHANT_FINE");
        uint64 disputeWindow = uint64(vm.envUint("DISPUTE_WINDOW"));
        uint64 returnWindow = uint64(vm.envUint("RETURN_WINDOW"));

        vm.startBroadcast(pk);
        NirviaRegistry registry = new NirviaRegistry(IERC20Minimal(token), minBond, k, withdrawDelay);
        NirviaEscrow escrow = new NirviaEscrow(registry, IERC20Minimal(token), disputeWindow, returnWindow);
        NirviaCourt court = new NirviaCourt(escrow, registry, IERC20Minimal(token), deposit, merchantFine);
        registry.setEscrow(address(escrow));
        registry.setCourt(address(court));
        escrow.setCourt(address(court));
        vm.stopBroadcast();

        console2.log("registry", address(registry));
        console2.log("escrow", address(escrow));
        console2.log("court", address(court));
    }
}
