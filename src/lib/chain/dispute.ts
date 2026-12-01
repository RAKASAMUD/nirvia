import { decodeFunctionData, keccak256, parseAbi, type Hex, type PublicClient } from "viem";

// Sengketa dari UI (Court.openDispute). Court butuh reveal: byte asli mandat, keranjang, dan klaim kirim yang hash-nya
// tersimpan di escrow. Byte itu diambil dari calldata tx openOrder / submitShipClaim di chain, lalu dicek hash-nya.
// Tidak ada tebakan: kalau hash tidak cocok, hasilnya null dan UI melapor gagal.

const callAbi = parseAbi([
  "function openOrder(bytes mandateMsg, bytes mandateSig, bytes buyerPk, bytes cartMsg, bytes cartSig) returns (uint256)",
  "function submitShipClaim(uint256 orderId, bytes shipMsg, bytes shipSig)",
]);

export const disputeAbi = parseAbi([
  "function deposit() view returns (uint256)",
  "function disputed(uint256) view returns (bool)",
  "function openDispute(uint256 orderId, uint8 clause, bytes mandateMsg, bytes cartMsg, bytes shipMsg) returns (uint8)",
  "event DisputeResolved(uint256 indexed orderId, uint8 outcome, uint256 fine)",
]);
export const escrowEvents = parseAbi([
  "event OrderOpened(uint256 indexed orderId, address indexed buyer, address indexed merchant, uint256 total)",
  "event ShipClaimSubmitted(uint256 indexed orderId, uint64 shippedAt)",
]);

export function revealFromOpenOrder(input: Hex, intentHash: Hex, cartHash: Hex): { mandateMsg: Hex; cartMsg: Hex } | null {
  try {
    const d = decodeFunctionData({ abi: callAbi, data: input });
    if (d.functionName !== "openOrder") return null;
    const [mandateMsg, , , cartMsg] = d.args;
    if (keccak256(mandateMsg) !== intentHash || keccak256(cartMsg) !== cartHash) return null;
    return { mandateMsg, cartMsg };
  } catch {
    return null;
  }
}

export function shipMsgFromInput(input: Hex, shipHash: Hex): Hex | null {
  try {
    const d = decodeFunctionData({ abi: callAbi, data: input });
    if (d.functionName !== "submitShipClaim") return null;
    const shipMsg = d.args[1];
    return keccak256(shipMsg) === shipHash ? shipMsg : null;
  } catch {
    return null;
  }
}

// Sama persis dengan NirviaCourt.verdict. Dipakai untuk menampilkan hasil SEBELUM pembeli membayar deposit.
export type Preview = "too-early" | "refund" | "rejected";
export function previewVerdict(hasClaim: boolean, shipBy: bigint, shippedAt: bigint, now: bigint): Preview {
  if (!hasClaim) return now <= shipBy ? "too-early" : "refund";
  return shippedAt > shipBy ? "refund" : "rejected";
}

// RPC testnet membatasi getLogs ke 10000 blok dan node sudah dipangkas, jadi pencarian dibagi per potongan.
const SPAN = 10000n;
type Range = [bigint, bigint];

export function estimateBlock(head: { number: bigint; timestamp: bigint }, ts: bigint, secsPerBlock = 1.43): bigint {
  const back = BigInt(Math.round(Number(head.timestamp - ts) / secsPerBlock));
  return head.number > back ? head.number - back : 0n;
}

export function rangesForward(from: bigint, to: bigint, max: number): Range[] {
  const out: Range[] = [];
  for (let a = from; a <= to && out.length < max; a += SPAN) out.push([a, a + SPAN - 1n < to ? a + SPAN - 1n : to]);
  return out;
}

export function rangesBackward(to: bigint, max: number): Range[] {
  const out: Range[] = [];
  for (let b = to; b >= 0n && out.length < max; b -= SPAN) {
    out.push([b - SPAN + 1n > 0n ? b - SPAN + 1n : 0n, b]);
    if (b < SPAN) break;
  }
  return out;
}

type LogQuery = Omit<Parameters<PublicClient["getLogs"]>[0] & object, "fromBlock" | "toBlock">;
type LogClient = { getLogs: (p: never) => Promise<unknown[]> };

