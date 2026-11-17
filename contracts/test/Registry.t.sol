// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20Minimal} from "../src/NirviaTypes.sol";
import {NirviaRegistry} from "../src/NirviaRegistry.sol";
import {PqcCall} from "../src/PqcCall.sol";
import {MockFUSD} from "./Mocks.sol";

contract RegistryTest is Test {
    address constant KEY_STATUS = 0x0000000000000000000000000000000000000a02;
    uint256 constant MIN_BOND = 100_000_000; // 100 fUSD, 6 desimal (D1)
    uint256 constant K = 1; // bond agent >= 1x outstanding (D1)
    bytes32 constant HANDLE = keccak256("toko-uji");
    bytes32 constant KEM_REF = keccak256("kem-uji");

    MockFUSD token;
    NirviaRegistry reg;
    address merchant = address(0x1111);
    address agent = address(0x2222);
    address court = address(0xC0);
    address buyer = address(0xB0);

    function pk() internal pure returns (bytes memory) {
        return hex"0102030405";
    }

    function setUp() public {
        token = new MockFUSD();
        reg = new NirviaRegistry(IERC20Minimal(address(token)), MIN_BOND, K, 1 days);
        reg.setCourt(court);
        token.mint(merchant, 1_000_000_000);
        token.mint(agent, 1_000_000_000);
        vm.prank(merchant);
        token.approve(address(reg), type(uint256).max);
        vm.prank(agent);
        token.approve(address(reg), type(uint256).max);
    }

    // Mock pqcKeyStatus. Return sesuai ABI 4 field di docs/spike-verification.md (baris 1).
    function mockKeyStatus(address who, bool registered, bool possessionProven, bytes memory key) internal {
        vm.mockCall(
            KEY_STATUS,
            abi.encodeWithSignature("pqcKeyStatus(address)", who),
            abi.encode(registered, uint8(1), key, possessionProven)
        );
    }

    function registerMerchantOk() internal {
        mockKeyStatus(merchant, true, true, pk());
        vm.prank(merchant);
        reg.registerMerchant(HANDLE, KEM_REF, MIN_BOND);
    }

    function test_registerMerchant_requiresPossession() public {
        mockKeyStatus(merchant, true, false, pk()); // registered = true, possessionProven = false
        vm.prank(merchant);
        vm.expectRevert(NirviaRegistry.PossessionNotProven.selector);
        reg.registerMerchant(HANDLE, KEM_REF, MIN_BOND);
    }

    function test_registerMerchant_notRegisteredKeyRejected() public {
        mockKeyStatus(merchant, false, false, "");
        vm.prank(merchant);
        vm.expectRevert(NirviaRegistry.PossessionNotProven.selector);
        reg.registerMerchant(HANDLE, KEM_REF, MIN_BOND);
    }

    function test_registerMerchant_bondBelowMinReverts() public {
        mockKeyStatus(merchant, true, true, pk());
        vm.prank(merchant);
        vm.expectRevert(NirviaRegistry.BondBelowMin.selector);
        reg.registerMerchant(HANDLE, KEM_REF, MIN_BOND - 1);
    }

    function test_registerMerchant_ok() public {
        registerMerchantOk();
        assertTrue(reg.isActive(merchant));
        assertEq(reg.bondOf(merchant), MIN_BOND);
        assertEq(reg.pubkeyOf(merchant), pk());
        assertEq(token.balanceOf(address(reg)), MIN_BOND);
    }

    function test_registerAgent_ok() public {
        mockKeyStatus(agent, true, true, pk());
        vm.prank(agent);
        reg.registerAgent(HANDLE, KEM_REF, MIN_BOND);
        assertTrue(reg.isActive(agent));
    }

    function test_registerTwiceReverts() public {
        registerMerchantOk();
        mockKeyStatus(merchant, true, true, pk());
        vm.prank(merchant);
        vm.expectRevert(NirviaRegistry.AlreadyRegistered.selector);
        reg.registerMerchant(HANDLE, KEM_REF, MIN_BOND);
    }

    function test_unregisteredNotActive() public view {
        assertFalse(reg.isActive(buyer));
    }

    function test_slashBelowMin_suspends() public {
        registerMerchantOk();
        vm.prank(court);
        reg.slash(merchant, 1, buyer); // bond turun di bawah MIN_BOND
        assertFalse(reg.isActive(merchant));
        assertEq(token.balanceOf(buyer), 1);
    }

    function test_slash_onlyCourt() public {
        registerMerchantOk();
        vm.expectRevert(NirviaRegistry.NotCourt.selector);
        reg.slash(merchant, 1, buyer);
    }

    function test_slash_moreThanBondReverts() public {
        registerMerchantOk();
        vm.prank(court);
        vm.expectRevert(NirviaRegistry.SlashExceedsBond.selector);
        reg.slash(merchant, MIN_BOND + 1, buyer);
    }

    function test_requireBondCovers() public {
        registerMerchantOk();
        reg.requireBondCovers(merchant, MIN_BOND); // k = 1: bond >= outstanding, lulus
        vm.expectRevert(NirviaRegistry.BondBelowRequired.selector);
        reg.requireBondCovers(merchant, MIN_BOND + 1);
    }

    function test_topUpBond() public {
        registerMerchantOk();
        vm.prank(merchant);
        reg.topUpBond(5);
        assertEq(reg.bondOf(merchant), MIN_BOND + 5);
    }

    function test_topUpBond_unregisteredReverts() public {
        vm.prank(buyer);
        vm.expectRevert(NirviaRegistry.NotRegistered.selector);
        reg.topUpBond(5);
    }

    function test_setCourt_onlyDeployerOnce() public {
        vm.prank(buyer);
        vm.expectRevert(NirviaRegistry.NotDeployer.selector);
        reg.setCourt(address(0xDD));
        vm.expectRevert(NirviaRegistry.CourtAlreadySet.selector);
        reg.setCourt(address(0xDD));
    }

    // R4: precompile pqcKeyStatus mati mengembalikan 0x, dan itu harus gagal, bukan lolos.
    function test_R4_keyStatusEmptyReverts() public {
        vm.etch(KEY_STATUS, hex""); // precompile mati: return 0x
        vm.prank(merchant);
        vm.expectRevert(PqcCall.PqcCallFailed.selector);
        reg.registerMerchant(HANDLE, KEM_REF, MIN_BOND);
    }
}
