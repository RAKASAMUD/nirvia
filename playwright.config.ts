import { defineConfig } from "@playwright/test";

// Alamat publik untuk tes saja. Bukan rahasia. Escrow dan token di sini adalah alamat spike, bukan produksi.
const testEnv = {
  NEXT_PUBLIC_ESCROW: process.env.NEXT_PUBLIC_ESCROW || "0x5c817a22039d1f3f1fc4f85a7a214aa35ac74c4f",
  NEXT_PUBLIC_AGENT_EVM: process.env.NEXT_PUBLIC_AGENT_EVM || "0xa6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6",
  NEXT_PUBLIC_FUSD: process.env.NEXT_PUBLIC_FUSD || "0x81002be9d3161cde8c99dfb141931a2cec495b3e",
};

export default defineConfig({
  testDir: "e2e",
  use: { baseURL: "http://localhost:3000" },
  webServer: {
    command: "npm run dev -- -p 3000",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 120_000,
    env: { ...process.env, ...testEnv } as Record<string, string>,
  },
});
