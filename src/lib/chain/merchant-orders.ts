import { isAddressEqual, parseAbi, type Hex, type PublicClient } from "viem";
import { escrowAbi } from "./order-abi";

// Daftar order merchant, dikelompokkan menurut tindakan: Ship now / In progress / Needs attention / Done.
export type MerchantOrder = { id: bigint; state: number; shipBy: bigint; shippedAt: bigint; total: bigint; returnStatus: number; cartHash: Hex };
export type Attention = MerchantOrder & { reason: "late" | "return" };

export function groupMerchantOrders(orders: MerchantOrder[], now: bigint) {
  const desc = [...orders].sort((a, b) => (a.id < b.id ? 1 : -1));
  const shipNow: MerchantOrder[] = [], inProgress: MerchantOrder[] = [], attention: Attention[] = [], done: MerchantOrder[] = [];
  for (const x of desc) {
    if (x.state === 1 && now > x.shipBy) attention.push({ ...x, reason: "late" });
    else if (x.state === 1) shipNow.push(x);
    else if (x.state === 2 && x.returnStatus === 1) attention.push({ ...x, reason: "return" });
    else if (x.state === 2) inProgress.push(x);
    else if (x.state === 3 || x.state === 4) done.push(x);
  }
  // Ship now: tenggat paling dekat dulu.
  shipNow.sort((a, b) => (a.shipBy < b.shipBy ? -1 : 1));
  return { shipNow, inProgress, attention, done };
}

const nextAbi = parseAbi(["function nextOrderId() view returns (uint256)"]);

// Escrow menyimpan order berurutan (nextOrderId). Dibaca N order terakhir lalu disaring per merchant.
export async function readMerchantOrders(client: PublicClient, escrow: Hex, merchant: Hex, last = 50): Promise<MerchantOrder[]> {
  const next = await client.readContract({ address: escrow, abi: nextAbi, functionName: "nextOrderId" });
  const from = next > BigInt(last) ? next - BigInt(last) : 1n;
  const ids: bigint[] = [];
  for (let i = from; i < next; i++) ids.push(i);
  const rows = await Promise.all(ids.map((id) => client.readContract({ address: escrow, abi: escrowAbi, functionName: "orderOf", args: [id] })));
  return rows
    .map((r, i) => ({ r, id: ids[i] }))
    .filter(({ r }) => isAddressEqual(r.merchant, merchant))
    .map(({ r, id }) => ({
      id, state: Number(r.state), shipBy: r.shipBy, shippedAt: r.shippedAt, total: r.total, returnStatus: Number(r.returnStatus), cartHash: r.cartHash,
    }));
}
