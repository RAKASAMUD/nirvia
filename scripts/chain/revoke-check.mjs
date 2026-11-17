// Task 10 Step 4 (US-8): cabut authenticator agent (ed25519), lalu buktikan openOrder ditolak.
// Setelah bukti, kunci yang sama ditautkan ulang (possession proof baru) supaya agent tetap bisa dipakai di Task 11+.
import { ed25519 } from "@noble/curves/ed25519";
import * as sdk from "@qorechain/sdk";
import { toFunctionSelector, encodeFunctionData } from "viem";
import { readEnv, keyBundle, sendEth, CHAIN_ID } from "./lib/chain.mjs";
import { ESCROW } from "./lib/evm.mjs";
import { escrowAbi } from "./lib/evm.mjs";
import { X_QOR, ownerKeys, executeAsAgent, record } from "./lib/agent.mjs";

const env = readEnv();
const seed = Buffer.from(env.AGENT_ED25519_SEED, "hex");
const pub32 = ed25519.getPublicKey(seed);
const keys = ownerKeys();

// 1. Revoke
const rev = await sendEth({
  keys,
  messages: [sdk.msg.abstractaccount.revokeAuthenticator({ owner: keys.cosmos, accountAddress: X_QOR, scheme: "ed25519", pubkey: pub32 })],
  signMode: "hybrid",
  gasLimit: 300000,
});
const revRow = { label: "Step4 revoke authenticator agent-ed25519", txhash: rev.txhash, code: rev.code, log: rev.log };
record(revRow);
console.log(JSON.stringify(revRow));
if (rev.code !== 0) process.exit(1);

// 2. Bukti: openOrder (method yang di-allow) sekarang harus ditolak
const data = encodeFunctionData({
  abi: escrowAbi,
  functionName: "openOrder",
  args: [{ pubkey: "0x", signature: "0x", message: "0x" }, { pubkey: "0x", signature: "0x", message: "0x" }, 1n],
});
const denied = await executeAsAgent({ label: "Step4 openOrder setelah revoke (harus ditolak)", to: ESCROW, data, signedGas: 900000 });
denied.result = denied.code !== 0 ? "PASS (ditolak)" : denied.outcome === "execution-failed" ? "PASS? (ditolak di authenticator, cek reason)" : "FAIL";
record(denied);
console.log(JSON.stringify(denied));

// 3. Tautkan ulang kunci yang sama (possession proof baru), permission evm saja, expiry 6 hari (<= 7).
const { signAuthenticatorLinkEd25519, linkAuthenticatorMsgs } = sdk;
const proof = signAuthenticatorLinkEd25519({ privateKey: seed, chainId: CHAIN_ID, account: X_QOR });
const expiryUnix = Math.floor(Date.now() / 1000) + 6 * 24 * 3600;
const link = await sendEth({
  keys,
  messages: linkAuthenticatorMsgs({
    owner: keys.cosmos, account: X_QOR, chainId: CHAIN_ID,
    scheme: proof.scheme, pubkey: proof.pubkey, permissions: ["evm"], expiryUnix,
    label: "agent-ed25519-relink", possessionProof: proof.possessionProof,
    // Sama dengan rule di setup-agent.mjs (uqor saja, openOrder escrow saja).
    spendingRule: {
      id: "agent-evm",
      enabled: true,
      perTxLimit: "1000000",
      dailyLimit: "2000000",
      allowedDenoms: ["uqor"],
      denomLimits: [],
      allowedEvmCalls: [`${ESCROW}/${toFunctionSelector("openOrder((bytes,bytes,bytes),(bytes,bytes,bytes),uint256)")}`],
    },
  }),
  signMode: "hybrid",
  gasLimit: 400000,
});
const linkRow = { label: "Step4 tautkan ulang agent-ed25519 (permission evm, expiry 6 hari)", txhash: link.txhash, code: link.code, log: link.log };
record(linkRow);
console.log(JSON.stringify(linkRow));
