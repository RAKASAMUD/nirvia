import { answerChat } from "@/lib/agent/handlers";
import { getLlm } from "@/lib/agent/llm";

// Tanya jawab agent. Hanya mengembalikan teks jawaban. Tidak menerima mandat, kunci, atau alamat, dan tidak memicu aksi apa pun.
export async function POST(req: Request) {
  const json = await req.json().catch(() => null);
  const llm = getLlm();
  if (!llm) return Response.json({ error: "LLM_UNAVAILABLE" }, { status: 503 });
  const r = await answerChat(json, llm);
  return Response.json(r.body, { status: r.http });
}
