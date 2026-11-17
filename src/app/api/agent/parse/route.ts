import { z } from "zod";
import { parseText } from "@/lib/agent/handlers";
import { getLlm } from "@/lib/agent/llm";


const Body = z.object({ text: z.string().min(1).max(2000) });

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "BAD_REQUEST" }, { status: 400 });
  const llm = getLlm();
  if (!llm) return Response.json({ error: "LLM_UNAVAILABLE" }, { status: 503 });
  const r = await parseText(parsed.data.text, llm);
  return Response.json(r.body, { status: r.http });
}
