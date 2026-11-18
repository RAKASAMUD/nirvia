import { describe, expect, test } from "vitest";
import { groupMerchantOrders, type MerchantOrder } from "@/lib/chain/merchant-orders";

const o = (id: number, p: Partial<MerchantOrder>): MerchantOrder => ({
  id: BigInt(id), state: 1, shipBy: 1000n, shippedAt: 0n, total: 1n, returnStatus: 0, cartHash: "0x00", ...p,
});

describe("kelompok order merchant (menurut tindakan, bukan status teknis)", () => {
  test("Open sebelum shipBy = Ship now; Open lewat shipBy = Needs attention", () => {
    const g = groupMerchantOrders([o(1, {}), o(2, { shipBy: 500n })], 900n);
    expect(g.shipNow.map((x) => x.id)).toEqual([1n]);
    expect(g.attention.map((x) => [x.id, x.reason])).toEqual([[2n, "late"]]);
  });
  test("Shipped = In progress; retur menunggu = Needs attention", () => {
    const g = groupMerchantOrders([o(3, { state: 2 }), o(4, { state: 2, returnStatus: 1 })], 900n);
    expect(g.inProgress.map((x) => x.id)).toEqual([3n]);
    expect(g.attention.map((x) => [x.id, x.reason])).toEqual([[4n, "return"]]);
  });
  test("Released / Refunded = Done, terbaru dulu", () => {
    const g = groupMerchantOrders([o(5, { state: 3 }), o(6, { state: 4 })], 900n);
    expect(g.done.map((x) => x.id)).toEqual([6n, 5n]);
  });
});
