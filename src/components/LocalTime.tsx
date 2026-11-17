import { formatUnixLocal } from "@/lib/format";

// Waktu unix ditampilkan sebagai jam lokal. Nilai mentah ada di atribut title.
export function LocalTime({ unix }: { unix: number }) {
  return <time dateTime={new Date(unix * 1000).toISOString()} title={String(unix)}>{formatUnixLocal(unix)}</time>;
}
