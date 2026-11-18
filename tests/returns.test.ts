import { describe, expect, test } from "vitest";
import { decodeAbiParameters, keccak256, toHex } from "viem";
import { returnMessage, returnStage } from "@/lib/chain/returns";

const cartHash = keccak256(toHex("cart"));

describe("pesan retur", () => {
  test("sama dengan abi.encode(orderId, cartHash) di NirviaEscrow.startReturn", () => {
    const msg = returnMessage(7n, cartHash);
    expect(msg.length).toBe(2 + 64 * 2);
    expect(decodeAbiParameters([{ type: "uint256" }, { type: "bytes32" }], msg)).toEqual([7n, cartHash]);
  });
});

describe("tahap retur (state: 2 Shipped, 4 Refunded; returnStatus: 0 None, 1 Requested, 2 Rejected)", () => {
  const base = { state: 2, returnStatus: 0, returnedAt: 0n };
  test("hanya bisa diminta saat Shipped dan belum ada retur", () => {
    expect(returnStage(base, 1000n, 600n)).toBe("can-request");
    expect(returnStage({ ...base, state: 1 }, 1000n, 600n)).toBe("unavailable");
    expect(returnStage({ ...base, state: 3 }, 1000n, 600n)).toBe("unavailable");
  });
  test("diminta: menunggu merchant sampai returnWindow habis, lalu pembeli boleh klaim", () => {
    const req = { state: 2, returnStatus: 1, returnedAt: 1000n };
    expect(returnStage(req, 1599n, 600n)).toBe("pending");
    expect(returnStage(req, 1600n, 600n)).toBe("claimable");
  });
  test("ditolak dan sudah direfund", () => {
    expect(returnStage({ state: 2, returnStatus: 2, returnedAt: 1000n }, 1100n, 600n)).toBe("rejected");
    expect(returnStage({ state: 4, returnStatus: 1, returnedAt: 1000n }, 1100n, 600n)).toBe("refunded");
  });
});
