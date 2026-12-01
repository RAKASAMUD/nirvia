// Penyedia LLM untuk agen. Kalau tidak dikonfigurasi, getLlm() mengembalikan null dan route menjawab 503.
// Tidak ada key yang ditulis di kode. Provider "fake" hanya aktif saat tes (NODE_ENV=test).

export type LlmClient = { complete(prompt: string): Promise<string> };

type Compat = { base: string; key: string; model: string; retryMs: number; thinking?: string };

// Adapter OpenAI-compatible. Retry hanya untuk 429 dan 5xx (kapasitas penyedia). Maksimal 3 percobaan.
function openAiCompatible(c: Compat): LlmClient {
  return {
    complete: async (prompt: string) => {
      let lastStatus = 0;
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) await new Promise((res) => setTimeout(res, c.retryMs * attempt));
        const r = await fetch(`${c.base}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${c.key}` },
          body: JSON.stringify({
            model: c.model,
            messages: [{ role: "user", content: prompt }],
            temperature: 0,
            // glm-4.7-flash menulis reasoning panjang lebih dulu. max_tokens kecil membuat respons kosong.
            max_tokens: 4096,
            // Z.ai: LLM_THINKING=disabled mematikan reasoning (glm-4.5-flash jadi ~6 detik, bukan >60 detik).
            ...(c.thinking ? { thinking: { type: c.thinking } } : {}),
          }),
          signal: AbortSignal.timeout(60_000),
        });
        lastStatus = r.status;
        if (r.status === 429 || r.status >= 500) continue;
        if (!r.ok) throw new Error(`LLM HTTP ${r.status}`);
        const j = await r.json();
        return String(j?.choices?.[0]?.message?.content ?? "");
      }
      throw new Error(`LLM HTTP ${lastStatus}`);
    },
  };
}

// Fallback hanya ke Groq dan hanya bila utama gagal. Groq aktif bila GROQ_API_KEY dan GROQ_MODEL ada.
function withFallback(primary: LlmClient, fallback: LlmClient | null): LlmClient {
  if (!fallback) return primary;
  return {
    complete: async (prompt: string) => {
      try {
        return await primary.complete(prompt);
      } catch {
        return fallback.complete(prompt);
      }
    },
  };
}

export function getLlm(): LlmClient | null {
  const provider = process.env.LLM_PROVIDER;
  if (!provider || provider === "none") return null;

  if (provider === "fake") {
    if (process.env.NODE_ENV !== "test") return null;
    return { complete: async () => process.env.FAKE_LLM_REPLY ?? "" };
  }

  // groq dan zai: adapter OpenAI-compatible. Endpoint dan key diambil dari env. Tanpa keduanya = tidak tersedia.
  const key = provider === "groq" ? process.env.GROQ_API_KEY : provider === "zai" ? process.env.ZAI_API_KEY : undefined;
  const base = process.env.LLM_BASE_URL;
  if (!key || !base) return null;
  const retryMs = Number(process.env.LLM_RETRY_MS ?? 3000);
  const primary = openAiCompatible({ base, key, model: process.env.LLM_MODEL ?? "", retryMs, thinking: provider === "zai" ? process.env.LLM_THINKING || undefined : undefined });

  // Fallback hanya dari zai ke Groq. Model Groq wajib di-set sendiri (tidak ditebak di kode).
  const groqKey = process.env.GROQ_API_KEY;
  const groqModel = process.env.GROQ_MODEL;
  const fallback =
    provider === "zai" && groqKey && groqModel
      ? openAiCompatible({ base: process.env.GROQ_BASE_URL ?? "https://api.groq.com/openai/v1", key: groqKey, model: groqModel, retryMs })
      : null;
  return withFallback(primary, fallback);
}

// Ambil objek JSON pertama dari keluaran LLM. Mengembalikan undefined kalau tidak ada.
export function extractJson(raw: string): unknown {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return undefined;
  }
}
