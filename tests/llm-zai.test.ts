import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { getLlm } from "@/lib/agent/llm";

// glm-4.7-flash mengirim reasoning panjang: max_tokens harus besar, timeout minimal 60 detik, dan hanya message.content yang dibaca.
describe("adapter zai", () => {
  beforeEach(() => {
    process.env.LLM_PROVIDER = "zai";
    process.env.ZAI_API_KEY = "test-key-not-real";
    process.env.LLM_BASE_URL = "https://example.invalid/v4";
    process.env.LLM_MODEL = "glm-test";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("request memakai max_tokens besar dan sinyal timeout", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "{\"a\":1}", reasoning_content: "panjang" } }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const llm = getLlm();
    expect(llm).not.toBeNull();
    const out = await llm!.complete("halo");
    expect(out).toBe("{\"a\":1}");
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.max_tokens).toBeGreaterThanOrEqual(1024);
    expect(init.signal).toBeDefined();
    expect(body.thinking).toBeUndefined();
  });

  test("LLM_THINKING=disabled mengirim thinking.type disabled (zai)", async () => {
    process.env.LLM_THINKING = "disabled";
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await getLlm()!.complete("halo");
    delete process.env.LLM_THINKING;
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).thinking).toEqual({ type: "disabled" });
  });
});

describe("adapter zai: retry 429/5xx", () => {
  beforeEach(() => {
    process.env.LLM_PROVIDER = "zai";
    process.env.ZAI_API_KEY = "test-key-not-real";
    process.env.LLM_BASE_URL = "https://example.invalid/v4";
    process.env.LLM_MODEL = "glm-test";
    process.env.LLM_RETRY_MS = "0";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const ok = () => new Response(JSON.stringify({ choices: [{ message: { content: "{\"ok\":1}" } }] }), { status: 200 });
  const busy = () => new Response("overloaded", { status: 429 });

  test("429 dua kali lalu 200: berhasil", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(busy()).mockResolvedValueOnce(busy()).mockResolvedValueOnce(ok());
    vi.stubGlobal("fetch", fetchMock);
    expect(await getLlm()!.complete("x")).toBe("{\"ok\":1}");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  test("429 terus menerus: gagal setelah 3 percobaan, tidak pernah mengembalikan teks kosong", async () => {
    const fetchMock = vi.fn(async () => busy());
    vi.stubGlobal("fetch", fetchMock);
    await expect(getLlm()!.complete("x")).rejects.toThrow("LLM HTTP 429");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
