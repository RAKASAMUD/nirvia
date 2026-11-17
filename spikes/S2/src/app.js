// S2: ML-DSA-87 keygen, sign, verify inside the browser runtime (no server).
import { pqKeyFromSeed, pqSign, pqVerify, toHex } from "@qorechain/qoresign";

const hex = (u8) => toHex(u8);
const bytesOf = (s) => new TextEncoder().encode(s);

export function runS2() {
  const out = { runtime: { userAgent: navigator.userAgent, crossOriginIsolated: self.crossOriginIsolated } };
  const t0 = performance.now();
  // Seed is generated in-page and never leaves it (only public key/signature are exported).
  const seed = new Uint8Array(32);
  crypto.getRandomValues(seed);
  const kp = pqKeyFromSeed(seed);
  out.keygenMs = +(performance.now() - t0).toFixed(1);
  out.pubkeyLen = kp.publicKey.length;
  out.secretKeyLen = kp.secretKey.length;

  const msg = bytesOf("nirvia-s2 mandate sample: maxTotal=500000 merchant=qor1example");
  let t = performance.now();
  const sig = pqSign(kp.secretKey, msg);            // deterministic (default)
  out.signMs = +(performance.now() - t).toFixed(1);
  out.sigLen = sig.length;

  const sigAgain = pqSign(kp.secretKey, msg);
  out.deterministic = hex(sig) === hex(sigAgain);   // same message -> same signature?
  const sigHedged1 = pqSign(kp.secretKey, msg, { hedged: true });
  const sigHedged2 = pqSign(kp.secretKey, msg, { hedged: true });
  out.hedgedDiffers = hex(sigHedged1) !== hex(sigHedged2);

  t = performance.now();
  out.verifyOk = pqVerify(kp.publicKey, msg, sig);
  out.verifyMs = +(performance.now() - t).toFixed(1);
  out.verifyHedgedOk = pqVerify(kp.publicKey, msg, sigHedged1);
  out.verifyWrongMsg = pqVerify(kp.publicKey, bytesOf("tampered"), sig);
  const bad = sig.slice(); bad[10] ^= 1;
  out.verifyTamperedSig = pqVerify(kp.publicKey, msg, bad);
  out.verifyWrongKey = (() => { const o = pqKeyFromSeed(new Uint8Array(32).fill(7)); return pqVerify(o.publicKey, msg, sig); })();

  // Export only public material for the on-chain cross-check (no seed, no secret key).
  out.vector = { pubkeyHex: hex(kp.publicKey), sigHex: hex(sig), msgHex: hex(msg) };
  return out;
}

window.runS2 = runS2;
window.S2_DONE = false;
try { window.S2_RESULT = runS2(); } catch (e) { window.S2_RESULT = { error: String(e && e.stack || e) }; }
window.S2_DONE = true;
