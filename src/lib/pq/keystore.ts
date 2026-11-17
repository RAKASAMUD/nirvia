import type { BuyerKey } from "@/lib/pq/sign";

// Penyimpanan kunci ML-DSA di IndexedDB browser (D15). Hanya dipakai di browser. Data hilang kalau data situs dihapus.
// id: "root" untuk pembeli, "merchant" untuk merchant. Kunci tidak pernah dikirim ke server.
const DB = "nirvia-keys";
const STORE = "keys";
export const ROOT = "root";
export const MERCHANT = "merchant";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveKey(k: BuyerKey, id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put({ publicKey: k.publicKey, secretKey: k.secretKey, createdAt: Date.now() }, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadKey(id: string): Promise<BuyerKey | null> {
  const db = await openDb();
  const rec = await new Promise<{ publicKey: Uint8Array; secretKey: Uint8Array } | undefined>((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return rec ? { publicKey: rec.publicKey, secretKey: rec.secretKey } : null;
}

// Penyimpanan nilai umum (wallet burner). Sama seperti kunci ML-DSA: hanya IndexedDB browser, tidak pernah ke server.
export async function saveRaw(id: string, value: unknown): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadRaw<T>(id: string): Promise<T | null> {
  const db = await openDb();
  const v = await new Promise<T | undefined>((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(id);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return v ?? null;
}
