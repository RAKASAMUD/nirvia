// Badge status pesan: terverifikasi atau tidak. UI saja. Kontrak tetap yang memutus (A9).
export function MessageBadge({ verified }: { verified: boolean | null }) {
  if (verified === null) return null;
  return (
    <span data-testid="message-badge" className={verified ? "text-green-700" : "text-red-600"}>
      {verified ? "Terverifikasi (tanda tangan merchant cocok)" : "Tidak terverifikasi: tanda tangan tidak cocok dengan isi pesan"}
    </span>
  );
}
