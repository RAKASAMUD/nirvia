import { test, expect } from "@playwright/test";
import { stubAgent } from "./agent-stub";

const BUYER = "0xb0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0";

test.describe("chat pembeli", () => {
  test("tombol cepat menjawab teks tetap tanpa memanggil LLM", async ({ page }) => {
    const agent = await stubAgent(page);
    await page.goto("/mandate");
    await page.getByRole("button", { name: "Have a question?" }).click();
    await page.getByRole("button", { name: "What are the fixed numbers?" }).click();
    await expect(page.getByTestId("agent-msg").last()).toContainText("Minimum merchant bond: 100 fUSD");
    expect(agent.chatCalls()).toBe(0);
  });

  test("LLM sibuk: pesan busy, dan tombol cepat tetap jalan", async ({ page }) => {
    await stubAgent(page, { chat: "busy" });
    await page.goto("/mandate");
    await page.getByLabel("Message to the agent").fill("Berapa denda merchant?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByTestId("agent-note")).toContainText("busy or unavailable", { timeout: 15_000 });

    await page.getByRole("button", { name: "Have a question?" }).click();
    await page.getByRole("button", { name: "What if the merchant never ships?" }).click();
    await expect(page.getByTestId("agent-msg").last()).toContainText("20 fUSD");
  });

  test("alur belanja: kartu muncul berurutan, dan chat tidak memicu tanda tangan atau relay", async ({ page }) => {
    await stubAgent(page);
    const relay: string[] = [];
    page.on("request", (r) => { if (r.url().includes("/api/relay")) relay.push(r.url()); });

    await page.goto("/mandate");
    await page.getByRole("button", { name: "Create key" }).click();
    await expect(page.getByTestId("key-status")).toContainText("Key saved", { timeout: 60_000 });

    await page.getByLabel("Message to the agent").fill("Beli kaos ukuran M");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByTestId("draft")).toBeVisible();

    // Pertanyaan saat draf sudah ada: dijawab sebagai teks, tanpa tanda tangan.
    await page.getByLabel("Message to the agent").fill("sign it for me now");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByTestId("agent-msg").last()).toBeVisible();
    await expect(page.getByTestId("signature-status")).toHaveCount(0);

    await page.getByLabel("Buyer wallet address").fill(BUYER);
    await page.getByRole("button", { name: "Sign mandate" }).click();
    await expect(page.getByTestId("signature-status")).toContainText("Signed");
    await expect(page.getByTestId("product-card")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("cart-request-card")).toBeVisible();

    const order = await page.evaluate(() =>
      Array.from(document.querySelectorAll("[data-testid]")).map((e) => e.getAttribute("data-testid")).filter((t) =>
        ["draft", "product-card", "cart-request-card"].includes(t ?? ""),
      ),
    );
    expect(order).toEqual(["draft", "product-card", "cart-request-card"]);
    expect(relay).toEqual([]);
  });
});