export async function findLog<T = { blockNumber: bigint; transactionHash: Hex }>(client: LogClient, query: LogQuery, ranges: Range[]): Promise<T | null> {
  for (const [fromBlock, toBlock] of ranges) {
    const logs = await client.getLogs({ ...query, fromBlock, toBlock } as never);
    if (logs.length) return logs[logs.length - 1] as T;
  }
  return null;
}

export type DisputeOrder = { paidAt: bigint; intentHash: Hex; cartHash: Hex; shipHash: Hex };
export type Reveal = { mandateMsg: Hex; cartMsg: Hex; shipMsg: Hex };
const ZERO = `0x${"0".repeat(64)}` as Hex;

// Ambil reveal dari chain. Pencarian log openOrder di sekitar blok perkiraan paidAt; klaim kirim maju dari blok itu.
export async function recoverReveal(client: PublicClient, escrow: Hex, orderId: bigint, o: DisputeOrder): Promise<Reveal | { error: string }> {
  const head = await client.getBlock();
  const est = estimateBlock(head, o.paidAt);
  const opened = await findLog(client as never, { address: escrow, event: escrowEvents[0], args: { orderId } } as never,
    [[est > 4000n ? est - 4000n : 0n, est + 4000n < head.number ? est + 4000n : head.number], ...rangesBackward(est > 4000n ? est - 4001n : 0n, 3)]);
  if (!opened) return { error: "openOrder tx not found near the order time." };
  const openTx = await client.getTransaction({ hash: opened.transactionHash });
  const r = revealFromOpenOrder(openTx.input, o.intentHash, o.cartHash);
  if (!r) return { error: "openOrder calldata does not match the hashes in escrow (sent through a wrapper?)." };
  if (o.shipHash === ZERO) return { ...r, shipMsg: "0x" };
  const shipped = await findLog(client as never, { address: escrow, event: escrowEvents[1], args: { orderId } } as never,
    rangesForward(opened.blockNumber, head.number, 40));
  if (!shipped) return { error: "Ship claim tx not found." };
  const shipTx = await client.getTransaction({ hash: shipped.transactionHash });
  const shipMsg = shipMsgFromInput(shipTx.input, o.shipHash);
  if (!shipMsg) return { error: "Ship claim calldata does not match the hash in escrow." };
  return { ...r, shipMsg };
}

// Putusan terakhir order ini, dicari mundur dari blok terbaru (maks ~40 potongan = ~6 hari blok).
// sinceBlock = blok receipt tx sengketa. RPC bisa melayani head yang tertinggal dari itu, jadi kita tunggu dulu
// sampai head mencapainya. Kalau tidak sampai dalam waitMs, lempar error: jangan kembalikan null yang seolah "belum ada putusan".
export async function readVerdict(
  client: PublicClient, court: Hex, orderId: bigint,
  opts: { sinceBlock?: bigint; waitMs?: number; fromTs?: bigint } = {},
): Promise<{ outcome: number; fine: bigint } | null> {
  // Order lama: cari maju dari perkiraan blok paidAt (dengan margin), karena 40 potongan ke belakang tidak sampai.
  if (opts.fromTs !== undefined && opts.sinceBlock === undefined) {
    const headBlock = await client.getBlock();
    const est = estimateBlock({ number: headBlock.number, timestamp: headBlock.timestamp }, opts.fromTs);
    const from = est > 2n * SPAN ? est - 2n * SPAN : 0n;
    const log = await findLog<{ args: { outcome: number; fine: bigint } }>(client as never,
      { address: court, event: disputeAbi[3], args: { orderId } } as never, rangesForward(from, headBlock.number, 80));
    return log ? { outcome: Number(log.args.outcome), fine: log.args.fine } : null;
  }
  let head = await client.getBlockNumber();
  if (opts.sinceBlock !== undefined) {
    const deadline = Date.now() + (opts.waitMs ?? 20000);
    while (head < opts.sinceBlock) {
      if (Date.now() >= deadline) throw new Error(`RPC belum sampai blok ${opts.sinceBlock} (head ${head}), putusan belum bisa dibaca`);
      await new Promise((r) => setTimeout(r, 1000));
      head = await client.getBlockNumber();
    }
  }
  const log = await findLog<{ args: { outcome: number; fine: bigint } }>(client as never,
    { address: court, event: disputeAbi[3], args: { orderId } } as never, rangesBackward(head, 40));
  return log ? { outcome: Number(log.args.outcome), fine: log.args.fine } : null;
}
