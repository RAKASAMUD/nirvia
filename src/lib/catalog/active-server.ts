import { activeCatalog, loadCatalog, type CatalogEntry } from "./catalog";
import { registryAbi } from "@/lib/chain/registry";
import { evmClient } from "@/lib/chain/server";

// Katalog aktif untuk route agen. Tanpa registry: 503. Tidak ada katalog tanpa cek registry.
export async function currentCatalog(): Promise<{ ok: true; catalog: CatalogEntry[] } | { ok: false; http: number; error: string }> {
  const registry = process.env.NEXT_PUBLIC_REGISTRY as `0x${string}` | undefined;
  if (!registry) return { ok: false, http: 503, error: "REGISTRY_NOT_CONFIGURED" };
  const catalog = await activeCatalog(loadCatalog(), (who) =>
    evmClient.readContract({ address: registry, abi: registryAbi, functionName: "isActive", args: [who] }) as Promise<boolean>,
  );
  return { ok: true, catalog };
}
