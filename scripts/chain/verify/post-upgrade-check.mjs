// Pemeriksaan read-only setelah upgrade testnet v3.2.9 (batch 9). Tidak mengirim tx. Kunci tidak dicetak.
// Mencatat fakta ke docs/evidence/post-upgrade-v3.2.9.md. STAGE=before (sebelum top-up bond merchant) atau STAGE=after
// menentukan bagian yang ditulis; bagian before dipertahankan saat after ditambahkan.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { encodeFunctionData, keccak256, parseAbi, toFunctionSelector, toHex } from "viem";
import { pub, deployed, artifact, walletFor } from "../attacks/evm.mjs";
import { encodeCart, encodeMandate, attrHash, signBytes, pqcOf } from "../attacks/tuples.mjs";
import { REST, UA } from "../lib/chain.mjs";
import { X_QOR } from "../lib/agent.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..", "..", "..");
const STAGE = process.env.STAGE === "after" ? "after" : "before";
const MROLE = process.env.MERCHANT_ROLE ?? "MERCHANT"; // MERCHANT (0xDB47) atau MERCHANT2 setelah top-up
const ESCROW = deployed.NirviaEscrow;
const escrowAbi = artifact("NirviaEscrow");
const PQC_VERIFY = "0x0000000000000000000000000000000000000a01";
const PQC_STATUS = "0x0000000000000000000000000000000000000a02";
const verifyAbi = parseAbi(["function pqcVerify(bytes,bytes,bytes) returns (bool)"]);
const keyStatusAbi = parseAbi(["function pqcKeyStatus(address) view returns (bool, uint8, bytes, bool)"]);
const CHAIN_ID = 9800n;
const rows = [];
const add = (cek, hasil, bukti) => rows.push({ cek, hasil, bukti });

const revertName = (e) => {
  for (let x = e; x; x = x.cause) {
    if (x.data?.errorName) return x.data.errorName;
    if (x.cause?.data?.errorName) return x.cause.data.errorName;
  }
  return (e.shortMessage ?? String(e.message ?? e)).split("\n")[0].slice(0, 160);
};

// 1. Versi node (REST). app version kosong di node_info, jadi yang dicatat apa adanya.
const info = await (await fetch(`${REST}/cosmos/base/tendermint/v1beta1/node_info`, { headers: UA })).json();
const appv = info.application_version ?? {};
add("Jaringan dan versi node", `network ${info.default_node_info?.network}, cometbft ${info.default_node_info?.version}, app name ${appv.name}, app version "${appv.version}"`,
  "GET /cosmos/base/tendermint/v1beta1/node_info");

// 2. Precompile pqcVerify 0x0a01: sampel valid harus true, pesan yang diubah harus false. Return wajib 32 byte.
const buyerKeys = pqcOf("BUYER");
const msg = toHex(new TextEncoder().encode("uji-post-upgrade"));
const sig = signBytes("BUYER", msg);
const pk = toHex(buyerKeys.publicKey);
const callVerify = async (m) => {
  const data = encodeFunctionData({ abi: verifyAbi, functionName: "pqcVerify", args: [pk, sig, m] });
  const r = await pub.call({ to: PQC_VERIFY, data });
  const ret = r.data ?? "0x";
  return { len: (ret.length - 2) / 2, ok: ret.length === 66 ? BigInt(ret) === 1n : null };
};
const okValid = await callVerify(msg);
const okTampered = await callVerify(toHex(new TextEncoder().encode("uji-post-upgrade-diubah")));
add("Precompile pqcVerify 0x0a01", `sampel valid: panjang return ${okValid.len} byte, hasil ${okValid.ok}; pesan diubah: hasil ${okTampered.ok}`,
  "eth_call pqcVerify ke 0x...0a01 dengan kunci dan tanda tangan BUYER");

// 3. Precompile pqcKeyStatus 0x0a02 untuk agent EOA.
const agent = walletFor("AGENTEOA").address;
const ks = await pub.readContract({ address: PQC_STATUS, abi: keyStatusAbi, functionName: "pqcKeyStatus", args: [agent] });
add("Precompile pqcKeyStatus 0x0a02 (agent EOA)", `registered ${ks[0]}, algorithmId ${ks[1]}, panjang pubkey ${(ks[2].length - 2) / 2} byte, possessionProven ${ks[3]}`,
  "eth_call pqcKeyStatus ke 0x...0a02");

// 4. Authenticator agent (X_QOR) di x/abstractaccount.
const auth = await (await fetch(`${REST}/qorechain/abstractaccount/v1/accounts/${X_QOR}/authenticators`, { headers: UA })).json();
const relink = (auth.authenticators ?? []).find((a) => a.label === "agent-ed25519-relink");
const nowUnix = Math.floor(Date.now() / 1000);
add("Authenticator agent-ed25519-relink",
  relink ? `ada: scheme ${relink.scheme}, permissions ${relink.permissions.join(",")}, revoked ${relink.revoked}, expiry ${relink.expiry_unix} (sisa ${Math.round((Number(relink.expiry_unix) - nowUnix) / 3600)} jam)` : "TIDAK ADA",
  `GET /qorechain/abstractaccount/v1/accounts/${X_QOR}/authenticators`);

