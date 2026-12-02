// Gerbang tombol Approve di langkah 4. Murni dan tanpa jaringan, supaya bisa diuji tanpa tx.
// Approve hanya boleh dari burner yang alamat EVM-nya sama dengan buyer di mandat yang sudah ditandatangani.
export type ApproveGateInput = {
  hasBurner: boolean;
  burnerEvm: string | null;
  signedBuyer: string | null;
  windowLive: boolean | null;
  hasToken: boolean;
  amount: bigint;
};

// Mengembalikan alasan kenapa approve tidak boleh jalan, atau null kalau boleh.
export function approveBlock(i: ApproveGateInput): string | null {
  if (!i.hasBurner) return "Set up your wallet first (step 3).";
  if (!i.signedBuyer) return "Sign the mandate first.";
  if (!i.hasToken) return "fUSD token address is not configured.";
  if (i.amount <= 0n) return "Nothing to approve: the signed total is 0.";
  if (i.burnerEvm === null || i.windowLive === null) return "Press Check status in the wallet box first.";
  if (i.burnerEvm.toLowerCase() !== i.signedBuyer.toLowerCase()) {
    return "This wallet is not the one you signed for. Press Use this wallet, then sign again.";
  }
  if (!i.windowLive) return "Press Allow payments in the wallet box first.";
  return null;
}
