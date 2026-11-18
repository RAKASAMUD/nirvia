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
    return { ok: false, reason: `tx rejected, code ${input.code}` };
  }
  if (input.events.includes(EXECUTION_FAILED_EVENT)) {
    return { ok: false, reason: `code 0 but event ${EXECUTION_FAILED_EVENT} is present` };
  }
  if (input.receiptStatus === undefined) {
    return { ok: false, reason: "EVM receipt not yet available, not counted as success" };
  }
  if (input.receiptStatus !== 1) {
    return { ok: false, reason: `execution status ${input.receiptStatus} (not execution-ok)` };
  }
  return { ok: true, reason: "success: code 0, no failure event, receipt status 1" };
}