// 5. Rule spending agent: apakah allowed_evm_calls menunjuk escrow dan selector openOrder yang sekarang.
const rules = await (await fetch(`${REST}/qorechain/abstractaccount/v1/accounts/${X_QOR}/spending_rules`, { headers: UA })).json();
const rule = (rules.rules ?? []).find((r) => r.id === "agent-evm");
const call = rule?.allowed_evm_calls?.[0] ?? "";
const [ruleAddr, ruleSel] = call.split("/");
const selNow = toFunctionSelector("openOrder(bytes,bytes,bytes,bytes,bytes)");
const selOld = toFunctionSelector("openOrder((bytes,bytes,bytes),(bytes,bytes,bytes),uint256)");
add("Rule agent-evm (allowed_evm_calls)",
  `alamat ${ruleAddr?.toLowerCase() === ESCROW.toLowerCase() ? "= escrow terdeploy" : "BEDA dari escrow terdeploy"}, selector rule ${ruleSel}; selector openOrder(bytes x5) sekarang ${selNow}: ${ruleSel === selNow ? "cocok" : "TIDAK cocok"}; selector signature lama ${selOld}: ${ruleSel === selOld ? "cocok" : "tidak cocok"}`,
  `GET /qorechain/abstractaccount/v1/accounts/${X_QOR}/spending_rules; selector dihitung dari signature`);

// 6. Simulasi openOrder dari agent EOA (EVM langsung, tanpa tx). Pesanan valid dibangun seperti run sebelumnya.
const now = (await pub.getBlock()).timestamp;
const day = now + 86400n;
const buyer = walletFor("BUYER").address, merchant = walletFor(MROLE).address;
const registryAbi = artifact("NirviaRegistry");
const bond = await pub.readContract({ address: deployed.NirviaRegistry, abi: registryAbi, functionName: "bondOf", args: [merchant] });
const active = await pub.readContract({ address: deployed.NirviaRegistry, abi: registryAbi, functionName: "isActive", args: [merchant] });
add(`Bond dan isActive ${MROLE} (${merchant})`, `bondOf ${bond} (raw), isActive ${active}`, "eth_call bondOf dan isActive di NirviaRegistry");
const amount = 1_000_000n;
const mandate = {
  escrow: ESCROW, chainId: CHAIN_ID, buyer, agent, buyerKeyHash: keccak256(pk), maxTotal: amount, maxUnitPrice: amount, quantity: 1,
  merchantAllowlist: [merchant], attributesHash: attrHash({ size: "M" }), deliverBy: day, expiry: day,
  nonce: toHex(crypto.getRandomValues(new Uint8Array(32))),
};
const mandateMsg = encodeMandate(mandate);
const mandateSig = signBytes("BUYER", mandateMsg);
const cart = {
  escrow: ESCROW, chainId: CHAIN_ID, merchant, intentHash: keccak256(mandateMsg), total: amount, unitPrice: amount, qty: 1,
  attributesHash: attrHash({ size: "M" }), shipBy: now + 900n, cartNonce: toHex(crypto.getRandomValues(new Uint8Array(32))),
};
const cartMsg = encodeCart(cart);
const cartSig = signBytes(MROLE, cartMsg);
let sim;
try {
  const r = await pub.simulateContract({
    address: ESCROW, abi: escrowAbi, functionName: "openOrder", args: [mandateMsg, mandateSig, pk, cartMsg, cartSig], account: agent,
  });
  sim = `sukses (simulasi), orderId ${r.result}`;
} catch (e) {
  sim = `gagal: ${revertName(e)}`;
}
add("Simulasi openOrder dari agent EOA", sim, "pub.simulateContract openOrder, account = AGENTEOA, tanpa tx");

// Tulis bagian sesuai tahap. Bagian lain dari run sebelumnya dipertahankan.
const file = path.join(repo, "docs", "evidence", "post-upgrade-v3.2.9.md");
const head = `# Pemeriksaan setelah upgrade testnet v3.2.9\n\nDibuat oleh \`scripts/chain/verify/post-upgrade-check.mjs\` (read-only, tanpa tx). Chain qorechain-diana, RPC https://evm-testnet.qore.host, REST https://api-testnet.qore.host. Angka dan hasil dari output skrip.\n`;
const section = `\n## Tahap ${STAGE === "before" ? "sebelum" : "sesudah"} top-up bond merchant (${MROLE})\n\nWaktu cek (UTC): ${new Date().toISOString()}. Blok head: ${(await pub.getBlock()).number}.\n\n| Cek | Hasil | Bukti |\n|---|---|---|\n${rows.map((r) => `| ${r.cek} | ${r.hasil} | ${r.bukti} |`).join("\n")}\n`;
let existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : head;
if (existing.includes(`## Tahap ${STAGE === "before" ? "sebelum" : "sesudah"}`)) {
  existing = existing.slice(0, existing.indexOf(`\n## Tahap ${STAGE === "before" ? "sebelum" : "sesudah"}`));
}
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, existing.trimEnd() + "\n" + section);
console.log(JSON.stringify(rows, null, 2));
