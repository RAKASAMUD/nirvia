// Badge status pesan: terverifikasi atau tidak. UI saja. Kontrak tetap yang memutus (A9).
// reason: alasan pertama dari halaman (tanda tangan salah, keranjang tak terbaca, atau tidak cocok dengan mandat).
export function MessageBadge({ verified, reason }: { verified: boolean | null; reason?: string }) {
  if (verified === null) return null;
  return (
    <span data-testid="message-badge" className={`ui-chip ${verified ? "ui-chip-ok" : "ui-chip-warn"}`}>
      {verified ? "Verified: merchant signature matches" : `Not verified: ${reason ?? "the cart does not match your mandate"}`}
    </span>
  );
}
