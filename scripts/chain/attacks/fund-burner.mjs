// Kirim gas QOR dari akun owner testnet ke alamat qor1 burner (argumen). Dipakai uji UI burner.
// Hanya mencetak kode dan txhash. Tidak mencetak kunci.
import { readEnv, keyBundle, sendEth } from "../lib/chain.mjs";

const to = process.argv[2];
if (!/^qor1[0-9a-z]{38,58}$/.test(to ?? "")) { console.error("alamat qor1 tidak valid"); process.exit(1); }
const env = readEnv();
const owner = keyBundle({ privateKeyHex: env.DEPLOYER_PRIVATE_KEY, pqcSeedHex: env.PQC_SEED_OWNER });
const r = await sendEth({ keys: owner, messages: [{ typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: owner.cosmos, toAddress: to, amount: [{ denom: "uqor", amount: "3000000" }] } }], signMode: "hybrid", gasLimit: 300000 });
console.log(JSON.stringify({ step: "fund-gas", to, code: r.code, txhash: r.txhash }));
process.exit(r.code === 0 ? 0 : 2);
