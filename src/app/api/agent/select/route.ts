import { selectCart } from "@/lib/agent/handlers";
import { getLlm } from "@/lib/agent/llm";


export async function POST(req: Request) {
  const json = await req.json().catch(() => null);
  const llm = getLlm();
  if (!llm) return Response.json({ error: "LLM_UNAVAILABLE" }, { status: 503 });
  const r = await selectCart(json, llm);
  return Response.json(r.body, { status: r.http });
}
