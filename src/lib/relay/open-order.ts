import { decodeAbiParameters, encodeFunctionData, keccak256, isAddressEqual, type Hex } from "viem";
import { cartTuple, erc20BalanceAbi, escrowRelayAbi, mandateTuple } from "./abi";
import { decideOpenOrder, type TxOutcome } from "./decide";
import { evmClient, executeAsAgent, keyBundle } from "../chain/server";

const CHAIN_ID_EVM = 9800n;
const SIGNED_GAS = 900000;

export type OpenOrderBody = { mandateMsg: Hex; mandateSig: Hex; buyerPk: Hex; cartMsg: Hex; cartSig: Hex };

export type RelayEnv = {
  escrow: Hex;
  token: Hex;
  agentAddress: string; // akun abstrak agent (qor1...)
  agentSeedHex: string; // seed ed25519 agent
  relayerPrivateKey: string;
  relayerPqcSeed: string;
};

export type RelayResult =
  | { http: 200; body: { status: "ok"; txHash: string; orderId: string; reason: string } }
  | { http: 202; body: { status: "pending"; txHash?: string; reason: string } }
  | { http: 422; body: { status: "failed"; txHash?: string; reason: string } };

// Baca state order di blok tx. Kalau node belum punya blok itu, coba lagi beberapa kali. Tidak pernah retry tx.
async function readOrderAt(escrow: Hex, cartHash: Hex, height: bigint) {
  let orderId = 0n;
  for (let i = 0; i < 5 && orderId === 0n; i++) {
    try {
      orderId = await evmClient.readContract({
        address: escrow, abi: escrowRelayAbi, functionName: "orderIdByCartHash", args: [cartHash], blockNumber: height,
      });
    } catch {
      // node belum sampai ke blok ini; coba lagi
    }
    if (orderId === 0n) await new Promise((r) => setTimeout(r, 2000));
  }
  if (orderId === 0n) return { orderId, order: null };
  const o = await evmClient.readContract({
    address: escrow, abi: escrowRelayAbi, functionName: "orderOf", args: [orderId], blockNumber: height,
  });
  return {
    orderId,
    order: { buyer: o.buyer, merchant: o.merchant, total: o.total, state: Number(o.state) },
  };
}

export async function relayOpenOrder(body: OpenOrderBody, env: RelayEnv): Promise<RelayResult> {
  // Dekode dan periksa domain. Relay tidak pernah menerima penerima atau jumlah dari klien (aturan R1/R2).
  let mandate: { escrow: string; chainId: bigint; buyer: string };
  let cart: { escrow: string; chainId: bigint; merchant: string; total: bigint };
  try {
    [mandate] = decodeAbiParameters([mandateTuple], body.mandateMsg) as unknown as [typeof mandate];
    [cart] = decodeAbiParameters([cartTuple], body.cartMsg) as unknown as [typeof cart];
  } catch {
    return { http: 422, body: { status: "failed", reason: "mandateMsg or cartMsg cannot be decoded" } };
  }
  if (!isAddressEqual(mandate.escrow as Hex, env.escrow) || !isAddressEqual(cart.escrow as Hex, env.escrow)
    || mandate.chainId !== CHAIN_ID_EVM || cart.chainId !== CHAIN_ID_EVM) {
    return { http: 422, body: { status: "failed", reason: "domain (escrow or chainId) does not match this contract" } };
  }

  const cartHash = keccak256(body.cartMsg);
  const relayer = keyBundle(env.relayerPrivateKey, env.relayerPqcSeed);
  const data = encodeFunctionData({
    abi: escrowRelayAbi,
    functionName: "openOrder",
    args: [body.mandateMsg, body.mandateSig, body.buyerPk, body.cartMsg, body.cartSig],
  });

  // Kirim sekali. Tidak ada retry otomatis untuk tx uang.
  const res = await executeAsAgent({
    agentSeedHex: env.agentSeedHex, account: env.agentAddress, to: env.escrow, dataHex: data, signedGas: SIGNED_GAS, relayer,
  });
  if (res.stage === "timeout") {
    return { http: 202, body: { status: "pending", txHash: res.txhash, reason: "tx not included in a block within the wait limit" } };
  }
  if (res.stage === "checktx") {
    return { http: 422, body: { status: "failed", txHash: res.txhash, reason: `tx ditolak sebelum blok, code ${res.code}: ${res.log ?? ""}` } };
  }

  const outcome: TxOutcome = res.code !== 0
    ? "tx-rejected"
    : res.events.some((e) => e.type === "abstractaccount_execution_failed") ? "execution-failed" : "execution-ok";

  const height = BigInt(res.height ?? "0");
  const before = await evmClient.readContract({
    address: env.token, abi: erc20BalanceAbi, functionName: "balanceOf", args: [env.escrow], blockNumber: height - 1n,
  });
  const after = await evmClient.readContract({
    address: env.token, abi: erc20BalanceAbi, functionName: "balanceOf", args: [env.escrow], blockNumber: height,
  });
  const { orderId, order } = await readOrderAt(env.escrow, cartHash, height);

  const d = decideOpenOrder({
    tx: { code: res.code, events: res.events.map((e) => e.type), outcome },
    expected: { buyer: mandate.buyer, merchant: cart.merchant, total: cart.total },
    chain: { orderId, order, escrowDelta: after - before },
  });

  if (d.status === "ok") return { http: 200, body: { status: "ok", txHash: res.txhash, orderId: d.orderId, reason: d.reason } };
  if (d.status === "pending") return { http: 202, body: { status: "pending", txHash: res.txhash, reason: d.reason } };
  return { http: 422, body: { status: "failed", txHash: res.txhash, reason: d.reason } };
}
