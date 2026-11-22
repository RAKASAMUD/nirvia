import { createRequest, getRequest, listPending } from "@/lib/cart-requests/store";

// Buyer membuat permintaan (POST). Merchant membaca antrean miliknya (?merchant=0x...). Buyer memantau satu permintaan (?id=...).
// Semua isi adalah data publik. Tidak ada rahasia yang disimpan atau dikembalikan.
export async function POST(req: Request) {
  const r = createRequest(await req.json().catch(() => null));
  return Response.json(r.body, { status: r.http });
}

export async function GET(req: Request) {
  const u = new URL(req.url);
  const id = u.searchParams.get("id");
  if (id) {
    if (!/^[0-9a-f]{32}$/.test(id)) return Response.json({ error: "BAD_REQUEST" }, { status: 400 });
    const r = getRequest(id);
    if (!r) return Response.json({ error: "NOT_FOUND" }, { status: 404 });
    return Response.json({ request: r });
  }
  const merchant = u.searchParams.get("merchant") ?? "";
  if (!/^0x[0-9a-fA-F]{40}$/.test(merchant)) return Response.json({ error: "BAD_REQUEST" }, { status: 400 });
  return Response.json({ requests: listPending(merchant) });
}
