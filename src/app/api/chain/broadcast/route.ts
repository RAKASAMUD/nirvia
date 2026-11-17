// Menyiarkan tx Cosmos yang SUDAH ditandatangani di browser. Route tidak pernah melihat kunci.
const RPC = "https://rpc-testnet.qore.host";
const B64 = /^[A-Za-z0-9+/]+=*$/;
const MAX_BYTES = 200_000;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { tx?: unknown } | null;
  const tx = typeof body?.tx === "string" ? body.tx : "";
  if (!tx || tx.length > MAX_BYTES || !B64.test(tx)) return Response.json({ error: "BAD_TX" }, { status: 400 });
  try {
    const r = await fetch(RPC, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "nirvia/0.1" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "broadcast_tx_sync", params: { tx } }),
      signal: AbortSignal.timeout(30000),
    });
    const j = (await r.json()) as { result?: { code?: number; hash?: string; log?: string }; error?: unknown };
    if (!j.result) return Response.json({ error: "RPC_ERROR" }, { status: 502 });
    return Response.json({ code: j.result.code ?? -1, hash: j.result.hash ?? "", log: String(j.result.log ?? "").slice(0, 300) });
  } catch {
    return Response.json({ error: "CHAIN_UNREACHABLE" }, { status: 502 });
  }
}
