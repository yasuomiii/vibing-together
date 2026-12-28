/* Fertige Szene speichern: Video oder nur Ton (WAV). Läuft auf Host und Handys. Drei Wege, der erste passende gewinnt:
   1. MP4/MKV mit H.264 (und jeder Film, dessen Bilder in eine MP4 passen): Bilder unverändert übernehmen, nur die Tonspur ersetzen
      (js/media.js). 2. Alles andere (Ogg der Dub-Packs, WebM …): so schnell umrechnen, wie der Computer kann (js/transcode.js).
   3. In Echtzeit neu kodieren (WebCodecs) oder aufzeichnen (MediaRecorder), nur wenn der Browser für 1 und 2 zu alt ist. */
(function () {
  const VD = (window.VD = window.VD || {});
  const X = (VD.Export = {});

  X.active = 0;   // laufende Speichervorgänge (Hinweis beim Schließen der Seite)
  X.save = (blob, name) => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20 * 60000);   // große Dateien schreibt der Browser minutenlang: Adresse nicht zu früh freigeben
  };
  // Dateiname aus dem Szenentitel; Buchstaben aller Sprachen bleiben erhalten (auch Kyrillisch, Devanagari …)
  const clean = (s) => String(s || '').replace(/[^\p{L}\p{M}\p{N}\- ]+/gu, '').trim().replace(/\s+/g, '_');
  X.name = (title) => (clean(title) || 'Szene') + '_' + (clean(window.VD_CONFIG.appName).replace(/_/g, '') || 'Export');

  /* Quelle für den Ton: lange Szene stückweise (mix), sonst das fertige Array */
  const mixOf = (o) => o.mix || VD.MixSource.of(o.f32, o.sr);
  X.wav = async (mix, name, onProgress) => {
    const sink = new VD.Media.WavSink(mix.sr), step = mix.sr * 10;
    for (let p = 0; p < mix.length; p += step) { sink.push(await mix.read(p, Math.min(step, mix.length - p))); if (onProgress) onProgress(Math.min(99, Math.round((p / mix.length) * 100))); }
    X.save(sink.finish(), name + '.wav');
  };

  /* ---------- Weg 1: Bilder übernehmen, Ton ersetzen ---------- */
  /* Ton komprimieren (AAC, sonst Opus; kann der Browser beides nicht, bleibt er unkomprimiert) */
  /* AAC spielt jedes Gerät und Programm. Kann der Browser es nicht selbst (Firefox, Zen), rechnet js/transcode.js es aus. */
  async function encodeAudio(mix, onProgress) {
    for (const how of ['aac', 'wasm', 'opus', 'raw']) {
      try { const a = how === 'wasm' ? await VD.Transcode.aac({ mix, rate: 48000, bitrate: 128000, onProgress }) : await encodeWith(how, mix, onProgress); if (a) return a; }
      catch (e) { if (how === 'raw') throw e; console.warn('Ton-Kodierer ' + how, e); }
    }
  }
  async function encodeWith(how, mix, onProgress) {
    const rate = 48000, step = mix.sr * 2; let cfg = null;
    if (how !== 'raw' && !(window.AudioEncoder && window.AudioData)) return null;
    if (how !== 'raw') for (const [name, codec] of [['aac', 'mp4a.40.2'], ['opus', 'opus']]) {
      if (name !== how) continue;
      const c = { codec, sampleRate: rate, numberOfChannels: 1, bitrate: 128000 };
      try { if ((await AudioEncoder.isConfigSupported(c)).supported) { cfg = { name, c }; break; } } catch { /* nächster */ }
    }
    const blobs = []; let list = [], held = 0; const sizes = [], durs = [];
    const cut = () => { if (held) blobs.push(new Blob(list)); list = []; held = 0; };
    const put = (u8, dur) => { list.push(u8); held += u8.length; sizes.push(u8.length); durs.push(dur); if (held > 4194304) cut(); };
    const out = (codec, sampleRate, description) => { cut(); return { codec, sampleRate, bitrate: 128000, description, size: Uint32Array.from(sizes), dur: Uint32Array.from(durs), n: sizes.length, data: new Blob(blobs) }; };
    if (!cfg) {
      if (how !== 'raw') return null;
      for (let p = 0; p < mix.length; p += step) { const x = VD.f32ToI16(await mix.read(p, Math.min(step, mix.length - p))); blobs.push(new Blob([x])); onProgress(p / mix.length); }
      return { codec: 'sowt', sampleRate: mix.sr, fixed: 2, n: mix.length, data: new Blob(blobs) };   // jeder Tonwert ist ein eigenes Stück gleicher Größe
    }
    let err = null, desc = null, n = 0;
    const enc = new AudioEncoder({ error: (e) => { err = e; }, output: (c, m) => {
      if (m && m.decoderConfig && m.decoderConfig.description && !desc) { const d = m.decoderConfig.description; desc = d instanceof ArrayBuffer ? new Uint8Array(d.slice(0)) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice(); }
      const u = new Uint8Array(c.byteLength); c.copyTo(u); put(u, c.duration ? Math.round((c.duration * rate) / 1e6) : cfg.name === 'aac' ? 1024 : 960);
    } });
    try {
      enc.configure(cfg.c);
      const rs = new VD.Media.Resampler(mix.sr, rate);
      const feed = async (x) => { for (let i = 0; i < x.length; i += 4800) { const part = x.slice(i, i + 4800), d = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: part.length, numberOfChannels: 1, timestamp: Math.round((n / rate) * 1e6), data: part }); enc.encode(d); d.close(); n += part.length; } await VD.Transcode.room(enc, 'encodeQueueSize', 100); if (err) throw err; };
      for (let p = 0; p < mix.length; p += step) { await feed(rs.push(await mix.read(p, Math.min(step, mix.length - p)))); onProgress(p / mix.length); }
      await feed(rs.flush()); await enc.flush(); if (err) throw err;
    } finally { try { if (enc.state !== 'closed') enc.close(); } catch { /* ignore */ } }
    if (cfg.name === 'aac' && !desc) desc = Uint8Array.from([0x11, 0x88]);   // AAC-LC, 48 kHz, mono
    return out(cfg.name, rate, desc);
  }
  /* Fertige Datei prüfen, bevor sie gespeichert wird: Lässt sie sich öffnen und bis fast ans Ende springen? */
  const check = (blob, dur) => new Promise((res, rej) => {
    const v = document.createElement('video'), u = URL.createObjectURL(blob); let step = 0;
    const end = (e) => { clearTimeout(t); v.onerror = v.onloadedmetadata = v.onseeked = null; v.removeAttribute('src'); v.load(); URL.revokeObjectURL(u); if (e) rej(e); else res(); };
    const t = setTimeout(() => end(null), 45000);           // sehr langsame Festplatte ist kein Fehler
    v.muted = true; v.preload = 'metadata'; v.onerror = () => end(new Error((v.error && v.error.message) || 'video'));
    v.onloadedmetadata = () => { if (!(v.duration > dur * 0.9 - 2)) { end(new Error('duration ' + v.duration)); return; } step = 1; v.currentTime = Math.max(0, dur * 0.9 - 1); };
    v.onseeked = () => end(null); v.src = u;
  });
  /* Wohin mit der fertigen Datei, bevor der Browser sie herunterlädt? Am besten in den privaten Dateibereich der Seite (liegt auf der
     Platte, kein Arbeitsspeicher), sonst in Blobs. Alte Zwischendateien werden aufgeräumt. */
  const TMP = 'export-';
  const sweep = async (dir, age) => { try { for await (const [n, h] of dir.entries()) if (n.startsWith(TMP) && h.kind === 'file' && Date.now() - (await h.getFile()).lastModified > age) await dir.removeEntry(n).catch(() => {}); } catch { /* ignore */ } };
  X.sweep = async (age) => { try { if (navigator.storage && navigator.storage.getDirectory) await sweep(await navigator.storage.getDirectory(), age); } catch { /* ignore */ } };
  async function fileSink() {
    if (!navigator.storage || !navigator.storage.getDirectory || !window.FileSystemFileHandle || !FileSystemFileHandle.prototype.createWritable) return null;
    const dir = await navigator.storage.getDirectory(); await sweep(dir, 30 * 60000);
    const name = TMP + VD.uid() + '.mp4', h = await dir.getFileHandle(name, { create: true }), w = await h.createWritable();
    return { write: (b) => w.write(b), async finish() { await w.close(); setTimeout(() => X.sweep(30 * 60000), 40 * 60000); const f = await h.getFile(); return f.slice(0, f.size, 'video/mp4'); }, async drop() { try { await w.abort(); } catch { /* ignore */ } try { await dir.removeEntry(name); } catch { /* ignore */ } } };
  }
  async function blobSink() { const parts = []; return { write: async (b) => { parts.push(new Blob([b])); }, finish: async () => new Blob(parts, { type: 'video/mp4' }) }; }
  /* Liefert true, wenn die Datei gespeichert ist, false, wenn dieser Weg hier nicht geht. */
  X.videoFast = async (o) => {
    if (!o.src || !VD.Media || !VD.Transcode) return false;
    const long = o.dur > (window.VD_CONFIG.game.longSec || 900), prog = [0, 0], M = VD.Media;
    let info = null; try { info = await M.demux(o.src); } catch { /* Ogg und Unbekanntes: Weg 2 */ }
    // Kurze Szenen: nur H.264 direkt übernehmen, das spielt jedes Gerät und jeder Messenger. Lange: alles, was sich übernehmen lässt.
    const copy = !!info && M.canRemux(info) && (long || /^avc/.test(info.video.type));
    const show = () => o.onProgress && o.onProgress(Math.min(90, Math.floor(copy ? prog[1] * 80 : prog[0] * 72 + prog[1] * 18)));
    let pic = copy ? { src: o.src, info } : null, audio = null;
    if (!pic) {
      // Bild zuerst anstoßen: Geht es hier nicht, war der Ton nicht umsonst (Weg 3 braucht seinen eigenen)
      const v = VD.Transcode.video({ src: o.src, dur: o.dur, onProgress: (f) => { prog[0] = f; show(); } }), a = encodeAudio(mixOf(o), (f) => { prog[1] = f; show(); }); a.catch(() => {});
      pic = await v;
      if (!pic) { if (!info || !M.canRemux(info)) return false; pic = { src: o.src, info }; }                              // z. B. HEVC: lieber unverändert als in Echtzeit
      audio = await a;
    } else audio = await encodeAudio(mixOf(o), (f) => { prog[1] = f; show(); });
    if (audio.codec === 'sowt' && !long) return false;
    let blob = null, full = false;
    for (const open of [fileSink, blobSink]) {
      let sink = null;
      try {
        sink = await open(); if (!sink) continue;
        const size = await M.remux({ src: pic.src, info: pic.info, audio, sink, onProgress: (f) => o.onProgress && o.onProgress(Math.min(99, (copy ? 80 : 90) + Math.round(f * (copy ? 19 : 9)))) });
        blob = await sink.finish(); if (blob.size !== size) throw new Error('size');
        if (audio.codec !== 'sowt') await check(blob, o.dur);
        break;
      } catch (e) {
        if (sink && sink.drop) await sink.drop(); blob = null; full = full || (e && e.name === 'QuotaExceededError');
        if (open !== blobSink) { console.warn('Zwischendatei geht nicht, nehme den Speicher', e); continue; }
        // Platte voll: Der langsame Weg würde Stunden dauern und am Ende genauso scheitern
        if (full) throw Object.assign(new Error(VD.t('Zu wenig freier Speicherplatz auf diesem Gerät. Mach etwas Platz und versuche es noch einmal.')), { final: true });
        throw e;
      }
    }
    X.save(blob, o.name + '.mp4');
    return true;
  };

  // Unsichtbar für Menschen, aber nicht ganz durchsichtig: Bei opacity 0 zeichnen manche Browser (z. B. Safari) keine Bilder -> schwarzes Video
  const HIDDEN = 'position:fixed;left:0;top:0;width:640px;height:480px;opacity:.01;pointer-events:none;z-index:-1';

  /* Verdecktes Videoelement für den Export; Höhe 480, Breite nach dem echten Seitenverhältnis (4:3 -> 640, 16:9 -> 854) */
  const openVideo = async (o) => {
    let v = null, W = 640, H = 480;
    if (o.videoUrl && (await VD.Video.ready(o.mime))) {
      v = VD.Video.create(o.videoUrl, o.mime, '');
      v.style.cssText = HIDDEN;
      document.body.appendChild(v);
      await VD.Video.seek(v, 0);
      const src = v.isOgv ? v.querySelector('canvas') : v;
      const sw = v.isOgv ? (src && src.width) : v.videoWidth, sh = v.isOgv ? (src && src.height) : v.videoHeight;
      if (sw && sh) { const ar = Math.min(2.4, Math.max(0.6, sw / sh)); W = Math.round((H * ar) / 2) * 2; }
    }
    return { v, W, H };
  };

  /* o: { videoUrl, mime, f32, sr, name, onProgress(%) } – ohne videoUrl wird nur ein schwarzes Bild aufgezeichnet */
  X.videoRec = async (o) => {
    if (!window.MediaRecorder) throw new Error(VD.t('Dieser Browser kann keine Videos aufzeichnen. Nutze „Nur Ton“.'));
    let v = null, ac = null, raf = 0, cv = null;
    try {
      const ov = await openVideo(o); v = ov.v;
      const W = ov.W, H = ov.H; cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      cv.style.cssText = HIDDEN.replace('640px', W + 'px');   // Safari nimmt nur Leinwände im Dokument richtig auf
      document.body.appendChild(cv);
      const g = cv.getContext('2d');
      const draw = () => {
        g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
        if (v) {
          const src = v.isOgv ? v.querySelector('canvas') : v;
          const sw = v.isOgv ? (src && src.width) : v.videoWidth, sh = v.isOgv ? (src && src.height) : v.videoHeight;
          if (src && sw && sh) { const k = Math.min(W / sw, H / sh); g.drawImage(src, (W - sw * k) / 2, (H - sh * k) / 2, sw * k, sh * k); }
        }
        raf = requestAnimationFrame(draw);
      };
      ac = new (window.AudioContext || window.webkitAudioContext)();
      const dest = ac.createMediaStreamDestination();
      const ab = ac.createBuffer(1, o.f32.length, o.sr); ab.copyToChannel(o.f32, 0);
      const src = ac.createBufferSource(); src.buffer = ab; src.connect(dest);
      const stream = cv.captureStream(30); dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      const mime = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 2500000 } : undefined);
      const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const stopped = new Promise((res) => (rec.onstop = res));
      await ac.resume(); if (v) await VD.Video.seek(v, 0);
      draw(); rec.start(500);
      if (v) await v.play();
      src.start();
      const t0 = performance.now(), total = o.f32.length / o.sr;
      await new Promise((res) => { const iv = setInterval(() => { const s = (performance.now() - t0) / 1000; o.onProgress && o.onProgress(Math.min(99, Math.round((s / total) * 100))); if (s >= total + 0.3) { clearInterval(iv); res(); } }, 250); });
      rec.stop(); await stopped;
      const type = rec.mimeType || mime || 'video/webm';
      X.save(new Blob(chunks, { type }), o.name + (type.includes('mp4') ? '.mp4' : '.webm'));
    } finally {
      cancelAnimationFrame(raf);
      VD.Video.dispose(v);
      if (ac) { try { ac.close(); } catch { /* ignore */ } }
      if (cv) cv.remove();
    }
  };


  /* Sammelt die Datei blockweise als Blobs; spätere Korrekturen an schon Geschriebenem (Längenfeld) werden eingesetzt */
  class BlobSink {
    constructor() { this.parts = []; this.size = 0; }
    write(d, pos) {
      const b = new Blob([d.slice()]);
      if (pos === this.size) { this.parts.push({ at: pos, b }); this.size += b.size; return; }
      const end = pos + b.size, next = [];
      for (const p of this.parts) {
        const a = p.at, z = p.at + p.b.size;
        if (z <= pos || a >= end) { next.push(p); continue; }
        if (a < pos) next.push({ at: a, b: p.b.slice(0, pos - a) });
        if (z > end) next.push({ at: end, b: p.b.slice(end - a) });
      }
      if (pos > this.size) next.push({ at: this.size, b: new Blob([new Uint8Array(pos - this.size)]) });
      next.push({ at: pos, b }); next.sort((x, y) => x.at - y.at); this.parts = next; this.size = Math.max(this.size, end);
    }
    blob(type) { return new Blob(this.parts.map((p) => p.b), { type }); }
  }
  const loadMuxer = () => window.Mp4Muxer ? Promise.resolve(true) : new Promise((res) => {
    const s = document.createElement('script'); s.src = 'vendor/mp4-muxer.js'; s.onload = () => res(!!window.Mp4Muxer); s.onerror = () => res(false); document.head.appendChild(s);
  });
  /* Bevorzugt: echte MP4-Datei (WebCodecs + mp4-muxer). Spulen, Länge und Vorschau funktionieren überall. */
  X.videoMp4 = async (o) => {
    if (!window.VideoEncoder || !window.AudioEncoder || !window.VideoFrame || !window.AudioData) return false;
    if (!(await loadMuxer())) return false;
    const aSr = 48000, mix = mixOf(o);
    const ov = await openVideo(o), v = ov.v, W = ov.W, H = ov.H;
    // H.264 + AAC zuerst: Diese Kombination spielen alle Player (Windows, Handy, WhatsApp). VP9/Opus nur als Ersatz.
    // Firefox meldet H.264-Unterstützung, erzeugt aber teils fehlerhafte Videos (bekannter Fehler in dessen WebCodecs); dort gleich VP9 nehmen.
    const isFirefox = /firefox/i.test(navigator.userAgent) && !/seamonkey/i.test(navigator.userAgent);
    const vCfgs = isFirefox
      ? [['vp9', 'vp09.00.31.08'], ['vp9', 'vp09.00.10.08']]
      : [['avc', 'avc1.42001f'], ['avc', 'avc1.4d401f'], ['avc', 'avc1.640028'], ['vp9', 'vp09.00.31.08']];
    const aCfgs = [['aac', 'mp4a.40.2'], ['opus', 'opus']];
    let vc = null, ac = null;
    for (const [n, c] of vCfgs) { try { if ((await VideoEncoder.isConfigSupported({ codec: c, width: W, height: H, bitrate: 2500000, framerate: 30 })).supported) { vc = [n, c]; break; } } catch { /* nächster */ } }
    for (const [n, c] of aCfgs) { try { if ((await AudioEncoder.isConfigSupported({ codec: c, sampleRate: aSr, numberOfChannels: 1, bitrate: 128000 })).supported) { ac = [n, c]; break; } } catch { /* nächster */ } }
    if (!vc || !ac) { VD.Video.dispose(v); return false; }
    let raf = 0, ve = null, ae = null, offVis = null;
    const sink = new BlobSink(), long = o.dur > 1200;       // lange Videos passen nicht in einen Puffer im Speicher
    try {
      const muxer = new Mp4Muxer.Muxer({ target: long ? new Mp4Muxer.StreamTarget({ chunked: true, chunkSize: 8388608, onData: (d, pos) => sink.write(d, pos) }) : new Mp4Muxer.ArrayBufferTarget(), video: { codec: vc[0], width: W, height: H }, audio: { codec: ac[0], numberOfChannels: 1, sampleRate: aSr }, fastStart: long ? false : 'in-memory', firstTimestampBehavior: 'offset' });
      let err = null;
      ve = new VideoEncoder({ output: (c, m) => { try { muxer.addVideoChunk(c, m); } catch (e) { err = err || e; } }, error: (e) => (err = e) });
      ve.configure({ codec: vc[1], width: W, height: H, bitrate: 2500000, framerate: 30 });
      ae = new AudioEncoder({ output: (c, m) => { try { muxer.addAudioChunk(c, m); } catch (e) { err = err || e; } }, error: (e) => (err = e) });
      ae.configure({ codec: ac[1], sampleRate: aSr, numberOfChannels: 1, bitrate: 128000 });
      // Ton zuerst, Stück für Stück (AAC braucht 48 kHz)
      const rs = new VD.Media.Resampler(mix.sr, aSr); let an = 0;
      const feed = async (x) => { for (let i = 0; i < x.length; i += 4800) { const part = x.slice(i, i + 4800), ad = new AudioData({ format: 'f32-planar', sampleRate: aSr, numberOfFrames: part.length, numberOfChannels: 1, timestamp: Math.round((an / aSr) * 1e6), data: part }); ae.encode(ad); ad.close(); an += part.length; } while (ae.encodeQueueSize > 100 && !err) await VD.sleep(4); if (err) throw err; };
      for (let p = 0; p < mix.length; p += mix.sr * 2) await feed(rs.push(await mix.read(p, Math.min(mix.sr * 2, mix.length - p))));
      await feed(rs.flush());
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const g = cv.getContext('2d');
      const drawFrame = () => {
        g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
        if (!v) return;
        const src = v.isOgv ? v.querySelector('canvas') : v;
        const sw = v.isOgv ? (src && src.width) : v.videoWidth, sh = v.isOgv ? (src && src.height) : v.videoHeight;
        if (src && sw && sh) { const k = Math.min(W / sw, H / sh); g.drawImage(src, (W - sw * k) / 2, (H - sh * k) / 2, sw * k, sh * k); }
      };
      if (v) { await v.play(); const w0 = performance.now(); while (performance.now() - w0 < 900 && v.currentTime < 0.03) await new Promise((r) => setTimeout(r, 8)); }
      const total = mix.duration, t0 = performance.now() - (v ? v.currentTime * 1000 : 0);
      let n = 0, last = -1, seen = -1, seenAt = performance.now();
      if (v) {   // Seite im Hintergrund: Der Browser zeichnet dann keine Bilder. Anhalten und später weitermachen statt Bilder zu verlieren.
        const vis = () => { seenAt = performance.now(); if (document.hidden) v.pause(); else { const q = v.play(); if (q && q.catch) q.catch(() => {}); } };
        document.addEventListener('visibilitychange', vis); offVis = () => document.removeEventListener('visibilitychange', vis); if (document.hidden) v.pause();
      }
      await new Promise((res, rej) => {
        const tick = () => {
          if (err) return rej(err);
          // Bildzeit kommt vom Video selbst, damit Bild und Ton exakt zusammenpassen
          const now = performance.now(), t = v ? v.currentTime : (now - t0) / 1000;
          if (t >= total || (v && v.ended)) return res();
          if (t !== seen || document.hidden) { seen = t; seenAt = now; } else if (now - seenAt > 20000) { if (n && v && v.duration > 0 && t > v.duration - 1) return res(); return rej(new Error(VD.t('Das Video ist stehen geblieben.'))); }
          if (t - last >= 1 / 30 - 0.004 && t >= 0 && ve.encodeQueueSize < 8) {
            last = t; drawFrame();
            const f = new VideoFrame(cv, { timestamp: n === 0 ? 0 : Math.round(t * 1e6), duration: 33333 });   // ohne Dauer lehnt der MP4-Schreiber das Bild ab
            ve.encode(f, { keyFrame: n++ % 60 === 0 }); f.close();
            o.onProgress && o.onProgress(Math.min(99, Math.round((t / total) * 100)));
          }
          raf = requestAnimationFrame(tick);
        };
        tick();
      });
      await ve.flush(); await ae.flush(); if (err) throw err; muxer.finalize();
      X.save(long ? sink.blob('video/mp4') : new Blob([muxer.target.buffer], { type: 'video/mp4' }), o.name + '.mp4');
      return true;
    } finally {
      cancelAnimationFrame(raf); if (offVis) offVis();
      VD.Video.dispose(v);
      try { ve && ve.state !== 'closed' && ve.close(); ae && ae.state !== 'closed' && ae.close(); } catch { /* ignore */ }
    }
  };

  X.video = async (o) => {
    let why = ''; try { if (await X.videoFast(o)) return; } catch (e) { if (e && e.final) throw e; why = String((e && (e.message || e.name)) || e).slice(0, 80); console.warn('Schnelles Speichern fehlgeschlagen, kodiere in Echtzeit', e); }
    const long = o.dur > (window.VD_CONFIG.game.longSec || 900);
    if (long) VD.toast(VD.t('Dieses Videoformat lässt sich nur in Echtzeit speichern. Lass die Seite so lange offen und sichtbar.') + (why ? ' (' + why + ')' : ''), 'warn');
    // Eigene Adresse für das Video: Die der Ansicht verschwindet, wenn der Host inzwischen in die Lobby zurückgeht
    const own = o.src ? URL.createObjectURL(o.src) : ''; if (own) o = Object.assign({}, o, { videoUrl: own });
    try { return await reencode(o, long); } finally { if (own) URL.revokeObjectURL(own); }
  };
  const reencode = async (o, long) => {
    try { if (await X.videoMp4(o)) return; if (long) throw new Error(VD.t('Dieser Browser kann so lange Videos nicht speichern. Nimm Chrome oder Edge am Computer.')); }
    catch (e) { if (long) throw e; console.warn('MP4-Export fehlgeschlagen, nutze Aufzeichnung', e); }
    return X.videoRec(o);
  };

  /* Knopfzeile mit beiden Download-Knöpfen, mit menu nur ein Knopf „Speichern“ mit Auswahl. get() liefert { videoUrl, src, dur, mime, f32 | mix, sr, title } */
  X.buttons = (get, menu) => {
    const h = VD.h;
    let busy = false;
    const vb = h('button', { class: 'btn' }, VD.t('Als Video speichern'));
    const wb = h('button', { class: 'btn link' }, VD.t('Nur Ton'));
    const mbIn = () => [VD.t('Speichern'), h('i', { class: 'caret', 'aria-hidden': 'true', text: '▾' })];
    const mb = h('button', { class: 'btn save-btn', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => VD.ui.menu(mb, [vb, wb].map((b) => ({ text: b.textContent, run: () => b.click() }))) }, ...mbIn());
    const job = (b, label, okText, fn) => async () => {
      if (busy) return; const d = get(); if (!d) return;
      busy = true; vb.disabled = wb.disabled = mb.disabled = true; X.active++;
      const prog = (p) => { (menu ? mb : b).textContent = VD.t('Speichere … {p} %', { p }); }; prog(0);
      try { await fn(d, prog); VD.toast(VD.t(okText), 'ok'); }
      catch (e) { console.warn('Export', e); VD.toast(VD.t('Speichern hat nicht geklappt: {e}', { e: (e && e.message) || e }), 'warn'); }
      X.active--; busy = false; vb.disabled = wb.disabled = mb.disabled = false; b.textContent = VD.t(label); mb.replaceChildren(...mbIn());
    };
    vb.onclick = job(vb, 'Als Video speichern', 'Video gespeichert.', (d, onProgress) => X.video({ videoUrl: d.videoUrl, src: d.src || null, dur: d.dur || (d.mix ? d.mix.duration : d.f32.length / d.sr), mime: d.mime, f32: d.f32, mix: d.mix, sr: d.sr, name: X.name(d.title), onProgress }));
    wb.onclick = job(wb, 'Nur Ton', 'Ton gespeichert.', (d, onProgress) => X.wav(mixOf(d), X.name(d.title), onProgress));
    if (menu) return mb;
    return h('div', { class: 'row center dl-row' }, h('span', { class: 'dl-pair' }, vb, wb));
  };
})();
