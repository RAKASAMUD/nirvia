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
  if (!i.hasBurner) return "Create the burner wallet in step 3 first.";
  if (!i.signedBuyer) return "Sign the mandate first.";
  if (!i.hasToken) return "fUSD token address is not configured.";
  if (i.amount <= 0n) return "Nothing to approve: the signed total is 0.";
  if (i.burnerEvm === null || i.windowLive === null) return "Check the burner status first.";
  if (i.burnerEvm.toLowerCase() !== i.signedBuyer.toLowerCase()) {
    return "Approve is off: the burner EVM address does not match the buyer in your signed mandate.";
  }
  if (!i.windowLive) return "Open the EVM window in step 3 first.";
  return null;
}
