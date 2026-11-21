import { OwlStatus, type OwlState } from "@/components/mascot/OwlStatus";
import s from "./TxLoader.module.css";

// Loader saat menunggu tx: maskot diam memeluk. Setelah selesai: lompat (ok) atau menggeleng (fail).
// Teks status tetap dibacakan lewat aria-live.
export function TxLoader({ label, state = "waiting" }: { label: string; state?: OwlState }) {
  return (
    <div className={s.loader}>
      <OwlStatus state={state} size={32} />
      <p className={s.text} aria-live="polite">{label}</p>
    </div>
  );
}
