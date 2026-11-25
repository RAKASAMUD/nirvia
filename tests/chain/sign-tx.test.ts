import { describe, it, expect } from "vitest";
import * as sdk from "@qorechain/sdk";
import { keyBundle, signTx } from "@/lib/chain/server";

// Kunci sekali pakai, hanya untuk tes. Tidak ada jaringan.
const PK = "0x" + "11".repeat(32);
const SEED = "0x" + "22".repeat(32);

describe("signTx", () => {
  it("menandatangani MsgSend dengan bundel kunci server tanpa error", () => {
    const keys = keyBundle(PK, SEED);
    const msg = { typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: keys.cosmos, toAddress: keys.cosmos, amount: [{ denom: "uqor", amount: "1" }] } };
    const signed = signTx(keys, [msg], 300000, "1", "0", "v2");
    expect((signed.txRawBytes as Uint8Array).length).toBeGreaterThan(100);
  });

  it("menandatangani MsgExecuteEVM (data bytes) seperti jalur relay", () => {
    const keys = keyBundle(PK, SEED);
    const msg = sdk.executeEvmMsg({ relayer: keys.cosmos, account: keys.cosmos, scheme: "ed25519", pubkey: new Uint8Array(32), signature: new Uint8Array(64), to: "0x" + "33".repeat(20), value: "0", data: new Uint8Array([1, 2, 3]), gasLimit: 900000, nonce: "0" } as never);
    const signed = signTx(keys, [msg], 1300000, "1", "0", "v2");
    expect((signed.txRawBytes as Uint8Array).length).toBeGreaterThan(100);
  });
});
