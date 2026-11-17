// Task 0 Step 5: does the RPC return revert data for a tampered cart, and can viem decode the custom error?
// eth_call only (no gas, no tx). Uses the spike escrow ABI. Secrets are read at runtime and never printed.
import * as sdk from "@qorechain/sdk";
import { hexToBytes, toHex, decodeErrorResult, parseAbi, encodeFunctionData, BaseError } from "viem";
import { readEnv, keyBundle } from "../lib/chain.mjs";
import { pub, ESCROW, escrowAbi } from "../lib/evm.mjs";
import { ed25519 } from "@noble/curves/ed25519";

const env = readEnv();
const keys = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const AGENT_EVM = "0xd5c58fe499000f5f03bd74b6997c2f6b7279fd13"; // agent EVM address, from FINDINGS
const intentMsg = new TextEncoder().encode(JSON.stringify({ kind: "mandate", tag: "s5", maxTotal: 10000000, nonce: "s5-" + Date.now() }));
const cartMsg = new TextEncoder().encode(JSON.stringify({ kind: "cart", total: 2000000, cartNonce: "s5-" + Date.now() }));
const m = sdk.generatePqcKeypair(Buffer.from("0123456789abcdef0123456789abcdef"));
const intent = { pubkey: toHex(keys.pqc.publicKey), signature: toHex(sdk.pqcSign(keys.pqc.secretKey, intentMsg)), message: toHex(intentMsg) };
// Tampered cart: signed over cartMsg, but the message in calldata is changed by one byte, so verify must fail.
const tampered = new Uint8Array(cartMsg); tampered[10] ^= 0x01;
const cart = { pubkey: toHex(m.publicKey), signature: toHex(sdk.pqcSign(m.secretKey, cartMsg)), message: toHex(tampered) };
const data = encodeFunctionData({ abi: escrowAbi, functionName: "openOrder", args: [intent, cart, 2000000n] });

try {
  const r = await pub.call({ account: AGENT_EVM, to: ESCROW, data });
  console.log("UNEXPECTED: call succeeded", r.data);
} catch (err) {
  let base = err instanceof BaseError ? err : null;
  const revertErr = base ? base.walk((e) => e && typeof e === "object" && "data" in e) : null;
  const raw = revertErr?.data ?? null;
  console.log("RPC error message:", (err.shortMessage || err.message || "").slice(0, 200));
  console.log("revert data field:", raw === null ? "NONE" : JSON.stringify(raw).slice(0, 300));
  const hexData = typeof raw === "string" ? raw : raw?.data;
  if (hexData && hexData !== "0x") {
    try {
      const dec = decodeErrorResult({ abi: [...escrowAbi, ...parseAbi(["error PqcCallFailed()", "error PqcInvalidSignature()", "error OrderReplay()", "error TransferFailed()"])], data: hexData });
      console.log("decoded:", dec.errorName, dec.args ?? "");
    } catch (e) { console.log("decode failed:", e.shortMessage || e.message); }
  } else {
    // Second check: eth_call with the RAW JSON-RPC shape, to see what the node returns.
    const body = { jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ from: AGENT_EVM, to: ESCROW, data }, "latest"] };
    const res = await (await fetch("https://evm-testnet.qore.host", { method: "POST", headers: { "content-type": "application/json", "user-agent": "nirvia-spike/0.1" }, body: JSON.stringify(body) })).json();
    console.log("raw eth_call error:", JSON.stringify(res.error ?? res.result).slice(0, 400));
  }
}
