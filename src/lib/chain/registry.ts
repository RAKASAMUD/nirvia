// Status merchant dari kontrak NirviaRegistry. Merchant hanya tampil di katalog kalau isActive == true.
// Gagal baca dianggap tidak aktif (fail closed).

export const registryAbi = [
  {
    type: "function",
    name: "isActive",
    inputs: [{ name: "who", type: "address" }],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "view",
  },
] as const;

export type IsActive = (who: `0x${string}`) => Promise<boolean>;

export async function filterActiveMerchants(merchants: `0x${string}`[], isActive: IsActive): Promise<`0x${string}`[]> {
  const flags = await Promise.all(
    merchants.map(async (m) => {
      try {
        return (await isActive(m)) === true;
      } catch {
        return false;
      }
    }),
  );
  return merchants.filter((_, i) => flags[i]);
}
