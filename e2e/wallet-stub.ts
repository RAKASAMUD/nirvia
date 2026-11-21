import type { Page } from "@playwright/test";

// Merchant demo yang terdaftar dan aktif di testnet (Registry: isActive = true, bond 100 fUSD).
export const MERCHANT2 = "0xEffE2A5bE1AaF5E19358D989C2adFD6B6eB38Fd8";

// Stub window.ethereum untuk tes. Hanya membalas akun dan chain; transaksi tidak dikirim.
export async function stubWallet(page: Page, account: string = MERCHANT2) {
  await page.addInitScript((acc: string) => {
    const eth = {
      isMetaMask: false,
      request: async ({ method }: { method: string }) => {
        if (method === "eth_requestAccounts" || method === "eth_accounts") return [acc];
        if (method === "eth_chainId") return "0x2648";
        if (method === "net_version") return "9800";
        return null;
      },
      on() {},
      removeListener() {},
    };
    Object.defineProperty(window, "ethereum", { value: eth, configurable: true });
  }, account);
}
