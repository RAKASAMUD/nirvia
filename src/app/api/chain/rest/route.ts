// Proksi REST chain untuk browser (REST tidak mengirim CORS). Hanya path yang dibutuhkan jalur burner.
const REST = "https://api-testnet.qore.host";
const ALLOWED: RegExp[] = [
  /^\/cosmos\/auth\/v1beta1\/accounts\/qor1[0-9a-z]{38,58}$/,
  /^\/cosmos\/tx\/v1beta1\/txs\/[0-9A-Fa-f]{64}$/,
  /^\/cosmos\/bank\/v1beta1\/balances\/qor1[0-9a-z]{38,58}$/,
  /^\/cosmos\/upgrade\/v1beta1\/applied_plan\/[A-Za-z0-9._-]{1,64}$/,
  /^\/qorechain\/pqc\/v1\/account\/qor1[0-9a-z]{38,58}$/,
  /^\/qorechain\/pqc\/v1\/evm_window\/qor1[0-9a-z]{38,58}$/,
  /^\/qorechain\/pqc\/v1\/protocol_features$/,
];

export async function GET(req: Request) {
  const path = new URL(req.url).searchParams.get("path") ?? "";
  if (!ALLOWED.some((re) => re.test(path))) return Response.json({ error: "PATH_NOT_ALLOWED" }, { status: 400 });
  try {
    const r = await fetch(`${REST}${path}`, { headers: { "user-agent": "nirvia/0.1" }, signal: AbortSignal.timeout(15000) });
    const text = await r.text();
    return new Response(text, { status: r.status, headers: { "content-type": "application/json" } });
  } catch {
    return Response.json({ error: "CHAIN_UNREACHABLE" }, { status: 502 });
  }
}
