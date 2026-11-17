// Debug: call pqcVerify via eth_call with the same inputs openOrder uses (no tx sent).
import fs from "node:fs";
import { createPublicClient, http, defineChain, parseAbi, toHex } from "viem";
import { pqKeyFromSeed, pqSign } from "@qorechain/qoresign";
const env = Object.fromEntries(fs.readFileSync("../../.env.local","utf8").split(/\r?\n/).filter(l=>/^[A-Z0-9_]+=/.test(l)).map(l=>{const i=l.indexOf("=");return [l.slice(0,i),l.slice(i+1)]}));
const chain = defineChain({ id: 9800, name: "x", nativeCurrency:{name:"QOR",symbol:"QOR",decimals:18}, rpcUrls:{default:{http:["https://evm-testnet.qore.host"]}} });
const pub = createPublicClient({ chain, transport: http("https://evm-testnet.qore.host", { fetchOptions: { headers: { "user-agent": "nirvia-spike/0.1" } } }) });
const k = pqKeyFromSeed(Buffer.from(env.PQC_SEED_OWNER, "hex"));
const msg = new TextEncoder().encode("debug message");
const sig = pqSign(k.secretKey, msg);
const abi = parseAbi(["function pqcVerify(bytes pubkey, bytes signature, bytes message) view returns (bool)"]);
try {
  const r = await pub.readContract({ address: "0x0000000000000000000000000000000000000a01", abi, functionName: "pqcVerify", args: [toHex(k.publicKey), toHex(sig), toHex(msg)] });
  console.log("pqcVerify eth_call (own key, short msg):", r);
} catch (e) { console.log("ERR", String(e.shortMessage || e.message).slice(0, 300)); }
