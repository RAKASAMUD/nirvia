import type { BuyerKey } from "@/lib/pq/sign";

// Penyimpanan kunci pembeli di IndexedDB browser (D15). Hanya dipakai di browser. Data hilang kalau data situs dihapus.
const DB = "nirvia-keys";
const STORE = "keys";
const ROOT = "root";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveBuyerKey(k: BuyerKey): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put({ publicKey: k.publicKey, secretKey: k.secretKey, createdAt: Date.now() }, ROOT);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadBuyerKey(): Promise<BuyerKey | null> {
  const db = await openDb();
  const rec = await new Promise<{ publicKey: Uint8Array; secretKey: Uint8Array } | undefined>((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(ROOT);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return rec ? { publicKey: rec.publicKey, secretKey: rec.secretKey } : null;
}
