import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { getLlm } from "@/lib/agent/llm";
import { parseText } from "@/lib/agent/handlers";

// Ketahanan: retry 429/5xx di penyedia utama, lalu fallback ke Groq bila GROQ_API_KEY dan GROQ_MODEL ada.
const ok = (text: string) => new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), { status: 200 });
const busy = () => new Response("overloaded", { status: 429 });

function setEnv(withGroq: boolean) {
  process.env.LLM_PROVIDER = "zai";
  process.env.ZAI_API_KEY = "test-key-not-real";
  process.env.LLM_BASE_URL = "https://primary.invalid/v4";
  process.env.LLM_MODEL = "glm-test";
  process.env.LLM_RETRY_MS = "0";
  if (withGroq) {
    process.env.GROQ_API_KEY = "test-groq-not-real";
    process.env.GROQ_MODEL = "groq-test-model";
  } else {
    delete process.env.GROQ_API_KEY;
    delete process.env.GROQ_MODEL;
  }
}

describe("fallback ke Groq", () => {
  beforeEach(() => setEnv(true));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("utama 429 tiga kali: jawaban diambil dari Groq", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(busy()).mockResolvedValueOnce(busy()).mockResolvedValueOnce(busy())
      .mockResolvedValueOnce(ok("{\"from\":\"groq\"}"));
    vi.stubGlobal("fetch", f);
    expect(await getLlm()!.complete("x")).toBe("{\"from\":\"groq\"}");
    expect(f).toHaveBeenCalledTimes(4);
    const last = f.mock.calls[3] as unknown as [string, RequestInit];
    expect(last[0]).toContain("api.groq.com");
    expect(JSON.parse(String(last[1].body)).model).toBe("groq-test-model");
  });

  test("utama sukses: Groq tidak dipanggil", async () => {
    const f = vi.fn().mockResolvedValueOnce(ok("{\"from\":\"zai\"}"));
    vi.stubGlobal("fetch", f);
    expect(await getLlm()!.complete("x")).toBe("{\"from\":\"zai\"}");
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("tanpa Groq", () => {
  beforeEach(() => setEnv(false));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("utama 429 terus: gagal, tidak ada fallback", async () => {
    const f = vi.fn(async () => busy());
    vi.stubGlobal("fetch", f);
    await expect(getLlm()!.complete("x")).rejects.toThrow("LLM HTTP 429");
    expect(f).toHaveBeenCalledTimes(3);
  });
});

describe("parse: penyedia penuh dibedakan dari belum dikonfigurasi", () => {
  test("LLM 429 setelah retry menghasilkan LLM_BUSY (503)", async () => {
    const llm = { complete: async () => { throw new Error("LLM HTTP 429"); } };
    const r = await parseText("beli kaos", llm, { catalog: [] });
    expect(r.http).toBe(503);
    expect(r.body.error).toBe("LLM_BUSY");
  });
  test("error lain tetap LLM_UNAVAILABLE", async () => {
    const llm = { complete: async () => { throw new Error("socket hang up"); } };
    const r = await parseText("beli kaos", llm, { catalog: [] });
    expect(r.body.error).toBe("LLM_UNAVAILABLE");
  });
});
