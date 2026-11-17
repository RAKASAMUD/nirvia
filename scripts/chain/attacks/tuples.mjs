// Tuple ABI dan penanda tangan untuk uji Task 16. Salinan dari src/lib/relay/abi.ts dan src/lib/mandate/encode.ts.
// Urutan field sama dengan NirviaTypes.sol. Tanda tangan memakai @qorechain/qoresign (sama dengan browser).
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { encodeAbiParameters, decodeAbiParameters, keccak256, stringToHex, toHex, hexToBytes } from "viem";
import { readEnv, keyBundle } from "../lib/chain.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", "..");
const qs = await import(pathToFileURL(path.join(repo, "node_modules", "@qorechain", "qoresign", "dist", "index.js")).href);

export const mandateTuple = { type: "tuple", components: [
  { name: "escrow", type: "address" }, { name: "chainId", type: "uint256" }, { name: "buyer", type: "address" }, { name: "agent", type: "address" },
  { name: "buyerKeyHash", type: "bytes32" }, { name: "maxTotal", type: "uint256" }, { name: "maxUnitPrice", type: "uint256" }, { name: "quantity", type: "uint32" },
  { name: "merchantAllowlist", type: "address[]" }, { name: "attributesHash", type: "bytes32" }, { name: "deliverBy", type: "uint64" }, { name: "expiry", type: "uint64" }, { name: "nonce", type: "bytes32" },
] };
export const cartTuple = { type: "tuple", components: [
  { name: "escrow", type: "address" }, { name: "chainId", type: "uint256" }, { name: "merchant", type: "address" }, { name: "intentHash", type: "bytes32" },
  { name: "total", type: "uint256" }, { name: "unitPrice", type: "uint256" }, { name: "qty", type: "uint32" }, { name: "attributesHash", type: "bytes32" },
  { name: "shipBy", type: "uint64" }, { name: "cartNonce", type: "bytes32" },
] };
export const shipClaimTuple = { type: "tuple", components: [
  { name: "orderId", type: "uint256" }, { name: "cartHash", type: "bytes32" }, { name: "courier", type: "string" }, { name: "waybill", type: "string" }, { name: "shippedAt", type: "uint64" },
] };

export const attrHash = (attrs) => keccak256(stringToHex(JSON.stringify(Object.keys(attrs).sort().map((k) => [k, attrs[k]]))));
export const encodeMandate = (m) => encodeAbiParameters([mandateTuple], [m]);
export const encodeCart = (c) => encodeAbiParameters([cartTuple], [c]);
export const encodeShip = (s) => encodeAbiParameters([shipClaimTuple], [s]);

// Kunci ML-DSA dari seed peran. Kunci privat tidak pernah dicetak.
export function pqcOf(role) {
  const env = readEnv();
  const seed = hexToBytes(("0x" + env[`${role}_PQC_SEED`]));
  const kp = qs.pqKeyFromSeed(seed);
  return { publicKey: kp.publicKey, secretKey: kp.secretKey, publicHex: toHex(kp.publicKey) };
}
export const signBytes = (role, hex) => toHex(qs.pqSign(pqcOf(role).secretKey, hexToBytes(hex)));

// Pastikan kunci qoresign sama dengan kunci yang didaftarkan di chain (SDK). Kalau tidak sama, tanda tangan tidak akan lolos.
export function assertChainKey(role) {
  const env = readEnv();
  const k = keyBundle({ privateKeyHex: env[`${role}_PRIVATE_KEY`], pqcSeedHex: env[`${role}_PQC_SEED`] });
  const ours = pqcOf(role).publicHex;
  const theirs = toHex(k.pqc.publicKey);
  if (ours.toLowerCase() !== theirs.toLowerCase()) throw new Error(`kunci ${role} tidak cocok dengan SDK`);
  return { role, cosmos: k.cosmos, evm: k.evm, pqcMatch: true };
}
export { decodeAbiParameters };
