// Klasifikasi hasil tx MsgExecuteEVM. code 0 BUKAN sukses: lihat temuan S3 dan Task 10 (A5 matriks).
// Sukses hanya kalau code 0, tidak ada event abstractaccount_execution_failed, dan receipt EVM status 1.

export const EXECUTION_FAILED_EVENT = "abstractaccount_execution_failed";

export type TxClassification = { ok: boolean; reason: string };

export function classifyTx(input: {
  code: number;
  events: string[];
  receiptStatus: number | undefined;
}): TxClassification {
  if (input.code !== 0) {
    return { ok: false, reason: `tx ditolak, code ${input.code}` };
  }
  if (input.events.includes(EXECUTION_FAILED_EVENT)) {
    return { ok: false, reason: `code 0 tetapi ada event ${EXECUTION_FAILED_EVENT}` };
  }
  if (input.receiptStatus === undefined) {
    return { ok: false, reason: "receipt EVM belum tersedia, tidak dianggap sukses" };
  }
  if (input.receiptStatus !== 1) {
    return { ok: false, reason: `status eksekusi ${input.receiptStatus} (bukan execution-ok)` };
  }
  return { ok: true, reason: "sukses: code 0, tanpa event gagal, receipt status 1" };
}
