import { z } from "zod";

// Pelacakan kurir (D5). Belum ada API kurir yang dihubungkan, jadi status selalu unknown.
// Hanya untuk tampilan. Kontrak tidak membaca hasil ini (PRD US-5).
const Query = z.object({ waybill: z.string().regex(/^[A-Za-z0-9-]{3,40}$/) });

export async function GET(req: Request) {
  const url = new URL(req.url);
  const parsed = Query.safeParse({ waybill: url.searchParams.get("waybill") ?? "" });
  if (!parsed.success) return Response.json({ error: "BAD_WAYBILL" }, { status: 400 });
  return Response.json({ status: "unknown", note: "not yet connected to a courier API" });
}
