import s from "./mascot.module.css";

export type OwlState = "idle" | "waiting" | "ok" | "fail";

const CLASS: Record<OwlState, string> = {
  idle: "",
  waiting: s.waiting, // diam memeluk saat menunggu
  ok: s.ok, // lompat kecil saat sukses
  fail: s.fail, // menggeleng saat gagal atau ditolak
};

// Maskot kecil untuk status (avatar, loader tx). Pakai poster 2D dan CSS saja, tanpa 3D.
export function OwlStatus({ state = "idle", size = 40, className = "" }: { state?: OwlState; size?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- <img> biasa agar tidak menambah next/image ke route ini
    <img
      src="/mascot/owl-poster.webp"
      alt=""
      width={size}
      height={size}
      decoding="async"
      className={`${s.status} ${CLASS[state]} ${className}`.trim()}
      style={{ width: size, height: size }}
    />
  );
}
