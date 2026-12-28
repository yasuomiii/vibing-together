/* Schnelles Speichern: Bild und Ton umrechnen, so schnell der Computer kann (nicht in Echtzeit), auch bei verdecktem Fenster.
   - VD.Transcode.video(o)   Video, dessen Bilder sich nicht direkt übernehmen lassen (Ogg/Theora der Dub-Packs, VP8, VP9, HEVC …),
                             nach H.264 umrechnen. Liefert { src, info } für VD.Media.remux oder null, wenn es hier nicht geht.
   - VD.Transcode.aac(o)     Ton nach AAC, wenn der Browser das nicht selbst kann (Firefox, Zen, manche Linux-Browser) */
(function () {
  const VD = (window.VD = window.VD || {});
  const T = (VD.Transcode = {});
  const OUT_MAX = 1920 * 1088;

  /* Kurz Platz machen für die Oberfläche. Nicht über setTimeout: Das bremst der Browser in verdeckten Fenstern auf einmal pro Sekunde. */
  const ch = new MessageChannel(), waiting = []; ch.port1.onmessage = () => { const f = waiting.shift(); if (f) f(); };
  const breathe = () => new Promise((r) => { waiting.push(r); ch.port2.postMessage(0); });
  T.breathe = breathe;
  /* Wartet, bis der Kodierer oder Dekodierer höchstens max Aufträge vor sich hat */
  T.room = async (codec, key, max) => {
    while (codec[key] > max && codec.state === 'configured') await new Promise((r) => { const t = setTimeout(r, 200); codec.addEventListener('dequeue', () => { clearTimeout(t); r(); }, { once: true }); });
  };

  /* ---------- Quellen: liefern die Bilder der Reihe nach als VideoFrame ---------- */
  const loadTheora = () => (window.OGVDecoderVideoTheoraW ? Promise.resolve() : new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'vendor/ogv/ogv-decoder-video-theora-wasm.js'; s.onload = () => res(); s.onerror = () => rej(new Error('theora')); document.head.appendChild(s);
  }));
  const isTheora = (b) => b.length > 41 && b[0] === 0x80 && String.fromCharCode(...b.subarray(1, 7)) === 'theora';
  async function theora(blob) {
    await loadTheora();
    const it = VD.Media.oggPackets(blob, isTheora), head = (await it.next()).value; if (!head || !isTheora(head)) return null;
    const u32 = (o) => ((head[o] << 24) | (head[o + 1] << 16) | (head[o + 2] << 8) | head[o + 3]) >>> 0, u24 = (o) => (head[o] << 16) | (head[o + 1] << 8) | head[o + 2];
    const fps = u32(22) / (u32(26) || 1); if (!(fps > 0.5 && fps < 200)) return null;
    const par = u24(30) && u24(33) ? u24(30) / u24(33) : 1, w = u24(14), h = u24(17);
    const dec = await window.OGVDecoderVideoTheoraW({ locateFile: (f) => 'vendor/ogv/' + f });
    await new Promise((r) => dec.init(r));
    const header = (p) => new Promise((r) => dec.processHeader(p, r)); await header(head);
    for (let i = 0; i < 2; i++) { const p = (await it.next()).value; if (!p) return null; await header(p); }
    // Erst das erste Bildpaket schließt die Kopfdaten ab; dasselbe Paket ist danach auch das erste Bild
    const p1 = (await it.next()).value; if (!p1) return null; await header(p1); if (!dec.loadedMetadata) return null;
    const rest = async function* () { yield p1; yield* it; };
    return { w, h, dw: Math.round(w * par), dh: h, fps, close() { try { dec.close(); } catch { /* ignore */ } }, async* frames() {
      let n = 0;
      for await (const p of rest()) {
        if (p.length && p[0] & 0x80) continue;                               // Kopfdaten
        const t = n++ / fps;
        if (p.length) await new Promise((r) => dec.processFrame(p, r));
        const f = dec.frameBuffer; if (!f) continue;                          // leeres Paket: voriges Bild noch einmal
        const F = f.format, sx = F.chromaWidth * 2 <= F.width + 1 ? 2 : 1, sy = F.chromaHeight * 2 <= F.height + 1 ? 2 : 1, fmt = sx === 2 && sy === 2 ? 'I420' : sx === 2 ? 'I422' : 'I444';
        // Lückenlos packen, ohne Zeilenabstand und Rand: Firefox beachtet die layout-Angabe eines VideoFrame nicht (Bild wäre zerstört)
        const x0 = F.cropLeft & ~1, y0 = F.cropTop & ~1, W = F.cropWidth, H = F.cropHeight, cw = Math.ceil(W / sx), chh = Math.ceil(H / sy), data = new Uint8Array(W * H + 2 * cw * chh); let o = 0;
        for (const [pl, x, y, w1, h1] of [[f.y, x0, y0, W, H], [f.u, x0 / sx, y0 / sy, cw, chh], [f.v, x0 / sx, y0 / sy, cw, chh]])
          for (let i = 0, q = y * pl.stride + x; i < h1; i++, q += pl.stride, o += w1) data.set(pl.bytes.subarray(q, q + w1), o);
        yield new VideoFrame(data, { format: fmt, codedWidth: W, codedHeight: H, timestamp: Math.round(t * 1e6), duration: Math.round(1e6 / fps), colorSpace: { primaries: 'smpte170m', transfer: 'smpte170m', matrix: 'smpte170m', fullRange: false } });
      }
    } };
  }

  const hex = (v) => v.toString(16).padStart(2, '0');
  async function webcodecs(blob) {
    const info = await VD.Media.demux(blob), V = info.video; if (!V || V.packed || !window.VideoDecoder) return null;
    const S = V.samples, rd = new VD.Media.Reader(blob, 4194304), type = V.type; let conf = null, dw = 0, dh = 0;
    if (info.format === 'mp4') {
      const e = VD.Media.videoEntry(V); if (!e || e.rotated) return null; dw = e.dw; dh = e.dh;
      conf = { codedWidth: e.w, codedHeight: e.h, description: e.conf }; conf.codec = VD.Media.codecString(type, e.conf);
    } else { dw = V.dw; dh = V.dh; conf = { codedWidth: V.w, codedHeight: V.h, codec: VD.Media.codecString(type, V.priv) }; if (V.priv && /^(avc|hvc|hev)/.test(type)) conf.description = V.priv; }
    if (!conf.codec) {
      if (!/^vp09/.test(type)) return null;
      const b = await rd.bytes(S.off[0], 1), prof = ((b[0] >> 5) & 1) | ((b[0] >> 3) & 2); conf.codec = 'vp09.' + hex(prof) + '.51.' + (prof > 1 ? '10' : '08');
    }
    if (!conf.description) delete conf.description;
    if (!(await VideoDecoder.isConfigSupported(conf).catch(() => ({}))).supported) return null;
    return { w: conf.codedWidth, h: conf.codedHeight, dw, dh, fps: 0, close() {}, async* frames() {
      const out = []; let bad = null, wake = null; const poke = () => { if (wake) { const f = wake; wake = null; f(); } };
      const dec = new VideoDecoder({ output: (f) => { out.push(f); poke(); }, error: (e) => { bad = e; poke(); } });
      try {
        dec.configure(conf);
        for (let i = 0; i < S.n; i++) {
          if (S.off[i] + S.size[i] > blob.size) break;
          if (!S.size[i]) continue;
          dec.decode(new EncodedVideoChunk({ type: S.key[i] ? 'key' : 'delta', timestamp: Math.round(((S.dts[i] + S.cto[i]) / V.timescale + V.shift) * 1e6), duration: Math.round((S.dur[i] / V.timescale) * 1e6), data: await rd.bytes(S.off[i], S.size[i]) }));
          while (out.length) yield out.shift();
          while (dec.decodeQueueSize > 10 && !bad && !out.length) await new Promise((r) => { const t = setTimeout(r, 200); wake = () => { clearTimeout(t); r(); }; });
          if (bad) throw bad;
        }
        const fl = dec.flush(); let end = false; fl.then(() => { end = true; poke(); }, (e) => { bad = bad || e; poke(); });
        while (!end || out.length) { if (bad) throw bad; if (out.length) yield out.shift(); else await new Promise((r) => { const t = setTimeout(r, 200); wake = () => { clearTimeout(t); r(); }; }); }
      } finally { out.forEach((f) => f.close()); try { if (dec.state !== 'closed') dec.close(); } catch { /* ignore */ } }
    } };
  }

  /* ---------- Bilder umrechnen ---------- */
  /* H.264 spielt jedes Gerät und jeder Messenger; VP9 nur, wenn der Browser nichts anderes kann */
  async function pickEncoder(W, H, fps) {
    const base = { width: W, height: H, bitrate: Math.round(Math.min(12e6, Math.max(2.5e6, W * H * Math.min(60, fps || 30) * 0.14))), framerate: Math.min(60, Math.round(fps || 30)) };
    const big = W * H > 1280 * 720, list = big ? ['avc1.640028', 'avc1.4d0028', 'avc1.640032'] : ['avc1.64001f', 'avc1.4d401f', 'avc1.42001f', 'avc1.640028'];
    for (const codec of [...list, 'vp09.00.40.08']) { const c = Object.assign({ codec }, base); try { if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } catch { /* nächster */ } }
    return null;
  }
  /* Kopfdaten (avcC) für die MP4: Firefox liefert sie mit einem doppelten Byte, strenge Player lehnen das ab. Deshalb aus dem ersten
     Schlüsselbild neu aufbauen; stehen sie dort nicht, die gelieferten nehmen und das doppelte Byte entfernen. */
  function avcConfig(desc, key) {
    const sps = [], pps = [], put = (u) => { const t = u[0] & 31; if (u.length > 3 && u[1] === u[0]) u = u.subarray(1); if (t === 7) sps.push(u); else if (t === 8) pps.push(u); };
    for (let o = 0; o + 4 < key.length;) { const n = ((key[o] << 24) | (key[o + 1] << 16) | (key[o + 2] << 8) | key[o + 3]) >>> 0; if (!n || o + 4 + n > key.length) break; put(key.subarray(o + 4, o + 4 + n)); o += 4 + n; }
    if ((!sps.length || !pps.length) && desc) {
      sps.length = pps.length = 0; let o = 5;
      for (const m of [31, 255]) for (let c = desc[o++] & m; c > 0; c--) { const n = (desc[o] << 8) | desc[o + 1]; put(desc.subarray(o + 2, o + 2 + n)); o += 2 + n; }
    }
    if (!sps.length || !pps.length) return null;
    const list = (l) => l.flatMap((u) => [u.length >> 8, u.length & 255, ...u]), a = sps[0];
    return Uint8Array.from([1, a[1], a[2], a[3], 255, 224 | sps.length, ...list(sps), pps.length, ...list(pps), ...(a[1] >= 100 ? [253, 248, 248, 0] : [])]);
  }
  /* o: { src (Blob), dur (Sekunden), onProgress(0..1) } */
  T.video = async (o) => {
    if (!window.VideoEncoder || !window.VideoFrame) return null;
    const kind = await VD.Media.kindOf(o.src), S = kind === 'ogg' ? await theora(o.src) : kind === 'mp4' || kind === 'webm' ? await webcodecs(o.src) : null;
    if (!S || !S.w || !S.h) return null;
    // Ausgabe: gleiche Größe, quadratische Bildpunkte, gerade Kanten, höchstens Full HD
    let W = S.dw || S.w, H = S.dh || S.h; const k = Math.min(1, Math.sqrt(OUT_MAX / (W * H))); W = Math.max(2, Math.round((W * k) / 2) * 2); H = Math.max(2, Math.round((H * k) / 2) * 2);
    const cfg = await pickEncoder(W, H, S.fps); if (!cfg) { S.close(); return null; }
    const track = VD.Media.track(1e6), blobs = []; let list = [], held = 0, at = 0, bad = null, desc = null, key0 = null, cv = null, g = null;
    const enc = new VideoEncoder({ error: (e) => { bad = e; }, output: (c, m) => {
      const d = m && m.decoderConfig && m.decoderConfig.description; if (d && !desc) desc = d instanceof ArrayBuffer ? new Uint8Array(d.slice(0)) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice();
      const u = new Uint8Array(c.byteLength); c.copyTo(u); if (!key0) key0 = u.slice(); track.samples.add(at, u.length, c.timestamp, 0, 0, c.type === 'key'); at += u.length;
      list.push(u); held += u.length; if (held > 4194304) { blobs.push(new Blob(list)); list = []; held = 0; }
    } });
    try {
      enc.configure(cfg);
      let first = true, key = 0, last = -1, seen = performance.now();
      for await (let f of S.frames()) {
        if (bad) { f.close(); throw bad; }
        const ts = first ? 0 : Math.max(0, f.timestamp);
        if (ts / 1e6 >= o.dur) { f.close(); if (ts / 1e6 > o.dur + 1) break; continue; }
        if (ts <= last) { f.close(); continue; }
        last = ts;
        if (f.displayWidth !== W || f.displayHeight !== H || f.visibleRect.width !== W || f.visibleRect.height !== H || (f.format && !/^(I420|NV12)$/.test(f.format)) || (first && f.timestamp)) {
          if (!cv) { cv = new OffscreenCanvas(W, H); g = cv.getContext('2d', { alpha: false }); }
          g.drawImage(f, 0, 0, W, H); const x = new VideoFrame(cv, { timestamp: ts, duration: f.duration || 33333 }); f.close(); f = x;
        }
        const kf = first || ts - key >= 2e6; if (kf) key = ts; first = false;
        enc.encode(f, { keyFrame: kf }); f.close();
        await T.room(enc, 'encodeQueueSize', 12);
        const now = performance.now(); if (now - seen > 30) { if (o.onProgress) o.onProgress(Math.min(1, ts / 1e6 / o.dur)); await breathe(); seen = performance.now(); }
      }
      await enc.flush(); if (bad) throw bad;
    } finally { S.close(); try { if (enc.state !== 'closed') enc.close(); } catch { /* ignore */ } }
    if (!track.samples.n) return null;
    const avc = cfg.codec.startsWith('avc'); if (avc && !(desc = avcConfig(desc, key0))) return null;
    blobs.push(new Blob(list)); VD.Media.order(track);
    Object.assign(track, { type: avc ? 'avc1' : 'vp09', priv: desc, w: W, h: H });
    if (o.onProgress) o.onProgress(1);
    return { src: new Blob(blobs), info: { format: 'webm', timescale: 1000, video: track, audio: null } };
  };

  /* ---------- Ton nach AAC ---------- */
  /* o: { mix (read/length/sr), rate, bitrate, onProgress(0..1) }. Abschnitte überlappen sich um PRE Pakete, damit die Übergänge nahtlos sind. */
  const N = 1024, SEG = 2800, PRE = 16, POST = 3;
  T.aac = async (o) => {
    const { mix, rate } = o, rs = new VD.Media.Resampler(mix.sr, rate), total = Math.ceil((mix.length * rate) / mix.sr), packets = Math.ceil(total / N) + 1;
    const segs = Math.ceil(packets / SEG), nW = Math.max(1, Math.min(segs, 6, (navigator.hardwareConcurrency || 2) - 1)), pool = [], res = new Array(segs); let bad = null, done = 0, wake = null;
    const poke = () => { if (wake) { const f = wake; wake = null; f(); } };
    try {
      for (let i = 0; i < nW; i++) {
        const w = new Worker('vendor/aac/aac-worker.js', { type: 'module' }); w.n = 0;
        w.onerror = (e) => { bad = new Error('aac worker ' + ((e && e.message) || '')); poke(); };
        w.onmessage = ({ data: d }) => { w.n--; if (d.error) bad = new Error(d.error); else { res[d.id] = { data: new Blob([d.data]), sizes: d.sizes, desc: d.desc }; done++; if (o.onProgress) o.onProgress(done / segs); } poke(); };
        pool.push(w);
      }
      let buf = new Float32Array(0), base = 0, pos = 0, ended = false; const step = mix.sr * 10;                              // buf beginnt bei Tonwert base
      const fill = async (end) => {
        const parts = [buf]; let have = base + buf.length;
        while (have < end && !ended) { let x; if (pos < mix.length) { x = rs.push(await mix.read(pos, Math.min(step, mix.length - pos))); pos += step; } else { x = rs.flush(); ended = true; } parts.push(x.slice ? x.slice() : x); have += x.length; }
        if (parts.length > 1) { const b = new Float32Array(parts.reduce((s, x) => s + x.length, 0)); let q = 0; for (const x of parts) { b.set(x, q); q += x.length; } buf = b; }
      };
      for (let s = 0; s < segs; s++) {
        const first = s * SEG, count = Math.min(SEG, packets - first), a = Math.max(0, first - PRE), z = first + count + POST;
        await fill(z * N); if (a * N > base) { buf = buf.slice(a * N - base); base = a * N; }
        const pcm = new Float32Array((z - a) * N); pcm.set(buf.subarray(0, Math.min(pcm.length, buf.length)));
        while (!bad && pool.every((w) => w.n >= 2)) await new Promise((r) => { wake = r; }); if (bad) throw bad;
        const w = pool.reduce((m, x) => (x.n < m.n ? x : m)); w.n++;
        w.postMessage({ id: s, pcm, sr: rate, bitrate: o.bitrate, from: first - a, count }, [pcm.buffer]);
      }
      while (done < segs && !bad) await new Promise((r) => { wake = r; }); if (bad) throw bad;
    } finally { pool.forEach((w) => w.terminate()); }
    const size = new Uint32Array(res.reduce((n, r) => n + r.sizes.length, 0)); let q = 0; for (const r of res) { size.set(r.sizes, q); q += r.sizes.length; }
    if (size.length !== packets) throw new Error('aac count ' + size.length + '/' + packets);
    return { codec: 'aac', sampleRate: rate, bitrate: o.bitrate, description: res[0].desc, n: size.length, size, dur: new Uint32Array(size.length).fill(N), skip: N, data: new Blob(res.map((r) => r.data)) };
  };
})();
