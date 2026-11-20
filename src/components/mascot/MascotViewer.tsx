"use client";

import { createElement, useEffect, useState } from "react";
import Image from "next/image";
import s from "./mascot.module.css";

const POSTER = "/mascot/owl-poster.webp";
const MODEL = "/mascot/owl.glb";
const SMALL_SCREEN = "(max-width: 860px)";
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

// Model 3D hanya di klien dan hanya di layar lebar tanpa reduced motion. Selain itu cukup poster WebP.
export function MascotViewer() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (window.matchMedia(SMALL_SCREEN).matches || window.matchMedia(REDUCED_MOTION).matches) return;
    let alive = true;
    import("@google/model-viewer")
      .then(() => {
        if (alive) setReady(true);
      })
      .catch(() => {
        // Gagal memuat library: poster tetap tampil.
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className={s.frame}>
      {ready ? (
        createElement("model-viewer", {
          src: MODEL,
          poster: POSTER,
          alt: "Nirvia agent: a green owl carrying a case and a satchel",
          "camera-controls": "",
          "auto-rotate": "",
          "rotation-per-second": "12deg",
          "disable-zoom": "",
          "interaction-prompt": "none",
          "environment-image": "neutral",
          "shadow-intensity": "0.6",
          exposure: "1",
          loading: "lazy",
        } as Record<string, string>)
      ) : (
        <Image
          src={POSTER}
          alt="Nirvia agent: a green owl carrying a case and a satchel"
          width={768}
          height={768}
          sizes="(max-width: 860px) 100vw, 520px"
          className={s.poster}
        />
      )}
    </div>
  );
}
