import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { encodeAbiParameters, type Hex } from "viem";
import { cartTuple, mandateTuple } from "@/lib/relay/abi";
import { relayOpenOrder, type RelayEnv } from "@/lib/relay/open-order";
import { evmClient, executeAsRelayer } from "@/lib/chain/server";
import { POST } from "@/app/api/relay/open-order/route";

// Chain di-mock: tidak ada panggilan jaringan. Yang diuji adalah cabang keputusan dan pemetaan HTTP.
vi.mock("@/lib/chain/server", () => ({
  evmClient: { readContract: vi.fn() },
  executeAsRelayer: vi.fn(),
  keyBundle: vi.fn(() => ({ cosmos: "qor1relayer", evm: "0x" + "ee".repeat(20) })),
}));

const ESCROW = "0x5c817a22039d1f3f1fc4f85a7a214aa35ac74c4f" as Hex;
const TOKEN = "0x81002be9d3161cde8c99dfb141931a2cec495b3e" as Hex;
const BUYER = ("0x" + "b0".repeat(20)) as Hex;
const MERCHANT = ("0x" + "e1".repeat(20)) as Hex;
const RELAYER = ("0x" + "ee".repeat(20)) as Hex; // sama dengan evm dari keyBundle yang di-mock
const env: RelayEnv = {
  escrow: ESCROW, token: TOKEN,
  relayerPrivateKey: "0x" + "22".repeat(32), relayerPqcSeed: "33".repeat(32),
};
const H = "0x" + "aa".repeat(32) as Hex;

function bodyFor(over: { escrow?: Hex; total?: bigint; agent?: Hex } = {}) {
  const mandate = {
    escrow: over.escrow ?? ESCROW, chainId: 9800n, buyer: BUYER, agent: over.agent ?? RELAYER,
    buyerKeyHash: H, maxTotal: 3_000_000n, maxUnitPrice: 3_000_000n, quantity: 1, merchantAllowlist: [] as Hex[],
    attributesHash: H, deliverBy: 1795000000n, expiry: 1794990000n, nonce: H,
  };
  const cart = {
    escrow: ESCROW, chainId: 9800n, merchant: MERCHANT, intentHash: H, total: over.total ?? 2_000_000n,
    unitPrice: 2_000_000n, qty: 1, attributesHash: H, shipBy: 1794995000n, cartNonce: H,
  };
  return {
    mandateMsg: encodeAbiParameters([mandateTuple], [mandate]),
    mandateSig: "0x01" as Hex,
    buyerPk: "0xaabbccdd" as Hex,
    cartMsg: encodeAbiParameters([cartTuple], [cart]),
    cartSig: "0x01" as Hex,
  };
}

// Pembacaan kontrak per fungsi dan nomor blok. Saldo sebelum (h-1) = 0, sesudah (h) = total.
// escrowAfter: saldo escrow di blok tx. Default = total. Dipisah supaya cabang "saldo tidak naik tepat total" bisa diuji
// tanpa membuat total order ikut berbeda.
function mockChain(opts: { orderId?: bigint; state?: number; total?: bigint; buyer?: Hex; height?: bigint; escrowAfter?: bigint } = {}) {
  const h = opts.height ?? 100n;
  vi.mocked(evmClient.readContract).mockImplementation((async (args: { functionName: string; blockNumber?: bigint }) => {
    switch (args.functionName) {
      case "balanceOf":
        return args.blockNumber === h - 1n ? 0n : (opts.escrowAfter ?? opts.total ?? 2_000_000n);
      case "orderIdByCartHash":
        return opts.orderId ?? 5n;
      case "orderOf":
        return { buyer: opts.buyer ?? BUYER, merchant: MERCHANT, total: opts.total ?? 2_000_000n, state: opts.state ?? 1 };
      default:
        throw new Error("fungsi tak terduga " + args.functionName);
    }
  }) as never);
}

function txOk(overrides: Record<string, unknown> = {}) {
  return { stage: "delivered", txhash: "ABC123", height: "100", receiptStatus: "success", ...overrides };
}

