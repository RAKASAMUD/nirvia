import { fulfil } from "@/lib/cart-requests/store";

// Merchant menyerahkan keranjang yang sudah ia tandatangani di browsernya. Server hanya menyimpan data publik.
export async function POST(req: Request) {
  const r = fulfil(await req.json().catch(() => null));
  return Response.json(r.body, { status: r.http });
}
