/* Trennt einen Abschnitt Ton in Stimme und Rest (SCNet mit ONNX Runtime, siehe js/separate.js). Alles läuft auf dem Gerät.
   Nachrichten an dieses Skript:  { type: 'load', model: ArrayBuffer }   { type: 'run', id, l, r } (Float32Array, je SEG Werte, 44100 Hz)
   Nachrichten von diesem Skript: { type: 'ready' }   { type: 'done', id, l, r } (nur die Stimme)   { type: 'error', message } */
import * as ort from '../vendor/transformers/ort.wasm.min.mjs';

// ONNX Runtime liegt schon für die Untertitel im eigenen Ordner. Ohne Spezial-Header der Seite läuft es mit einem Thread.
const base = new URL('../vendor/transformers/', import.meta.url).href;
ort.env.wasm.wasmPaths = { mjs: base + 'ort-wasm-simd-threaded.mjs', wasm: base + 'ort-wasm-simd-threaded.wasm' };
ort.env.wasm.numThreads = 1;

// Vorgaben des Modells: Fensterlänge, Schrittweite, Frequenzen, Fenster je Abschnitt; die Stimme ist die letzte von vier Quellen
const N = 4096, HOP = 1024, F = N / 2 + 1, T = 476, VOICE = 3, SCALE = 1 / Math.sqrt(N);
let session = null;

/* Schnelle Fourier-Transformation der Länge N, rechnet direkt in re und im */
const COS = new Float64Array(N / 2), SIN = new Float64Array(N / 2), REV = new Uint16Array(N);
for (let i = 0; i < N / 2; i++) { COS[i] = Math.cos((2 * Math.PI * i) / N); SIN[i] = Math.sin((2 * Math.PI * i) / N); }
for (let i = 1; i < N; i++) REV[i] = (REV[i >> 1] >> 1) | (i & 1 ? N / 2 : 0);
function fft(re, im) {
  for (let i = 0; i < N; i++) { const j = REV[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= N; size *= 2) {
    const half = size / 2, step = N / size;
    for (let a = 0; a < N; a += size) for (let k = 0; k < half; k++) {
      const c = COS[k * step], s = SIN[k * step], p = a + k, q = p + half;
      const x = re[q] * c + im[q] * s, y = im[q] * c - re[q] * s;
      re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y;
    }
  }
}

/* Beide Kanäle stecken als Real- und Imaginärteil in einer einzigen Transformation */
function spectrum(l, r) {
  const out = new Float32Array(4 * F * T), re = new Float64Array(N), im = new Float64Array(N), len = l.length, P = F * T;
  const at = (i) => (i < 0 ? -i : i >= len ? 2 * (len - 1) - i : i);   // am Rand gespiegelt
  for (let t = 0; t < T; t++) {
    const from = t * HOP - N / 2;
    for (let i = 0; i < N; i++) { const k = at(from + i); re[i] = l[k]; im[i] = r[k]; }
    fft(re, im);
    for (let f = 0; f < F; f++) {
      const g = (N - f) % N, a = f * T + t, h = SCALE / 2;
      out[a] = (re[f] + re[g]) * h; out[P + a] = (im[f] - im[g]) * h;
      out[2 * P + a] = (im[f] + im[g]) * h; out[3 * P + a] = (re[g] - re[f]) * h;
    }
  }
  return out;
}
function sound(z, off, len) {
  const L = new Float64Array(len + N), R = new Float64Array(len + N), n = new Float64Array(len + N), re = new Float64Array(N), im = new Float64Array(N), P = F * T;
  for (let t = 0; t < T; t++) {
    for (let f = 0; f < F; f++) {
      const a = off + f * T + t, g = (N - f) % N, edge = f === g;
      const lr = z[a], li = edge ? 0 : z[P + a], rr = z[2 * P + a], ri = edge ? 0 : z[3 * P + a];
      // rückwärts gerechnet als Vorwärts-Transformation mit vertauschtem Vorzeichen der Frequenz
      re[g] = lr - ri; im[g] = li + rr; re[f] = lr + ri; im[f] = rr - li;
    }
    fft(re, im);
    for (let i = 0, p = t * HOP; i < N && p < len + N; i++, p++) { L[p] += re[i]; R[p] += im[i]; n[p]++; }
  }
  const cut = (x) => { const o = new Float32Array(len); for (let i = 0; i < len; i++) o[i] = (x[i + N / 2] / (n[i + N / 2] || 1)) * SCALE; return o; };
  return [cut(L), cut(R)];
}

self.onmessage = async (ev) => {
  const m = ev.data;
  try {
    if (m.type === 'load') { session = await ort.InferenceSession.create(m.model, { executionProviders: ['wasm'] }); self.postMessage({ type: 'ready' }); return; }
    const input = new ort.Tensor('float32', spectrum(m.l, m.r), [1, 4, F, T]);
    const out = (await session.run({ [session.inputNames[0]]: input }))[session.outputNames[0]];
    const [l, r] = sound(out.data, VOICE * 4 * F * T, m.l.length);
    out.dispose();
    self.postMessage({ type: 'done', id: m.id, l, r }, [l.buffer, r.buffer]);
  } catch (e) { self.postMessage({ type: 'error', message: (e && e.message) || String(e) }); }
};
