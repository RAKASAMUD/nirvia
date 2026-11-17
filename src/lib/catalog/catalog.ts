import fs from "node:fs";
import path from "node:path";

// Katalog dari data/catalog/*.json. Alamat merchant hanya dipakai server. Model tidak pernah melihatnya.
export type CatalogItem = { sku: string; title: string; price: string; attributes: Record<string, string> };
export type CatalogEntry = { id: string; merchant: `0x${string}`; name: string; items: CatalogItem[] };

export function loadCatalog(dir = path.join(process.cwd(), "data", "catalog")): CatalogEntry[] {
  const out: CatalogEntry[] = [];
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".json"))) {
    out.push(...(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as CatalogEntry[]));
  }
  return out;
}

// Fail closed: merchant yang tidak aktif di registry dibuang. Gagal baca dianggap tidak aktif.
export async function activeCatalog(
  list: CatalogEntry[],
  isActive: (who: `0x${string}`) => Promise<boolean>,
): Promise<CatalogEntry[]> {
  const flags = await Promise.all(list.map((c) => isActive(c.merchant).then((v) => v === true, () => false)));
  return list.filter((_, i) => flags[i]);
}
