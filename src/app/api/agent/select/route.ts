import { selectCart } from "@/lib/agent/handlers";
import { getLlm } from "@/lib/agent/llm";
import { currentCatalog } from "@/lib/catalog/active-server";

// Katalog dibaca server. Klien tidak mengirim katalog (data tidak tepercaya).
export async function POST(req: Request) {
  const json = await req.json().catch(() => null);
  const llm = getLlm();
  if (!llm) return Response.json({ error: "LLM_UNAVAILABLE" }, { status: 503 });
  const cat = await currentCatalog();
  if (!cat.ok) return Response.json({ error: cat.error }, { status: cat.http });
  const r = await selectCart(json, llm, { catalog: cat.catalog });
  return Response.json(r.body, { status: r.http });
}
