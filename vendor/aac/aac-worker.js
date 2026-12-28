/* Kodiert einen Abschnitt Mono-Ton zu AAC-LC. Der Film wird in Abschnitte geteilt, die mehrere dieser Worker gleichzeitig bearbeiten.
   Rein: { id, pcm: Float32Array, sr, bitrate, from, count }   Raus: { id, data, sizes, desc } mit den Paketen from bis from + count - 1 */
import create from './aac.js';
let mod = null;
const load = () => mod || (mod = create().then((m) => {
  const n = 'number', f = (name, r, a) => m.cwrap(name, r, a);
  return { m, init: f('init_encoder', n, [n, n, n]), frame: f('get_encoder_frame_size', n, [n]), ed: f('get_encoder_extradata', n, [n]), eds: f('get_encoder_extradata_size', n, [n]), inp: f('get_encode_input_ptr', n, [n, n]),
    send: f('send_frame', n, [n, n]), recv: f('receive_packet', n, [n]), flush: f('flush_encoder_start', null, [n]), data: f('get_encoded_data', n, [n]), close: f('close_encoder', null, [n]) };
}));
self.onmessage = async ({ data: q }) => {
  try {
    const e = await load(), ctx = e.init(1, q.sr, q.bitrate); if (!ctx) throw new Error('aac init');
    const N = e.frame(ctx), p0 = e.ed(ctx), desc = e.m.HEAPU8.slice(p0, p0 + e.eds(ctx)), out = [], buf = new Float32Array(N); let k = 0;
    const drain = () => { let s; while ((s = e.recv(ctx)) > 0) { if (k >= q.from && k < q.from + q.count) { const p = e.data(ctx); out.push(e.m.HEAPU8.slice(p, p + s)); } k++; } if (s < 0) throw new Error('aac ' + s); };
    for (let i = 0; i < q.pcm.length; i += N) {
      buf.fill(0); buf.set(q.pcm.subarray(i, i + N));
      const p = e.inp(ctx, N * 4); if (!p) throw new Error('aac mem');
      e.m.HEAPU8.set(new Uint8Array(buf.buffer), p); if (e.send(ctx, BigInt(i)) < 0) throw new Error('aac send'); drain();
    }
    e.flush(ctx); drain(); e.close(ctx);
    const sizes = Uint32Array.from(out, (x) => x.length), all = new Uint8Array(sizes.reduce((a, b) => a + b, 0)); let o = 0; for (const x of out) { all.set(x, o); o += x.length; }
    self.postMessage({ id: q.id, data: all, sizes, desc }, [all.buffer]);
  } catch (e) { self.postMessage({ id: q.id, error: String((e && e.message) || e) }); }
};
