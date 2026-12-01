import { describe, expect, test } from "vitest";
import { encodeFunctionData, keccak256, parseAbi, type Hex } from "viem";
import {
  estimateBlock, findLog, previewVerdict, rangesBackward, rangesForward, readVerdict, revealFromOpenOrder, shipMsgFromInput,
} from "@/lib/chain/dispute";

const abi = parseAbi([
  "function openOrder(bytes mandateMsg, bytes mandateSig, bytes buyerPk, bytes cartMsg, bytes cartSig) returns (uint256)",
  "function submitShipClaim(uint256 orderId, bytes shipMsg, bytes shipSig)",
]);
const m = "0x1111" as Hex, c = "0x2222" as Hex, sh = "0x3333" as Hex;
const openInput = encodeFunctionData({ abi, functionName: "openOrder", args: [m, "0xaa", "0xbb", c, "0xcc"] });
const shipInput = encodeFunctionData({ abi, functionName: "submitShipClaim", args: [7n, sh, "0xdd"] });

describe("reveal dari calldata", () => {
  test("openOrder: mandat dan keranjang diambil kalau hash cocok dengan escrow", () => {
    expect(revealFromOpenOrder(openInput, keccak256(m), keccak256(c))).toEqual({ mandateMsg: m, cartMsg: c });
  });
  test("hash tidak cocok atau calldata bukan openOrder = null (tidak menebak)", () => {
    expect(revealFromOpenOrder(openInput, keccak256(c), keccak256(c))).toBeNull();
    expect(revealFromOpenOrder(shipInput, keccak256(m), keccak256(c))).toBeNull();
    expect(revealFromOpenOrder("0xdeadbeef", keccak256(m), keccak256(c))).toBeNull();
  });
  test("submitShipClaim: shipMsg diambil kalau hash cocok", () => {
    expect(shipMsgFromInput(shipInput, keccak256(sh))).toBe(sh);
    expect(shipMsgFromInput(shipInput, keccak256(m))).toBeNull();
    expect(shipMsgFromInput(openInput, keccak256(sh))).toBeNull();
  });
});

describe("putusan (port NirviaCourt.verdict)", () => {
  test("tanpa klaim kirim: terlalu awal sampai shipBy lewat, lalu refund", () => {
    expect(previewVerdict(false, 100n, 0n, 100n)).toBe("too-early");
    expect(previewVerdict(false, 100n, 0n, 101n)).toBe("refund");
  });
  test("klaim kirim: tepat waktu = ditolak, telat = refund", () => {
    expect(previewVerdict(true, 100n, 100n, 500n)).toBe("rejected");
    expect(previewVerdict(true, 100n, 101n, 500n)).toBe("refund");
  });
});

describe("rentang blok (RPC membatasi getLogs 10000 blok)", () => {
  test("perkiraan blok dari timestamp", () => {
    expect(estimateBlock({ number: 1000n, timestamp: 2000n }, 2000n - 143n, 1.43)).toBe(900n);
    expect(estimateBlock({ number: 10n, timestamp: 2000n }, 0n, 1.43)).toBe(0n);
  });
  test("maju dan mundur, tiap potongan <= 10000 blok, tidak keluar batas", () => {
    expect(rangesForward(0n, 25000n, 3)).toEqual([[0n, 9999n], [10000n, 19999n], [20000n, 25000n]]);
    expect(rangesForward(0n, 50000n, 2)).toEqual([[0n, 9999n], [10000n, 19999n]]);
    expect(rangesBackward(25000n, 3)).toEqual([[15001n, 25000n], [5001n, 15000n], [0n, 5000n]]);
  });
  test("findLog berhenti di potongan pertama yang berisi log", async () => {
    const calls: [bigint, bigint][] = [];
    const client = {
      getLogs: async (p: { fromBlock: bigint; toBlock: bigint }) => {
        calls.push([p.fromBlock, p.toBlock]);
        return p.fromBlock === 10000n ? [{ blockNumber: 12345n }] : [];
      },
    };
    const got = await findLog(client as never, {} as never, rangesForward(0n, 50000n, 5));
    expect(got).toEqual({ blockNumber: 12345n });
    expect(calls).toEqual([[0n, 9999n], [10000n, 19999n]]);
    expect(await findLog(client as never, {} as never, [[0n, 5n]])).toBeNull();
  });
});

describe("readVerdict dan head RPC yang tertinggal", () => {
  const court = "0x00000000000000000000000000000000000000c0" as Hex;
  const log = { args: { outcome: 1, fine: 20000000n }, blockNumber: 105n, transactionHash: "0x01" };
  // Head RPC mula-mula tertinggal (100), baru naik ke 110 di panggilan ketiga.
  const laggingClient = () => {
    let calls = 0;
    return {
      getBlockNumber: async () => (++calls < 3 ? 100n : 110n),
      getLogs: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) =>
        fromBlock <= 105n && 105n <= toBlock ? [log] : [],
    };
  };

  test("menunggu head mencapai blok receipt sebelum mencari putusan", async () => {
    const got = await readVerdict(laggingClient() as never, court, 3n, { sinceBlock: 105n, waitMs: 5000 });
    expect(got).toEqual({ outcome: 1, fine: 20000000n });
  });

  test("tanpa sinceBlock tetap sekali cari seperti sebelumnya", async () => {
    const stale = { getBlockNumber: async () => 100n, getLogs: async () => [] };
    expect(await readVerdict(stale as never, court, 3n)).toBeNull();
  });

  test("fromTs: putusan lama (di luar 400k blok ke belakang) ditemukan dengan cari maju dari paidAt", async () => {
    const head = { number: 700000n, timestamp: 2_000_000n };
    const paidAt = head.timestamp - BigInt(Math.round((700000 - 49000) * 1.43));
    const old = { args: { outcome: 1, fine: 20000000n }, blockNumber: 50000n, transactionHash: "0x02" };
    const client = {
      getBlockNumber: async () => head.number,
      getBlock: async () => head,
      getLogs: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => (fromBlock <= 50000n && 50000n <= toBlock ? [old] : []),
    };
    expect(await readVerdict(client as never, court, 3n)).toBeNull();
    expect(await readVerdict(client as never, court, 3n, { fromTs: paidAt })).toEqual({ outcome: 1, fine: 20000000n });
  });

  test("melempar error kalau head tidak sampai, bukan null diam-diam", async () => {
    const stale = { getBlockNumber: async () => 100n, getLogs: async () => [] };
    await expect(readVerdict(stale as never, court, 3n, { sinceBlock: 105n, waitMs: 0 })).rejects.toThrow(/105/);
  });
});
