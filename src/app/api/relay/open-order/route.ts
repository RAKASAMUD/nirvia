import { z } from "zod";
import { relayOpenOrder, type RelayEnv } from "@/lib/relay/open-order";


const hex = z.string().regex(/^0x([0-9a-fA-F]{2})+$/, "harus hex 0x");
// Body hanya berisi pesan bertanda tangan. Penerima dan jumlah tidak diterima dari klien.
const Body = z.object({
  mandateMsg: hex,
  mandateSig: hex,
  buyerPk: hex,
  cartMsg: hex,
  cartSig: hex,
});

const REQUIRED_ENV = [
  "NEXT_PUBLIC_ESCROW",
  "NEXT_PUBLIC_FUSD",
  "AGENT_ADDRESS",
  "AGENT_ED25519_SEED",
  "RELAYER_PRIVATE_KEY",
  "RELAYER_PQC_SEED",
] as const;

function readEnv(): { env: RelayEnv } | { missing: string[] } {
  const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
  if (missing.length) return { missing: [...missing] };
  return {
    env: {
      escrow: process.env.NEXT_PUBLIC_ESCROW as `0x${string}`,
      token: process.env.NEXT_PUBLIC_FUSD as `0x${string}`,
      agentAddress: process.env.AGENT_ADDRESS as string,
      agentSeedHex: process.env.AGENT_ED25519_SEED as string,
      relayerPrivateKey: process.env.RELAYER_PRIVATE_KEY as string,
      relayerPqcSeed: process.env.RELAYER_PQC_SEED as string,
    },
  };
}

export async function POST(req: Request) {
  const json = await req.json().catch(() => null);
  const parsed = Body.safeParse(json);
  if (!parsed.success) {
    return Response.json({ status: "failed", reason: "body tidak valid", issues: parsed.error.issues.map((i) => i.message) }, { status: 400 });
  }
  const cfg = readEnv();
  if ("missing" in cfg) {
    // Hanya nama variabel yang disebut, tidak ada nilainya.
    return Response.json({ error: "RELAY_NOT_CONFIGURED", missing: cfg.missing }, { status: 503 });
  }
  const r = await relayOpenOrder(parsed.data as Parameters<typeof relayOpenOrder>[0], cfg.env);
  return Response.json(r.body, { status: r.http });
}
