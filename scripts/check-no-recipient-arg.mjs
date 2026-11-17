// R3: ABI escrow tidak boleh punya input bernama to, recipient, atau payTo (penerima tidak pernah dari argumen agent).
// Pemakaian: node scripts/check-no-recipient-arg.mjs <abi.json>   (hasil dari: forge inspect NirviaEscrow abi --json)
import fs from "node:fs";

const FORBIDDEN = new Set(["to", "recipient", "payTo"]);
const abiPath = process.argv[2];
if (!abiPath) {
  console.error("usage: node scripts/check-no-recipient-arg.mjs <abi.json>");
  process.exit(2);
}

const abi = JSON.parse(fs.readFileSync(abiPath, "utf8"));
const hits = [];
let inputsChecked = 0;

for (const item of abi) {
  const groups = [item.inputs ?? []];
  for (const io of groups) {
    for (const input of io) {
      inputsChecked++;
      if (FORBIDDEN.has(input.name)) hits.push(`${item.type} ${item.name ?? "(unnamed)"}: input "${input.name}"`);
    }
  }
}

const hasOpenOrder = abi.some((i) => i.type === "function" && i.name === "openOrder");
if (!hasOpenOrder) {
  console.error("FAIL: openOrder tidak ditemukan di ABI (cek path input)");
  process.exit(1);
}

if (hits.length) {
  console.error("FAIL: input penerima ditemukan:\n" + hits.join("\n"));
  process.exit(1);
}
console.log(`OK: ${inputsChecked} input diperiksa, tidak ada to/recipient/payTo`);
