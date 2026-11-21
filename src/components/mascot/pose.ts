// Matematika pose owl (murni, tanpa DOM). Dipakai MascotViewer untuk kursor, scroll, dan pegas.

export const LIMITS = { yaw: 35, pitch: 12 } as const; // derajat

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export type Spring = { x: number; v: number };

// Pegas teredam (semi-implicit Euler). Langkah dibatasi 1/30 detik supaya tidak meledak saat tab sempat tidak aktif.
export function stepSpring(s: Spring, target: number, dt: number, omega = 6, zeta = 0.9): Spring {
  const h = clamp(dt, 0, 1 / 30);
  const a = omega * omega * (target - s.x) - 2 * zeta * omega * s.v;
  const v = s.v + a * h;
  return { x: s.x + v * h, v };
}

// dx, dy: jarak kursor dari pusat owl (px). range: jarak untuk defleksi penuh.
// Kanan = yaw positif. Di atas = pitch positif (menengadah).
export function pointerTarget(dx: number, dy: number, range: number): { yaw: number; pitch: number } {
  return {
    // "|| 0" membuang -0 supaya pose depan selalu 0.
    yaw: clamp((dx / range) * LIMITS.yaw, -LIMITS.yaw, LIMITS.yaw) || 0,
    pitch: clamp((-dy / range) * LIMITS.pitch, -LIMITS.pitch, LIMITS.pitch) || 0,
  };
}

// Energi scroll 0..1 dengan arah (+1 ke bawah, -1 ke atas). Owl condong dan menoleh ke arah itu.
export function leanFromScroll(energy: number, dir: number): { yaw: number; pitch: number } {
  return { yaw: dir * energy * 6, pitch: dir * energy * 8 };
}

// Sudut kamera dasar model-viewer (theta, phi). phi 75 = pandangan sedikit dari atas, seperti default.
export const BASE_PHI = 75;

// Atribut camera-orbit: owl "menoleh" dengan memutar kamera. Tidak memakai orientation, karena
// model-viewer 4.4 melempar TypeError di ARRenderer.onUpdateScene setiap orientation berubah (jalur AR).
export function orbitAttr(yaw: number, pitch: number): string {
  return `${yaw.toFixed(2)}deg ${(BASE_PHI - pitch).toFixed(2)}deg auto`;
}