describe("relayOpenOrder: cabang keputusan", () => {
  beforeEach(() => { vi.mocked(executeAsRelayer).mockReset(); vi.mocked(evmClient.readContract).mockReset(); });
  afterEach(() => { vi.useRealTimers(); });

  test("semua benar = 200 ok dengan orderId", async () => {
    vi.mocked(executeAsRelayer).mockResolvedValue(txOk() as never);
    mockChain();
    const r = await relayOpenOrder(bodyFor(), env);
    expect(r.http).toBe(200);
    expect(r.body).toMatchObject({ status: "ok", txHash: "ABC123", orderId: "5" });
  });

  test("receipt EVM reverted = 422 execution-failed, bukan ok", async () => {
    vi.mocked(executeAsRelayer).mockResolvedValue(txOk({ receiptStatus: "reverted" }) as never);
    mockChain();
    const r = await relayOpenOrder(bodyFor(), env);
    expect(r.http).toBe(422);
    expect(r.body.status).toBe("failed");
    expect(r.body.reason).toContain("execution-failed");
  });

  test("tx tidak terkirim atau ditolak (window gagal, RPC menolak) = 422 dengan alasan", async () => {
    vi.mocked(executeAsRelayer).mockResolvedValue({ stage: "rejected", txhash: "", log: "nonce too low" } as never);
    const r = await relayOpenOrder(bodyFor(), env);
    expect(r.http).toBe(422);
    expect(r.body.reason).toContain("nonce too low");
    expect(r.body).not.toHaveProperty("txHash");
  });

  test("agent di mandat bukan wallet RELAYER = 422, tx tidak dikirim", async () => {
    const r = await relayOpenOrder(bodyFor({ agent: ("0x" + "a6".repeat(20)) as Hex }), env);
    expect(r.http).toBe(422);
    expect(r.body.reason).toContain("relayer");
    expect(executeAsRelayer).not.toHaveBeenCalled();
  });

  test("state mismatch (buyer di order berbeda) = 422", async () => {
    vi.mocked(executeAsRelayer).mockResolvedValue(txOk() as never);
    mockChain({ buyer: ("0x" + "99".repeat(20)) as Hex });
    const r = await relayOpenOrder(bodyFor(), env);
    expect(r.http).toBe(422);
    expect(r.body.reason).toContain("buyer");
  });

  test("saldo escrow tidak naik tepat total = 422", async () => {
    vi.mocked(executeAsRelayer).mockResolvedValue(txOk() as never);
    mockChain({ escrowAfter: 1_000_000n });
    const r = await relayOpenOrder(bodyFor(), env);
    expect(r.http).toBe(422);
    expect(r.body.reason).toContain("escrow");
  }, 20000);

  test("order belum terbaca setelah beberapa percobaan = 202 pending, bukan ok", async () => {
    vi.mocked(executeAsRelayer).mockResolvedValue(txOk() as never);
    mockChain({ orderId: 0n });
    const r = await relayOpenOrder(bodyFor(), env);
    expect(r.http).toBe(202);
    expect(r.body.status).toBe("pending");
  }, 30000);

  test("tx belum masuk blok dalam batas tunggu = 202 pending", async () => {
    vi.mocked(executeAsRelayer).mockResolvedValue({ stage: "timeout", txhash: "T1" } as never);
    const r = await relayOpenOrder(bodyFor(), env);
    expect(r.http).toBe(202);
    expect(r.body.txHash).toBe("T1");
  });

  test("escrow di pesan tidak cocok dengan kontrak = 422, tx tidak dikirim", async () => {
    const r = await relayOpenOrder(bodyFor({ escrow: ("0x" + "11".repeat(20)) as Hex }), env);
    expect(r.http).toBe(422);
    expect(executeAsRelayer).not.toHaveBeenCalled();
  });

  test("pesan tidak bisa didekode = 422, tx tidak dikirim", async () => {
    const r = await relayOpenOrder({ ...bodyFor(), cartMsg: "0x1234" as Hex }, env);
    expect(r.http).toBe(422);
    expect(executeAsRelayer).not.toHaveBeenCalled();
  });
});

describe("POST /api/relay/open-order: validasi dan konfigurasi", () => {
  test("body bukan hex = 400, tanpa tx", async () => {
    const res = await POST(new Request("http://x/api/relay/open-order", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mandateMsg: "bukan-hex" }),
    }));
    expect(res.status).toBe(400);
    expect(executeAsRelayer).not.toHaveBeenCalled();
  });

  test("konfigurasi kurang = 503, hanya nama variabel yang disebut", async () => {
    vi.stubEnv("NEXT_PUBLIC_ESCROW", "");
    vi.stubEnv("RELAYER_PRIVATE_KEY", "");
    const res = await POST(new Request("http://x/api/relay/open-order", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(bodyFor()),
    }));
    expect(res.status).toBe(503);
    const j = await res.json();
    expect(j.error).toBe("RELAY_NOT_CONFIGURED");
    expect(j.missing).toContain("NEXT_PUBLIC_ESCROW");
    expect(JSON.stringify(j)).not.toMatch(/0x[0-9a-f]{40}/i);
    vi.unstubAllEnvs();
  });
});
