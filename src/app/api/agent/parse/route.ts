import { z } from "zod";
import { parseText } from "@/lib/agent/handlers";
import { getLlm } from "@/lib/agent/llm";
import { currentCatalog } from "@/lib/catalog/active-server";

const Body = z.object({ text: z.string().min(1).max(2000) });

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "BAD_REQUEST" }, { status: 400 });
  const llm = getLlm();
  if (!llm) return Response.json({ error: "LLM_UNAVAILABLE" }, { status: 503 });
  const cat = await currentCatalog();
  if (!cat.ok) return Response.json({ error: cat.error }, { status: cat.http });
  const r = await parseText(parsed.data.text, llm, { catalog: cat.catalog });
  return Response.json(r.body, { status: r.http });
}
