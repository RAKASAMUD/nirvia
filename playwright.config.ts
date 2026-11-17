import { defineConfig } from "@playwright/test";

// Alamat publik untuk tes saja. Bukan rahasia. Escrow dan token di sini adalah alamat testnet (escrow dari deploy Task 16, token fUSD resmi).
const testEnv = {
  NEXT_PUBLIC_ESCROW: process.env.NEXT_PUBLIC_ESCROW || "0xc7bb9211262ed9140632701b726eb5d5fdd1cd64",
  NEXT_PUBLIC_AGENT_EVM: process.env.NEXT_PUBLIC_AGENT_EVM || "0xa6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6",
  NEXT_PUBLIC_FUSD: process.env.NEXT_PUBLIC_FUSD || "0x97143b771d34ddb9130b807b135ae675a5a963ca",
};

export default defineConfig({
  testDir: "e2e",
  use: { baseURL: "http://localhost:3100" },
  webServer: {
    command: "npm run build && npm run start -- -p 3100",
    url: "http://localhost:3100",
    reuseExistingServer: true,
    timeout: 120_000,
    env: { ...process.env, ...testEnv } as Record<string, string>,
  },
});
