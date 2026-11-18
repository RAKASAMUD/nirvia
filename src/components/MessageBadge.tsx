// Badge status pesan: terverifikasi atau tidak. UI saja. Kontrak tetap yang memutus (A9).
export function MessageBadge({ verified }: { verified: boolean | null }) {
  if (verified === null) return null;
  return (
    <span data-testid="message-badge" className={`ui-chip ${verified ? "ui-chip-ok" : "ui-chip-warn"}`}>
      {verified ? "Verified: merchant signature matches" : "Not verified: signature does not match the message"}
    </span>
  );
}
