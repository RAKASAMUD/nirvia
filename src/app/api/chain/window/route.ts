// Status EVM window akun QoreChain (T3-a). Dibaca di server karena REST chain tidak mengirim CORS header.
const REST = "https://api-testnet.qore.host";
const QOR = /^qor1[02-9ac-hj-np-z]{38,58}$/;

export async function GET(req: Request) {
  const addr = new URL(req.url).searchParams.get("addr") ?? "";
  if (!QOR.test(addr)) return Response.json({ error: "BAD_ADDRESS" }, { status: 400 });
  try {
    const r = await fetch(`${REST}/qorechain/pqc/v1/evm_window/${addr}`, { headers: { "user-agent": "nirvia/0.1" }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = (await r.json()) as Record<string, string | boolean>;
    return Response.json({
      live: j.live === true,
      expiryHeight: String(j.expiry_height ?? ""),
      remainingBlocks: String(j.remaining_blocks ?? ""),
      remainingTxs: String(j.remaining_txs ?? ""),
      remainingValue: String(j.remaining_value ?? ""),
    });
  } catch {
    return Response.json({ error: "CHAIN_UNREACHABLE" }, { status: 502 });
  }
}
