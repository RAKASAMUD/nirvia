import fs from "node:fs";
import path from "node:path";
import { filterActiveMerchants, registryAbi } from "@/lib/chain/registry";
import { evmClient } from "@/lib/chain/server";

type CatalogMerchant = { merchant: `0x${string}`; name: string; items: unknown[] };

// Katalog dibaca dari data/catalog/*.json (D12). Hanya merchant yang aktif di registry yang dikembalikan.
function loadCatalog(): CatalogMerchant[] {
  const dir = path.join(process.cwd(), "data", "catalog");
  const out: CatalogMerchant[] = [];
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".json"))) {
    const list = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as CatalogMerchant[];
    out.push(...list);
  }
  return out;
}

export async function GET() {
  const registry = process.env.NEXT_PUBLIC_REGISTRY as `0x${string}` | undefined;
  if (!registry) {
    return Response.json({ error: "REGISTRY_NOT_CONFIGURED" }, { status: 503 });
  }
  const catalog = loadCatalog();
  const active = new Set(
    await filterActiveMerchants(
      catalog.map((c) => c.merchant),
      (who) => evmClient.readContract({ address: registry, abi: registryAbi, functionName: "isActive", args: [who] }) as Promise<boolean>,
    ),
  );
  return Response.json({ merchants: catalog.filter((c) => active.has(c.merchant)) });
}
