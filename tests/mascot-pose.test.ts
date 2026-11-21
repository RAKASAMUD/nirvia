import { describe, expect, it } from "vitest";
import { LIMITS, clamp, leanFromScroll, orbitAttr, pointerTarget, stepSpring } from "@/components/mascot/pose";

describe("pose: batas sudut", () => {
  it("yaw dibatasi ±35 dan pitch ±12 (brief B2)", () => {
    expect(LIMITS).toEqual({ yaw: 35, pitch: 12 });
    expect(clamp(90, -LIMITS.yaw, LIMITS.yaw)).toBe(35);
    expect(clamp(-90, -LIMITS.yaw, LIMITS.yaw)).toBe(-35);
  });

  it("kursor jauh ke kanan dan atas tetap di batas", () => {
    const t = pointerTarget(5000, -5000, 420);
    expect(t.yaw).toBe(35);
    expect(t.pitch).toBe(12);
  });

  it("kursor di kanan memutar owl ke kanan (yaw positif), di atas menengadah (pitch positif)", () => {
    const right = pointerTarget(210, 0, 420);
    expect(right.yaw).toBeGreaterThan(0);
    expect(right.pitch).toBe(0);
    const above = pointerTarget(0, -210, 420);
    expect(above.yaw).toBe(0);
    expect(above.pitch).toBeGreaterThan(0);
  });

  it("kursor tepat di pusat: pose depan", () => {
    expect(pointerTarget(0, 0, 420)).toEqual({ yaw: 0, pitch: 0 });
  });
});

describe("pose: pegas", () => {
  it("konvergen ke target dalam ±1 detik dengan langkah 60fps", () => {
    let sp = { x: 0, v: 0 };
    for (let i = 0; i < 60; i++) sp = stepSpring(sp, 30, 1 / 60);
    expect(Math.abs(sp.x - 30)).toBeLessThan(0.5);
  });

  it("langkah waktu besar tidak meledak (dibatasi 1/30 detik)", () => {
    const sp = stepSpring({ x: 0, v: 0 }, 30, 5);
    expect(Number.isFinite(sp.x)).toBe(true);
    expect(Math.abs(sp.x)).toBeLessThan(100);
  });

  it("dt nol tidak mengubah pose", () => {
    expect(stepSpring({ x: 3, v: 2 }, 30, 0)).toEqual({ x: 3, v: 2 });
  });
});

describe("pose: scroll dan format", () => {
  it("tanpa energi scroll tidak ada lean", () => {
    expect(leanFromScroll(0, 1)).toEqual({ yaw: 0, pitch: 0 });
  });

  it("arah scroll menentukan tanda lean (turun = positif, naik = negatif)", () => {
    expect(leanFromScroll(1, 1).pitch).toBeGreaterThan(0);
    expect(leanFromScroll(1, -1).pitch).toBeLessThan(0);
  });

  it("camera-orbit: theta = yaw, phi = 75 dikurangi pitch", () => {
    expect(orbitAttr(12.345, -3)).toBe("12.35deg 78.00deg auto");
    expect(orbitAttr(0, 0)).toBe("0.00deg 75.00deg auto");
  });
});
