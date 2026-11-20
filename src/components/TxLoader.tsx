import s from "./TxLoader.module.css";

// Loader saat menunggu tx: poster maskot berputar pelan. Berhenti kalau prefers-reduced-motion. Teks status tetap dibacakan.
// Sengaja <img> biasa, bukan next/image: next/image menambah ±15 KB JS ke setiap route yang memakai loader ini.
export function TxLoader({ label }: { label: string }) {
  return (
    <div className={s.loader}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/mascot/owl-poster.webp" alt="" width={32} height={32} className={s.spin} />
      <p className={s.text} aria-live="polite">{label}</p>
    </div>
  );
}
