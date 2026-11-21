"use client";

import { useEffect, useRef, useState, type ElementType } from "react";
import { BASE_PHI, LIMITS, clamp, leanFromScroll, orbitAttr, pointerTarget, stepSpring, type Spring } from "./pose";
import s from "./mascot.module.css";

const POSTER = "/mascot/owl-poster.webp";
const MODEL = "/mascot/owl.glb";
const ALT = "Nirvia agent: a green owl carrying a case and a satchel";
const SMALL_SCREEN = "(max-width: 860px)";
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const IDLE_MS = 2000; // tanpa gerak mouse selama ini: owl kembali ke pose depan
const POINTER_RANGE = 420; // px dari pusat owl untuk defleksi penuh
const SPIN_FROM = -170; // yaw awal saat section Meet the agent masuk layar (membelakangi pembaca)
// Tag custom element model-viewer. Atribut bertanda hubung tidak diketik TypeScript; itu disengaja.
const ModelViewer = "model-viewer" as unknown as ElementType;
const SMALL_DISPLAY_LIMIT = 70; // poster 2D: batas putaran yang ditampilkan (derajat)

type Variant = "hero" | "agent";

// Hero: owl tanpa bingkai. Agent: kartu putih seperti di section Meet the agent.
// 3D (model-viewer) hanya di layar lebar tanpa reduced motion; selain itu poster 2D yang ikut bergerak lewat CSS transform.
// Reduced motion: tanpa loop, tanpa lean, tanpa spin, tanpa melayang. Poster diam.
export function MascotViewer({ variant }: { variant: Variant }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const modelRef = useRef<HTMLElement | null>(null);
  const posterRef = useRef<HTMLImageElement>(null);
  const [modelReady, setModelReady] = useState(false);

  // 3D hanya di layar lebar tanpa reduced motion. Library dimuat dinamis (tidak masuk bundle route lain).
  useEffect(() => {
    if (window.matchMedia(SMALL_SCREEN).matches || window.matchMedia(REDUCED_MOTION).matches) return;
    let alive = true;
    import("@google/model-viewer")
      .then(() => alive && setModelReady(true))
      .catch(() => undefined); // gagal memuat library: poster tetap tampil
    return () => {
      alive = false;
    };
  }, []);

  // Loop pose. Berjalan sekali per varian; langsung keluar kalau reduced motion.
  useEffect(() => {
    if (window.matchMedia(REDUCED_MOTION).matches) return;
    const frame = frameRef.current;
    if (!frame) return;

    let visible = false;
    let yaw: Spring = { x: 0, v: 0 };
    let pitch: Spring = { x: 0, v: 0 };
    let pointer: { x: number; y: number; t: number } | null = null;
    let energy = 0;
    let dir = 0;
    let lastY = window.scrollY;
    let spinPending = variant === "agent";
    let raf = 0;
    let last = performance.now();
    let lastModel: HTMLElement | null = null;
    let lastYaw = NaN;
    let lastPitch = NaN;

    const io = new IntersectionObserver(
      ([e]) => {
        visible = e.isIntersecting;
        if (spinPending && e.isIntersecting && e.intersectionRatio >= 0.35) {
          spinPending = false;
          yaw = { x: SPIN_FROM, v: 0 }; // berputar menghadap pembaca
        }
      },
      { threshold: [0, 0.35] },
    );
    io.observe(frame);

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "mouse") pointer = { x: e.clientX, y: e.clientY, t: performance.now() };
    };
    const onScroll = () => {
      if (variant !== "hero") return;
      const y = window.scrollY;
      const dy = y - lastY;
      lastY = y;
      if (dy !== 0) {
        dir = Math.sign(dy);
        energy = Math.min(1, energy + Math.abs(dy) / 240);
      }
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });

    const apply = (y: number, p: number) => {
      const m = modelRef.current;
      if (m) {
        if (m !== lastModel) {
          lastModel = m;
          lastYaw = NaN;
        }
        if (Math.abs(y - lastYaw) < 0.05 && Math.abs(p - lastPitch) < 0.05) return;
        lastYaw = y;
        lastPitch = p;
        m.setAttribute("camera-orbit", orbitAttr(y, p));
        return;
      }
      const img = posterRef.current;
      if (img) {
        const ry = clamp(y * 0.7, -SMALL_DISPLAY_LIMIT, SMALL_DISPLAY_LIMIT);
        img.style.transform = `perspective(720px) rotateY(${ry.toFixed(2)}deg) rotateX(${(-p * 0.9).toFixed(2)}deg)`;
      }
    };

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      energy *= Math.exp(-dt * 2.2);
      if (energy < 0.001) {
        energy = 0;
        dir = 0;
      }

      let base = { yaw: 0, pitch: 0 };
      if (pointer && now - pointer.t < IDLE_MS) {
        const r = frame.getBoundingClientRect();
        base = pointerTarget(pointer.x - (r.left + r.width / 2), pointer.y - (r.top + r.height / 2), POINTER_RANGE);
      }
      const lean = variant === "hero" ? leanFromScroll(energy, dir) : { yaw: 0, pitch: 0 };
      const tYaw = clamp(base.yaw + lean.yaw, -LIMITS.yaw, LIMITS.yaw);
      const tPitch = clamp(base.pitch + lean.pitch, -LIMITS.pitch, LIMITS.pitch);
      yaw = stepSpring(yaw, tYaw, dt);
      pitch = stepSpring(pitch, tPitch, dt);
      if (visible) apply(yaw.x, pitch.x);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", onScroll);
    };
  }, [variant]);

  const frameClass = variant === "hero" ? s.bare : s.frame;
  const alt = variant === "agent" ? ALT : "";

  return (
    <div ref={frameRef} className={frameClass}>
      <div className={s.lift}>
        {modelReady ? (
          <ModelViewer
            ref={modelRef}
            src={MODEL}
            poster={POSTER}
            alt={alt}
            disable-zoom=""
            interaction-prompt="none"
            environment-image="neutral"
            shadow-intensity={variant === "hero" ? "0" : "0.6"}
            shadow-softness="1"
            exposure="1"
            camera-orbit={`0deg ${BASE_PHI}deg auto`}
            loading="lazy"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- <img> biasa: poster kecil, tanpa next/image di route ini
          <img ref={posterRef} src={POSTER} alt={alt} width={768} height={768} decoding="async" className={s.poster} />
        )}
      </div>
    </div>
  );
}
