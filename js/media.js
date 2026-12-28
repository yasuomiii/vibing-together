/* Große Medien stückweise verarbeiten (ganzer Film: 2 Stunden, über 1 GB), ohne sie je komplett in den Arbeitsspeicher zu laden.
   - VD.Media.demux(blob)            MP4 (auch fragmentiert) und WebM: Lage und Zeit jedes Bildes und Tonstücks in der Datei
   - VD.Media.toWav(blob, o)         Tonspur einer Video- oder Audiodatei als kleine WAV-Datei (Mono, 16 Bit), Stück für Stück
   - VD.Media.toFloat(blob, sr, …)   Tonspur als Float32Array (für die Spracherkennung)
   - VD.Media.openWav(blob)          WAV-Datei mit wahlfreiem Zugriff: read(von, anzahl)
   - VD.Media.remux(o)               fertige MP4: Bilder unverändert aus der Quelle (kein Neukodieren), dazu eine neue Tonspur
   Ein Blob, der aus Teilen anderer Dateien besteht, kopiert nichts: Der Browser liest erst beim Speichern von der Platte. */
(function () {
  const VD = (window.VD = window.VD || {});
  const M = (VD.Media = {});
  const err = (code) => Object.assign(new Error(code), { code });

  /* ------------------------------------------------------------------ Lesen */
  class Reader {
    constructor(blob, block) { this.blob = blob; this.size = blob.size; this.block = block || 2097152; this.at = 0; this.buf = new Uint8Array(0); }
    async bytes(off, len) {
      if (off < 0 || off + len > this.size) throw err('eof');
      if (off < this.at || off + len > this.at + this.buf.length) {
        const end = Math.min(this.size, off + Math.max(len, this.block));
        this.buf = new Uint8Array(await this.blob.slice(off, end).arrayBuffer()); this.at = off;
        if (this.buf.length < len) throw err('eof');
      }
      return this.buf.subarray(off - this.at, off - this.at + len);
    }
  }
  M.Reader = Reader;
  const u16 = (b, o) => (b[o] << 8) | b[o + 1];
  const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const i32 = (b, o) => (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
  const u64 = (b, o) => u32(b, o) * 4294967296 + u32(b, o + 4);
  const tag = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

  /* ------------------------------------------------------------------ MP4 lesen */
  function* boxes(b, from, to) {
    let p = from;
    while (p + 8 <= to) {
      let size = u32(b, p), head = 8;
      if (size === 1) { if (p + 16 > to) return; size = u64(b, p + 8); head = 16; } else if (size === 0) size = to - p;
      if (size < head || p + size > to) return;
      yield { type: tag(b, p + 4), s: p, b: p + head, e: p + size };
      p += size;
    }
  }
  const child = (b, box, type) => { for (const x of boxes(b, box.b, box.e)) if (x.type === type) return x; return null; };

  /* Wachsende Liste der Stücke (Samples) einer Spur */
  class Samples {
    constructor(n) { this.n = 0; this._alloc(Math.max(16, n || 0)); }
    _alloc(c) {
      const g = (T, old) => { const a = new T(c); if (old) a.set(old.subarray(0, this.n)); return a; };
      this.off = g(Float64Array, this.off); this.size = g(Uint32Array, this.size); this.dts = g(Float64Array, this.dts);
      this.dur = g(Uint32Array, this.dur); this.cto = g(Int32Array, this.cto); this.key = g(Uint8Array, this.key);
    }
    add(off, size, dts, dur, cto, key) {
      if (this.n === this.off.length) this._alloc(this.n * 2);
      const i = this.n++; this.off[i] = off; this.size[i] = size; this.dts[i] = dts; this.dur[i] = dur; this.cto[i] = cto; this.key[i] = key ? 1 : 0;
    }
  }

  function readDescr(b, p) {   // MPEG-4-Deskriptor: Kennung, Länge (1 bis 4 Byte), Inhalt
    const id = b[p++]; let len = 0;
    for (let i = 0; i < 4; i++) { const c = b[p++]; len = (len << 7) | (c & 127); if (!(c & 128)) break; }
    return { id, b: p, e: p + len };
  }
  function audioConfig(b, stsd) {
    const e0 = stsd.b + 8;                                 // erster Eintrag
    if (e0 + 36 > stsd.e) return null;
    const type = tag(b, e0 + 4), ver = u16(b, e0 + 16), end = Math.min(stsd.e, e0 + u32(b, e0));
    const cfg = { sampleRate: u16(b, e0 + 32) || 48000, numberOfChannels: Math.max(1, u16(b, e0 + 24)) };
    let find = null;
    const from = e0 + 36 + (ver === 1 ? 16 : ver === 2 ? 36 : 0);
    const look = (a, z) => { for (const x of boxes(b, a, z)) { if (x.type === 'esds' || x.type === 'dOps') find = x; else if (x.type === 'wave') look(x.b, x.e); } };
    look(from, end);
    if (type === 'mp4a' && find && find.type === 'esds') {
      let d = readDescr(b, find.b + 4), p = d.b;
      if (d.id !== 3) return null;
      const fl = b[p + 2]; p += 3; if (fl & 128) p += 2; if (fl & 64) p += 1 + b[p]; if (fl & 32) p += 2;
      d = readDescr(b, p); if (d.id !== 4) return null;
      const oti = b[d.b];
      if (oti === 0x69 || oti === 0x6b) return Object.assign(cfg, { codec: 'mp3' });
      const s = readDescr(b, d.b + 13); if (s.id !== 5) return null;
      const asc = b.slice(s.b, s.e); let aot = asc[0] >> 3; if (aot === 31) aot = 32 + (((asc[0] & 7) << 3) | (asc[1] >> 5));
      const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
      const fi = ((asc[0] & 7) << 1) | (asc[1] >> 7), ch = (asc[1] >> 3) & 15;
      if (aot < 31 && RATES[fi]) cfg.sampleRate = RATES[fi];
      if (aot < 31 && ch) cfg.numberOfChannels = ch === 7 ? 8 : ch;
      return Object.assign(cfg, { codec: 'mp4a.40.' + aot, description: asc });
    }
    if (type === '.mp3') return Object.assign(cfg, { codec: 'mp3' });
    if (type === 'Opus' && find && find.type === 'dOps') {
      const d = b.slice(find.b, find.e), h = new Uint8Array(8 + d.length), dv = new DataView(h.buffer);
      h.set([79, 112, 117, 115, 72, 101, 97, 100]); h.set(d, 8); h[8] = 1;   // OpusHead: gleiche Felder, aber kleine Bytefolge
      dv.setUint16(10, u16(d, 2), true); dv.setUint32(12, u32(d, 4), true); dv.setUint16(16, u16(d, 8), true);
      return { codec: 'opus', sampleRate: 48000, numberOfChannels: d[1], description: h };
    }
    return Object.assign(cfg, { codec: null, name: type.trim() });
  }

  function parseTrak(b, trak) {
    const tkhd = child(b, trak, 'tkhd'), mdia = child(b, trak, 'mdia'); if (!tkhd || !mdia) return null;
    const mdhd = child(b, mdia, 'mdhd'), hdlr = child(b, mdia, 'hdlr'), minf = child(b, mdia, 'minf'), stbl = minf && child(b, minf, 'stbl');
    if (!mdhd || !hdlr || !stbl) return null;
    const kind = { vide: 'video', soun: 'audio' }[tag(b, hdlr.b + 8)]; if (!kind) return null;
    const v1 = b[mdhd.b] === 1, tv1 = b[tkhd.b] === 1;
    const t = { kind, id: u32(b, tkhd.b + (tv1 ? 20 : 12)), timescale: u32(b, mdhd.b + (v1 ? 20 : 12)) || 1, tkhd: b.slice(tkhd.s, tkhd.e), edts: null, edit: 0, delay: 0 };
    const stsd = child(b, stbl, 'stsd'); if (!stsd) return null;
    t.stsd = b.slice(stsd.s, stsd.e); t.type = tag(b, stsd.b + 12);
    const edts = child(b, trak, 'edts'), elst = edts && child(b, edts, 'elst');
    if (elst) {
      t.edts = b.slice(edts.s, edts.e);
      const ev = b[elst.b], n = u32(b, elst.b + 4), step = ev === 1 ? 20 : 12;
      for (let i = 0, p = elst.b + 8; i < n && p + step <= elst.e; i++, p += step) {
        const d = ev === 1 ? u64(b, p) : u32(b, p), mt = ev === 1 ? (b[p + 8] & 128 ? -1 : u64(b, p + 8)) : i32(b, p + 4);
        if (mt < 0) t.delay += d; else { t.edit = mt; break; }        // delay in Einheiten des Films, edit in Einheiten der Spur
      }
    }
    if (kind === 'audio') t.config = audioConfig(b, stsd);
    const box = (n) => child(b, stbl, n);
    const stsz = box('stsz'), stts = box('stts'), stsc = box('stsc'), stco = box('stco') || box('co64');
    const cnt = stsz ? u32(b, stsz.b + 8) : 0;
    t.samples = new Samples(cnt);
    if (cnt && stts && stsc && stco) {
      const S = t.samples, fixed = u32(b, stsz.b + 4), big = stco.type === 'co64', nCh = u32(b, stco.b + 4), nSc = u32(b, stsc.b + 4);
      const ctts = box('ctts'), stss = box('stss');
      let tp = stts.b + 8, tl = u32(b, tp), td = u32(b, tp + 4), tn = u32(b, stts.b + 4), cp = ctts ? ctts.b + 8 : 0, cl = ctts ? u32(b, cp) : Infinity, cv = ctts ? i32(b, cp + 4) : 0;
      let i = 0, dts = 0, sc = 0;
      for (let c = 0; c < nCh && i < cnt; c++) {
        while (sc + 1 < nSc && u32(b, stsc.b + 8 + (sc + 1) * 12) <= c + 1) sc++;
        let off = big ? u64(b, stco.b + 8 + c * 8) : u32(b, stco.b + 8 + c * 4);
        for (let k = u32(b, stsc.b + 8 + sc * 12 + 4); k > 0 && i < cnt; k--, i++) {
          while (tl === 0 && tn > 1) { tn--; tp += 8; tl = u32(b, tp); td = u32(b, tp + 4); }
          while (cl === 0 && cp + 16 <= ctts.e) { cp += 8; cl = u32(b, cp); cv = i32(b, cp + 4); }
          const size = fixed || u32(b, stsz.b + 12 + i * 4);
          S.add(off, size, dts, td, cv, !stss);
          off += size; dts += td; if (tl > 0) tl--; if (cl > 0) cl--;
        }
      }
      if (stss) for (let k = 0, n = u32(b, stss.b + 4); k < n; k++) { const s = u32(b, stss.b + 8 + k * 4) - 1; if (s < S.n) S.key[s] = 1; }
    }
    return t;
  }

  /* Bild-Beschreibung einer MP4-Spur: Größe, Dekodier-Angaben, Drehung */
  M.videoEntry = (t) => {
    const b = t.stsd, e = 16, end = Math.min(b.length, e + u32(b, e)); if (end < e + 86) return null;
    const m = t.tkhd[8] === 1 ? 60 : 48, w = u16(b, e + 32), h = u16(b, e + 34); let conf = null, pasp = 1;
    for (const x of boxes(b, e + 86, end)) { if (['avcC', 'hvcC', 'av1C'].includes(x.type)) conf = b.slice(x.b, x.e); if (x.type === 'pasp') pasp = (u32(b, x.b) || 1) / (u32(b, x.b + 4) || 1); }
    return { w, h, conf, dw: Math.round(w * pasp), dh: h, rotated: i32(t.tkhd, m) !== 65536 || i32(t.tkhd, m + 16) !== 65536 };
  };
  /* Kennung für den Dekodierer des Browsers; '' = unbekannt */
  M.codecString = (type, c) => {
    const x = (v) => v.toString(16).padStart(2, '0');
    if (type === 'vp08') return 'vp8';
    if (/^avc/.test(type) && c) return 'avc1.' + x(c[1]) + x(c[2]) + x(c[3]);
    if (/^h[ev][vc]/.test(type) && c) {
      let f = u32(c, 2), r = 0; for (let i = 0; i < 32; i++) { r = ((r << 1) | (f & 1)) >>> 0; f >>>= 1; }
      let s = (type === 'hev1' ? 'hev1.' : 'hvc1.') + ['', 'A', 'B', 'C'][c[1] >> 6] + (c[1] & 31) + '.' + r.toString(16) + '.' + (c[1] & 32 ? 'H' : 'L') + c[12], z = 11; while (z >= 6 && !c[z]) z--;
      for (let i = 6; i <= z; i++) s += '.' + c[i].toString(16); return s;
    }
    if (type === 'av01' && c) return 'av01.' + (c[1] >> 5) + '.' + String(c[1] & 31).padStart(2, '0') + (c[2] & 128 ? 'H' : 'M') + '.' + (c[2] & 64 ? (c[2] & 32 ? '12' : '10') : '08');
    return '';
  };

  async function demuxMp4(blob) {
    const rd = new Reader(blob, 65536);
    let pos = 0, moov = null; const moofs = [];
    while (pos + 8 <= blob.size) {
      const h = await rd.bytes(pos, Math.min(16, blob.size - pos));
      let size = u32(h, 0); const type = tag(h, 4);
      if (size === 1 && h.length === 16) size = u64(h, 8); else if (size === 0) size = blob.size - pos;
      if (size < 8) break;
      if (type === 'moov' || type === 'moof') {
        if (size > 268435456 || pos + size > blob.size) throw err('format');
        if (type === 'moov') moov = new Uint8Array(await blob.slice(pos, pos + size).arrayBuffer()); else moofs.push([pos, size]);
      }
      pos += size;
    }
    if (!moov) throw err('format');
    const root = { b: u32(moov, 0) === 1 ? 16 : 8, e: moov.length }, mvhd = child(moov, root, 'mvhd'), tracks = [], trex = new Map();
    const timescale = mvhd ? u32(moov, mvhd.b + (moov[mvhd.b] === 1 ? 20 : 12)) || 1000 : 1000;
    for (const x of boxes(moov, root.b, root.e)) {
      if (x.type === 'trak') { const t = parseTrak(moov, x); if (t) tracks.push(t); }
      if (x.type === 'mvex') for (const y of boxes(moov, x.b, x.e)) if (y.type === 'trex') trex.set(u32(moov, y.b + 4), { dur: u32(moov, y.b + 12), size: u32(moov, y.b + 16), flags: u32(moov, y.b + 20) });
    }
    for (const [at, size] of moofs) {                      // fragmentierte MP4: die Tabellen stehen in jedem Fragment
      const b = (await rd.bytes(at, size)).slice();
      for (const traf of boxes(b, 8, b.length)) {
        if (traf.type !== 'traf') continue;
        const h = child(b, traf, 'tfhd'); if (!h) continue;
        const fl = u32(b, h.b) & 0xffffff, id = u32(b, h.b + 4), t = tracks.find((x) => x.id === id); if (!t) continue;
        const def = Object.assign({ dur: 0, size: 0, flags: 0 }, trex.get(id)); let p = h.b + 8, base = at;
        if (fl & 1) { base = u64(b, p); p += 8; } if (fl & 2) p += 4;
        if (fl & 8) { def.dur = u32(b, p); p += 4; } if (fl & 16) { def.size = u32(b, p); p += 4; } if (fl & 32) def.flags = u32(b, p);
        const S = t.samples, d = child(b, traf, 'tfdt'), last = S.n - 1;
        let dts = last >= 0 ? S.dts[last] + S.dur[last] : 0;
        if (d) { const v = b[d.b] === 1 ? u64(b, d.b + 4) : u32(b, d.b + 4); if (last >= 0 && v > dts) S.dur[last] += v - dts; if (v > dts) dts = v; }
        let off = base;
        for (const r of boxes(b, traf.b, traf.e)) {
          if (r.type !== 'trun') continue;
          const rf = u32(b, r.b) & 0xffffff, n = u32(b, r.b + 4); let q = r.b + 8, first = null;
          if (rf & 1) { off = base + i32(b, q); q += 4; } if (rf & 4) { first = u32(b, q); q += 4; }
          for (let i = 0; i < n; i++) {
            let dur = def.dur, sz = def.size, f = i === 0 && first != null ? first : def.flags, c = 0;
            if (rf & 256) { dur = u32(b, q); q += 4; } if (rf & 512) { sz = u32(b, q); q += 4; } if (rf & 1024) { f = u32(b, q); q += 4; } if (rf & 2048) { c = i32(b, q); q += 4; }
            S.add(off, sz, dts, dur, c, !(f & 0x10000)); off += sz; dts += dur;
          }
        }
      }
    }
    for (const t of tracks) t.shift = t.delay / timescale - t.edit / t.timescale;   // Sekunden: Zeitpunkt = (dts + cto) / timescale + shift
    return { format: 'mp4', timescale, video: tracks.filter((t) => t.kind === 'video' && t.samples.n).sort((a, b) => b.samples.n - a.samples.n)[0] || null /* nicht das Titelbild */, audio: tracks.find((t) => t.kind === 'audio' && t.samples.n) || null };
  }

  /* Spur, deren Stücke nur ihre Anzeigezeit kennen (MKV, Kodierer des Browsers): Dekodierzeiten ergänzen. Bilder können in anderer
     Reihenfolge gespeichert sein, als sie gezeigt werden (B-Bilder); lead ist der Vorlauf, damit nie ein Bild vor seinem Dekodieren dran ist. */
  M.order = (t) => {
    const S = t.samples, n = S.n; if (!n) return;
    const pts = S.dts.slice(0, n), dts = pts.slice().sort(); let lead = 0;
    for (let i = 0; i < n; i++) lead = Math.max(lead, dts[i] - pts[i]);
    for (let i = 0; i < n; i++) { S.dts[i] = dts[i]; S.cto[i] = pts[i] - dts[i] + lead; if (i) S.dur[i - 1] = Math.max(0, dts[i] - dts[i - 1]); }
    if (n > 1 && !S.dur[n - 1]) S.dur[n - 1] = S.dur[n - 2] || 1;
    t.lead = lead; t.shift = -lead / t.timescale;
  };
  M.track = (timescale) => ({ kind: 'video', timescale, samples: new Samples(1024), shift: 0, w: 0, h: 0 });

  /* ------------------------------------------------------------------ WebM und MKV lesen */
  async function demuxWebm(blob) {
    const rd = new Reader(blob), end = blob.size;
    const vint = (b, o, keep) => { let n = 1, m = 128; while (n <= 8 && !(b[o] & m)) { n++; m >>= 1; } if (n > 8) throw err('format'); let v = keep ? b[o] : b[o] & (m - 1), ones = (b[o] & (m - 1)) === m - 1; for (let i = 1; i < n; i++) { v = v * 256 + b[o + i]; if (b[o + i] !== 255) ones = false; } return { v, n, ones }; };
    const uint = (b, o, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[o + i]; return v; };
    const flt = (b, o, n) => { const d = new DataView(b.buffer, b.byteOffset + o, n); return n === 4 ? d.getFloat32(0) : n === 8 ? d.getFloat64(0) : 0; };
    let scale = 1000000, cluster = 0; const tracks = new Map();
    const parse = (b, from, to, fn) => { let p = from; while (p < to) { const id = vint(b, p, true), s = vint(b, p + id.n); const a = p + id.n + s.n; fn(id.v, a, Math.min(to, a + s.v), b); p = a + s.v; } };
    const readTracks = (b) => parse(b, 0, b.length, (id, a, z) => {
      if (id !== 0xAE) return;
      const t = { kind: '', codecId: '', priv: null, w: 0, h: 0, config: { sampleRate: 48000, numberOfChannels: 1 }, timescale: 1000000, samples: new Samples(1024), shift: 0, delayNs: 0 }; let no = 0;
      parse(b, a, z, (i, x, y) => {
        if (i === 0xD7) no = uint(b, x, y - x); else if (i === 0x83) t.kind = { 1: 'video', 2: 'audio' }[uint(b, x, y - x)] || '';
        else if (i === 0x86) t.codecId = String.fromCharCode(...b.subarray(x, y)).replace(/\0+$/, ''); else if (i === 0x63A2) t.priv = b.slice(x, y); else if (i === 0x56AA) t.delayNs = uint(b, x, y - x);
        else if (i === 0x23E383) t.defNs = uint(b, x, y - x); else if (i === 0x6D80) t.packed = true;      // Inhalte zusätzlich verpackt: nicht direkt verwendbar
        else if (i === 0xE1) parse(b, x, y, (k, p, q) => { if (k === 0xB5) t.config.sampleRate = Math.round(flt(b, p, q - p)) || 48000; if (k === 0x9F) t.config.numberOfChannels = uint(b, p, q - p); });
        else if (i === 0xE0) parse(b, x, y, (k, p, q) => { const v = uint(b, p, q - p); if (k === 0xB0) t.w = v; if (k === 0xBA) t.h = v; if (k === 0x54B0) t.dw = v; if (k === 0x54BA) t.dh = v; if (k === 0x54B2) t.du = v; });
      });
      let c = { A_OPUS: 'opus', A_VORBIS: 'vorbis', 'A_MPEG/L3': 'mp3' }[t.codecId] || null;
      if (/^A_AAC/.test(t.codecId) && t.priv && t.priv.length >= 2) c = 'mp4a.40.' + (t.priv[0] >> 3);
      if (t.packed) c = null;
      if (c && !t.defNs) t.defNs = c === 'mp3' ? 1152e9 / t.config.sampleRate : c.startsWith('mp4a') ? 1024e9 / t.config.sampleRate : 0;
      if (t.kind === 'audio') { t.config.codec = c; t.config.name = t.codecId; if (t.priv) t.config.description = t.priv; if (c === 'opus') { t.config.sampleRate = 48000; t.shift = -t.delayNs / 1e9; } }
      t.type = { V_VP8: 'vp08', V_VP9: 'vp09', V_AV1: 'av01', 'V_MPEG4/ISO/AVC': 'avc1', 'V_MPEGH/ISO/HEVC': 'hvc1' }[t.codecId] || t.codecId;
      if (t.du || !t.dw || !t.dh) t.dw = t.dh = 0;                             // Anzeigegröße nur, wenn sie in Bildpunkten angegeben ist
      if (t.kind) tracks.set(no, t);
    });
    const block = async (b, at, len, key) => {
      const n = vint(b, 0), t = tracks.get(n.v); if (!t) return;
      const rel = (u16(b, n.n) << 16) >> 16, fl = b[n.n + 2], us = Math.round((cluster + rel) * scale / 1000), S = t.samples; let o = n.n + 3, sizes = null;
      if (S.n && us > S.dts[S.n - 1]) S.dur[S.n - 1] = us - S.dts[S.n - 1];
      if (fl & 6) {                                                            // mehrere Tonstücke in einem Block (üblich in MKV)
        const h = (await rd.bytes(at, Math.min(len, 2048))).slice(), cnt = h[o++] + 1, k = (fl >> 1) & 3; sizes = []; let sum = 0;
        if (k === 2) { const one = (len - o) / cnt; for (let i = 0; i < cnt; i++) sizes.push(one); }
        else {
          if (k === 1) for (let i = 1; i < cnt; i++) { let s = 0, v; do { v = h[o++]; s += v; } while (v === 255); sizes.push(s); sum += s; }
          else for (let i = 1, last = 0; i < cnt; i++) { const v = vint(h, o); o += v.n; last = i === 1 ? v.v : last + v.v - (Math.pow(2, 7 * v.n - 1) - 1); sizes.push(last); sum += last; }
          sizes.push(len - o - sum);
        }
        if (sizes.some((s) => !(s >= 0))) throw err('format');
      }
      const kf = key == null ? fl & 128 : key; let a = at + o, i = 0;
      for (const s of sizes || [len - o]) { S.add(a, s, us + Math.round((i++ * (t.defNs || 0)) / 1000), 0, 0, kf); a += s; }
    };
    let p = 0;
    while (p + 2 < end) {
      const b = await rd.bytes(p, Math.min(12, end - p)), id = vint(b, 0, true), s = vint(b, id.n), a = p + id.n + s.n, len = s.ones ? end - a : s.v, k = id.v;
      if (k === 0x18538067 || k === 0x1F43B675) { p = a; continue; }          // Segment und Cluster: hineingehen
      if (a + len > end) break;                                                // abgeschnittenes Ende
      if (k === 0x1549A966) { const x = await rd.bytes(a, len); parse(x, 0, len, (i, y, z, q) => { if (i === 0x2AD7B1) scale = uint(q, y, z - y); }); }
      else if (k === 0x1654AE6B) readTracks((await rd.bytes(a, len)).slice());
      else if (k === 0xE7) cluster = uint(await rd.bytes(a, len), 0, len);
      else if (k === 0xA3) await block((await rd.bytes(a, Math.min(16, len))).slice(), a, len, null);
      else if (k === 0xA0) {
        const x = (await rd.bytes(a, Math.min(len, 64))), full = len <= 64 ? x : (await rd.bytes(a, len)); let bl = null, ref = false;
        parse(full, 0, len, (i, y, z) => { if (i === 0xA1) bl = [y, z]; if (i === 0xFB) ref = true; });
        if (bl) await block(full.slice(bl[0], bl[0] + 16), a + bl[0], bl[1] - bl[0], !ref);
      }
      p = a + len;
    }
    const all = [...tracks.values()].filter((t) => t.samples.n);
    all.forEach((t) => { if (t.kind === 'video') M.order(t); });
    all.forEach((t) => { const S = t.samples; if (S.n > 1 && !S.dur[S.n - 1]) S.dur[S.n - 1] = S.dur[S.n - 2]; });
    return { format: 'webm', timescale: 1000, video: all.find((t) => t.kind === 'video') || null, audio: all.find((t) => t.kind === 'audio') || null };
  }

  const kindOf = async (blob) => {
    const h = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
    if (h.length < 12) return '';
    if ((tag(h, 0) === 'RIFF' || tag(h, 0) === 'RF64') && tag(h, 8) === 'WAVE') return 'wav';
    if (['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'styp'].includes(tag(h, 4))) return 'mp4';
    if (u32(h, 0) === 0x1A45DFA3) return 'webm';
    if (tag(h, 0) === 'OggS') return 'ogg';
    if (tag(h, 0).slice(0, 3) === 'ID3') return 'mp3';
    if (h[0] === 0xff && (h[1] & 0xf6) === 0xf0) return 'adts';
    if (h[0] === 0xff && (h[1] & 0xe0) === 0xe0) return 'mp3';
    return '';
  };
  M.kindOf = kindOf;
  M.demux = async (blob) => { const k = await kindOf(blob); if (k === 'mp4') return demuxMp4(blob); if (k === 'webm') return demuxWebm(blob); throw err('format'); };

  /* MP3 und AAC (ADTS): die Rahmen stehen einfach hintereinander */
  async function demuxFrames(blob, kind) {
    const rd = new Reader(blob), S = new Samples(4096), cfg = { codec: kind === 'mp3' ? 'mp3' : 'mp4a.40.2', sampleRate: 0, numberOfChannels: 2 };
    const BR1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], BR2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
    const SR1 = [44100, 48000, 32000], AR = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
    let p = 0, t = 0, bad = 0, first = true;
    const h0 = await rd.bytes(0, Math.min(10, blob.size));
    if (tag(h0, 0).slice(0, 3) === 'ID3') p = 10 + ((h0[6] & 127) << 21 | (h0[7] & 127) << 14 | (h0[8] & 127) << 7 | (h0[9] & 127)) + (h0[5] & 16 ? 10 : 0);
    while (p + 7 < blob.size) {
      const h = await rd.bytes(p, Math.min(48, blob.size - p)); let len = 0, n = 0, sr = 0, ch = 2;
      if (h[0] === 0xff && (h[1] & 0xe0) === 0xe0) {
        if (kind === 'adts') { if ((h[1] & 0xf6) === 0xf0) { sr = AR[(h[2] >> 2) & 15]; ch = ((h[2] & 1) << 2) | (h[3] >> 6); len = ((h[3] & 3) << 11) | (h[4] << 3) | (h[5] >> 5); n = 1024; } }
        else {
          const v = (h[1] >> 3) & 3, layer = (h[1] >> 1) & 3, br = h[2] >> 4, si = (h[2] >> 2) & 3;
          if (v !== 1 && layer === 1 && br > 0 && br < 15 && si < 3) { sr = SR1[si] / (v === 3 ? 1 : v === 2 ? 2 : 4); const k = (v === 3 ? BR1 : BR2)[br]; len = Math.floor(((v === 3 ? 144 : 72) * k * 1000) / sr) + ((h[2] >> 1) & 1); n = v === 3 ? 1152 : 576; ch = h[3] >> 6 === 3 ? 1 : 2; }
        }
      }
      if (!sr || len < 7 || p + len > blob.size) { p++; if (++bad > 262144) break; continue; }
      if (cfg.sampleRate && sr !== cfg.sampleRate) { p++; bad++; continue; }
      bad = 0;
      if (!cfg.sampleRate) { cfg.sampleRate = sr; cfg.numberOfChannels = ch || 2; }
      let info = false;
      if (first && kind === 'mp3') {                        // erster Rahmen ohne Ton (Xing/Info); LAME nennt dort den Vorlauf in Tonwerten
        const x = await rd.bytes(p, len), m = String.fromCharCode(...x.subarray(0, 48)).search(/Xing|Info/); info = m >= 0;
        if (info && m + 144 <= len && x[m + 120] > 32) cfg.skip = ((x[m + 141] << 4) | (x[m + 142] >> 4)) + 529;
      }
      first = false;
      if (!info) { S.add(p, len, t, n, 0, 1); t += n; }
      p += len;
    }
    if (!S.n) throw err('format');
    return { config: cfg, samples: S, timescale: cfg.sampleRate, shift: 0, free: true };
  }

  /* Ogg (Opus, Vorbis): Pakete aus den Seiten zusammensetzen */
  async function* oggPackets(blob, want) {
    const rd = new Reader(blob); let p = 0, part = [], serial = null;
    while (p + 27 < blob.size) {
      const h = await rd.bytes(p, 27); if (tag(h, 0) !== 'OggS') { p++; continue; }
      const ser = u32(h, 14), n = h[26], seg = (await rd.bytes(p + 27, n)).slice(); let len = 0; for (const s of seg) len += s;
      const at = p + 27 + n; if (at + len > blob.size) return;
      if (serial == null && (!want || want(await rd.bytes(at, Math.min(len, 64))))) serial = ser;
      if (ser === serial) {
        const body = (await rd.bytes(at, len)).slice(); let o = 0, l = 0;
        for (const s of seg) { l += s; if (s < 255) { part.push(body.subarray(o, o + l)); o += l; l = 0; yield part.length === 1 ? part[0] : join(part); part = []; } }
        if (l) part.push(body.subarray(o, o + l));
      }
      p = at + len;
    }
  }
  M.oggPackets = oggPackets;
  const join = (list) => { let n = 0; for (const x of list) n += x.length; const o = new Uint8Array(n); n = 0; for (const x of list) { o.set(x, n); n += x.length; } return o; };

  /* ------------------------------------------------------------------ Abtastrate umrechnen (stückweise, mit sauberem Tiefpass) */
  class Resampler {
    constructor(from, to) {
      this.same = from === to; if (this.same) return;
      let a = from, b = to; while (b) { const t = a % b; a = b; b = t; }
      this.L = to / a; this.M = from / a;
      const cut = Math.min(1, to / from) * 0.95, half = Math.ceil(12 / Math.min(1, to / from)), T = half * 2;
      this.half = half; this.T = T; this.tab = new Float32Array(this.L * T);
      for (let p = 0; p < this.L; p++) {
        let sum = 0;
        for (let k = 0; k < T; k++) {
          const x = k - half + 1 - p / this.L, w = 0.5 + 0.5 * Math.cos((Math.PI * x) / half);
          const v = (x === 0 ? cut : Math.sin(Math.PI * cut * x) / (Math.PI * x)) * (Math.abs(x) < half ? w : 0);
          this.tab[p * T + k] = v; sum += v;
        }
        for (let k = 0; k < T; k++) this.tab[p * T + k] /= sum;
      }
      this.buf = new Float32Array(half - 1); this.i = 0; this.p = 0;       // i: ganze Eingangsposition im Puffer, p: Bruchteil
    }
    push(x) {
      if (this.same) return x;
      const { T, L, M, tab } = this, b = new Float32Array(this.buf.length + x.length); b.set(this.buf); b.set(x, this.buf.length);
      const out = new Float32Array(Math.max(0, Math.ceil(((b.length - this.i) * L) / M) + 2)); let n = 0, i = this.i, p = this.p;
      while (i + T <= b.length) {
        let s = 0; const o = p * T;
        for (let k = 0; k < T; k++) s += b[i + k] * tab[o + k];
        out[n++] = s; p += M; while (p >= L) { p -= L; i++; }
      }
      const cut = Math.min(i, b.length); this.buf = b.slice(cut); this.i = i - cut; this.p = p;
      return out.subarray(0, n);
    }
    flush() { return this.same ? new Float32Array(0) : this.push(new Float32Array(this.half)); }
  }
  M.Resampler = Resampler;
  /* Ganzes Stück auf einmal; Länge genau passend */
  M.resample = (x, from, to) => {
    if (from === to) return x;
    const r = new Resampler(from, to), a = r.push(x), b = r.flush(), out = new Float32Array(Math.max(1, Math.round((x.length * to) / from)));
    out.set(a.subarray(0, out.length)); if (a.length < out.length) out.set(b.subarray(0, out.length - a.length), a.length);
    return out;
  };

  /* ------------------------------------------------------------------ WAV */
  const wavHead = (n, sr, ch) => {
    const b = new ArrayBuffer(44), d = new DataView(b), w = (o, s) => { for (let i = 0; i < s.length; i++) d.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); d.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, ch, true);
    d.setUint32(24, sr, true); d.setUint32(28, sr * ch * 2, true); d.setUint16(32, ch * 2, true); d.setUint16(34, 16, true); w(36, 'data'); d.setUint32(40, n, true);
    return b;
  };
  /* Sammelt Ton als 16 Bit in Blöcken; jeder fertige Block wird ein Blob (der Browser lagert ihn auf die Platte aus) */
  M.WavSink = class {
    constructor(sr) { this.sr = sr; this.parts = []; this.cur = new Int16Array(2097152); this.k = 0; this.n = 0; }
    push(f) {
      for (let i = 0; i < f.length; i++) {
        if (this.k === this.cur.length) this._cut();
        const v = f[i]; this.cur[this.k++] = v >= 1 ? 32767 : v <= -1 ? -32768 : v < 0 ? v * 32768 : v * 32767;
      }
      this.n += f.length;
    }
    _cut() { if (this.k) this.parts.push(new Blob([this.cur.subarray(0, this.k)])); this.k = 0; }
    finish() { this._cut(); return new Blob([wavHead(this.n * 2, this.sr, 1), ...this.parts], { type: 'audio/wav' }); }
  };
  M.wavInfo = async (blob) => {
    const rd = new Reader(blob, 65536); let p = 12, f = null;
    if (blob.size < 44 || (await kindOf(blob)) !== 'wav') return null;
    while (p + 8 <= blob.size) {
      const h = await rd.bytes(p, 8), id = tag(h, 0); let len = h[4] | (h[5] << 8) | (h[6] << 16) | (h[7] * 16777216);
      if (id === 'fmt ') {
        const b = (await rd.bytes(p + 8, Math.min(len, 40))).slice(), d = new DataView(b.buffer); let fmt = d.getUint16(0, true); if (fmt === 0xfffe && b.length >= 26) fmt = d.getUint16(24, true);
        f = { fmt, ch: d.getUint16(2, true), sr: d.getUint32(4, true), bits: d.getUint16(14, true) };
      } else if (id === 'data') {
        if (!f || !f.ch || !f.sr || !((f.fmt === 1 && [8, 16, 24, 32].includes(f.bits)) || (f.fmt === 3 && f.bits === 32))) return null;
        if (p + 8 + len > blob.size || len >= 0xfffffff0) len = blob.size - p - 8;
        f.at = p + 8; f.step = (f.ch * f.bits) / 8; f.length = Math.floor(len / f.step); f.duration = f.length / f.sr; return f;
      }
      p += 8 + len + (len & 1);
    }
    return null;
  };
  const mixWeights = (ch) => (ch === 6 ? [0.3, 0.3, 0.4, 0, 0.15, 0.15] : new Array(ch).fill(1 / ch));   // 5.1: Sprache liegt in der Mitte
  M.openWav = async (blob) => {
    const f = await M.wavInfo(blob); if (!f) return null;
    const w = mixWeights(f.ch), by = f.bits / 8;
    return {
      sampleRate: f.sr, length: f.length, duration: f.duration, blob, channels: f.ch, bits: f.bits,
      async read(from, n) {
        const out = new Float32Array(Math.max(0, n)), a = Math.max(0, from), z = Math.min(f.length, from + n); if (z <= a) return out;
        const raw = await blob.slice(f.at + a * f.step, f.at + z * f.step).arrayBuffer(), o0 = a - from, cnt = z - a;
        if (f.bits === 16) { const s = new Int16Array(raw); if (f.ch === 1) for (let i = 0; i < cnt; i++) out[o0 + i] = s[i] / 32768; else for (let i = 0, k = 0; i < cnt; i++) { let v = 0; for (let c = 0; c < f.ch; c++) v += s[k++] * w[c]; out[o0 + i] = v / 32768; } return out; }
        const d = new DataView(raw);
        for (let i = 0, p = 0; i < cnt; i++) { let v = 0; for (let c = 0; c < f.ch; c++, p += by) v += w[c] * (f.fmt === 3 ? d.getFloat32(p, true) : by === 1 ? (d.getUint8(p) - 128) / 128 : by === 3 ? (d.getInt8(p + 2) * 65536 + d.getUint16(p, true)) / 8388608 : d.getInt32(p, true) / 2147483648); out[o0 + i] = v; }
        return out;
      }
    };
  };

  /* ------------------------------------------------------------------ Tonspur dekodieren */
  /* onPcm(Float32Array Mono, Rate sr) bekommt den Ton der Reihe nach. Wirft einen Fehler mit code: 'format', 'codec' (name), 'noaudio', 'support' */
  M.decodeStream = async (blob, sr, onPcm, onProgress) => {
    const kind = await kindOf(blob), prog = (f) => onProgress && onProgress(Math.max(0, Math.min(1, f)));
    let rs = null, srcRate = 0;
    const feed = async (x, rate) => { if (!rs || rate !== srcRate) { if (rs) { const r = rs.flush(); if (r.length) await onPcm(r); } rs = new Resampler(rate, sr); srcRate = rate; } const y = rs.push(x); if (y.length) await onPcm(y); };
    const done = async () => { if (rs) { const r = rs.flush(); if (r.length && !rs.same) await onPcm(r); } prog(1); };
    if (kind === 'wav') {
      const w = await M.openWav(blob); if (!w) throw err('format');
      for (let p = 0; p < w.length; p += 480000) { await feed(await w.read(p, Math.min(480000, w.length - p)), w.sampleRate); prog(p / w.length); }
      return done();
    }
    let tr = null, packets = null;
    if (kind === 'mp4' || kind === 'webm') { const d = await M.demux(blob); tr = d.audio; if (!tr) throw err('noaudio'); }
    else if (kind === 'mp3' || kind === 'adts') tr = await demuxFrames(blob, kind);
    else if (kind === 'ogg') packets = oggPackets(blob);
    else throw err('format');
    if (!window.AudioDecoder || !window.EncodedAudioChunk) throw err('support');
    let cfg = tr && tr.config;
    if (packets) {
      const a = (await packets.next()).value; if (!a) throw err('format');
      if (tag(a, 0) + tag(a, 4) === 'OpusHead') { cfg = { codec: 'opus', sampleRate: 48000, numberOfChannels: a[9], description: a }; await packets.next(); cfg.skip = a[10] | (a[11] << 8); }
      else if (a[0] === 1 && tag(a, 1) + tag(a, 3) === 'vorbrbis') {
        const c = (await packets.next()).value, s = (await packets.next()).value, lace = [2]; for (const x of [a, c]) { let n = x.length; while (n >= 255) { lace.push(255); n -= 255; } lace.push(n); }
        cfg = { codec: 'vorbis', numberOfChannels: a[11], sampleRate: a[12] | (a[13] << 8) | (a[14] << 16), description: join([new Uint8Array(lace), a, c, s]) };
      } else throw err('format');
    }
    if (!cfg || !cfg.codec) throw Object.assign(err('codec'), { name2: (cfg && cfg.name) || '' });
    const conf = { codec: cfg.codec, sampleRate: cfg.sampleRate, numberOfChannels: cfg.numberOfChannels }; if (cfg.description) conf.description = cfg.description;
    let ok = false; try { ok = (await AudioDecoder.isConfigSupported(conf)).supported; } catch { ok = false; }
    if (!ok) throw Object.assign(err('codec'), { name2: cfg.codec });
    const queue = []; let failed = null, pos = null, out = 0, wake = null, lead = 0;
    const dec = new AudioDecoder({ output: (d) => { queue.push(d); if (wake) wake(); }, error: (e) => { failed = e; if (wake) wake(); } });
    dec.configure(conf);
    const free = !tr || !!tr.free;                          // ohne echte Zeitangaben: einfach aneinanderhängen
    const drain = async () => {
      while (queue.length) {
        const d = queue.shift(), n = d.numberOfFrames, ch = d.numberOfChannels, rate = d.sampleRate, w = mixWeights(ch); let x = new Float32Array(n);
        const pl = new Float32Array(n);
        for (let c = 0; c < ch; c++) { if (!w[c]) continue; d.copyTo(pl, { planeIndex: c, format: 'f32-planar' }); for (let i = 0; i < n; i++) x[i] += pl[i] * w[c]; }
        const ts = d.timestamp / 1e6 + (tr ? tr.shift : 0); d.close();
        if (pos == null) { pos = 0; lead = Math.round(((cfg.skip || 0) * rate) / cfg.sampleRate); }
        if (free) { const cut = Math.min(n, lead); lead -= cut; x = x.subarray(cut); }      // Vorlauf des Kodierers weglassen
        else {
          let want = Math.round(ts * rate);
          if (want < 0) { const cut = Math.min(n, -want); x = x.subarray(cut); want += cut; }  // liegt vor dem Anfang (Schnittliste der Datei)
          const tol = out ? rate * 0.05 : 0;                                                   // kleine Rundungen nicht ausgleichen
          if (x.length && want < pos - tol) x = x.subarray(Math.min(x.length, pos - want));
          else if (x.length && want > pos + tol) { let gap = Math.min(want - pos, rate * 14400); pos += gap; while (gap > 0) { const z = Math.min(gap, 480000); await feed(new Float32Array(z), rate); gap -= z; } }
        }
        if (x.length) { await feed(x, rate); pos += x.length; out += x.length; }
      }
      if (failed) throw failed;
    };
    const pace = async () => { while (dec.decodeQueueSize > 60 && !failed) { await new Promise((r) => { const t = setTimeout(r, 20); wake = () => { clearTimeout(t); r(); }; }); wake = null; await drain(); } if (queue.length > 24 || failed) await drain(); };
    try {
      if (packets) { let i = 0; for await (const p of packets) { if (p.length) dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: i++ * 20000, data: p })); await pace(); if (i % 500 === 0) prog((i * 160) / blob.size); } }
      else {
        const rd = new Reader(blob), S = tr.samples;
        for (let i = 0; i < S.n; i++) {
          if (!S.size[i]) continue;
          if (S.off[i] + S.size[i] > blob.size) break;       // Datei am Ende abgeschnitten
          dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(((S.dts[i] + S.cto[i]) / tr.timescale) * 1e6), data: await rd.bytes(S.off[i], S.size[i]) }));
          if ((i & 7) === 0) await pace(); if (i % 200 === 0) prog(i / S.n);
        }
      }
      await dec.flush(); await drain();
      if (!out) throw err('noaudio');
      await done();
    } finally { queue.forEach((d) => { try { d.close(); } catch { /* ignore */ } }); try { if (dec.state !== 'closed') dec.close(); } catch { /* ignore */ } }
  };
  M.toWav = async (blob, sr, onProgress) => { const s = new M.WavSink(sr); await M.decodeStream(blob, sr, (x) => s.push(x), onProgress); return s.finish(); };
  M.toFloat = async (blob, sr, sec, onProgress) => {
    let out = new Float32Array(Math.max(1, Math.ceil((sec || 60) * sr) + sr)), n = 0;
    await M.decodeStream(blob, sr, (x) => { if (n + x.length > out.length) { const b = new Float32Array(Math.ceil((n + x.length) * 1.25)); b.set(out.subarray(0, n)); out = b; } out.set(x, n); n += x.length; }, onProgress);
    return out.slice(0, n);
  };

  /* ------------------------------------------------------------------ MP4 schreiben */
  const n16 = (v) => [(v >> 8) & 255, v & 255], n32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255], n64 = (v) => [...n32(Math.floor(v / 4294967296)), ...n32(v % 4294967296)];
  const str4 = (s) => [...s].map((c) => c.charCodeAt(0));
  const bx = (type, ...parts) => { const list = parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p))); let n = 8; for (const p of list) n += p.length; const o = new Uint8Array(n); o.set(n32(n)); o.set(str4(type), 4); n = 8; for (const p of list) { o.set(p, n); n += p.length; } return o; };
  const words = (n, fill) => { const a = new Uint8Array(n * 4), d = new DataView(a.buffer); fill((i, v) => d.setUint32(i * 4, v)); return a; };
  const table = (type, ver, rows) => { const w = rows.length ? rows[0].length : 1; return bx(type, [ver, 0, 0, 0], n32(rows.length), words(rows.length * w, (set) => { let k = 0; for (const r of rows) for (const v of r) set(k++, v >>> 0); })); };
  const runs = (n, get) => { const r = []; for (let i = 0; i < n; i++) { const v = get(i), l = r[r.length - 1]; if (l && l[1] === v) l[0]++; else r.push([1, v]); } return r; };
  const MATRIX = [...n32(65536), ...n32(0), ...n32(0), ...n32(0), ...n32(65536), ...n32(0), ...n32(0), ...n32(0), ...n32(0x40000000)];
  const DINF = () => bx('dinf', bx('dref', n32(0), n32(1), bx('url ', [0, 0, 0, 1])));
  const mdhd = (scale, dur) => bx('mdhd', [1, 0, 0, 0], n64(0), n64(0), n32(scale), n64(dur), [0x55, 0xc4, 0, 0]);
  const hdlr = (t, name) => bx('hdlr', n32(0), n32(0), str4(t), n32(0), n32(0), n32(0), [...str4(name), 0]);
  const tkhd = (id, dur, w, h, vol) => bx('tkhd', [1, 0, 0, 3], n64(0), n64(0), n32(id), n32(0), n64(dur), n32(0), n32(0), n16(0), n16(0), n16(vol), n16(0), MATRIX, n32(w * 65536), n32(h * 65536));
  const stco = (offs) => (offs.length && offs[offs.length - 1] > 0xffffffff ? bx('co64', n32(0), n32(offs.length), Uint8Array.from(offs.flatMap(n64))) : table('stco', 0, offs.map((o) => [o])));
  const stsc = (counts) => { const r = []; counts.forEach((c, i) => { if (!r.length || r[r.length - 1][1] !== c) r.push([i + 1, c, 1]); }); return table('stsc', 0, r); };

  /* Ton-Beschreibung für die neue Spur */
  function audioStsd(a) {
    const ent = (type, ch, bits, sr, ...kids) => bx('stsd', n32(0), n32(1), bx(type, [0, 0, 0, 0, 0, 0], n16(1), n32(0), n32(0), n16(ch), n16(bits), n16(0), n16(0), n32(sr * 65536), ...kids));
    if (a.codec === 'aac') {
      const d = a.description, D = (id, ...p) => { const b = p.flat(); return [id, 128, 128, 128, b.length, ...b]; };
      return ent('mp4a', 1, 16, a.sampleRate, bx('esds', n32(0), D(3, n16(2), [0], D(4, [0x40, 0x15, 0, 0, 0], n32(a.bitrate), n32(a.bitrate), D(5, [...d])), D(6, [2]))));
    }
    if (a.codec === 'opus') { const skip = a.description && a.description.length >= 12 ? a.description[10] | (a.description[11] << 8) : 312; return ent('Opus', 1, 16, 48000, bx('dOps', [0, 1], n16(skip), n32(48000), n16(0), [0])); }
    return ent('sowt', 1, 16, a.sampleRate);                 // unkomprimiert (nur wenn der Browser keinen Ton komprimieren kann)
  }

  M.canRemux = (d) => !!(d && d.video && !d.video.packed && (d.format === 'mp4' || d.video.type === 'vp09' || (['av01', 'avc1', 'hvc1'].includes(d.video.type) && d.video.priv)));

  /* o: { src (Blob), info (von demux), audio: { codec, sampleRate, bitrate, description, n, size: Uint32Array, dur: Uint32Array (oder fixed), data: Blob } }
     audio.data ist ein einziger Blob mit allen Tonstücken hintereinander. Schreibt der Reihe nach in sink (write(Uint8Array)). */
  M.remux = async (o) => {
    const { src, info, audio: A } = o, V = info.video, S = V.samples, ms = info.timescale, STEP = 1;      // jede Sekunde abwechselnd Bild und Ton
    let nV = S.n; while (nV > 0 && S.off[nV - 1] + S.size[nV - 1] > src.size) nV--;                       // am Ende abgeschnittene Datei
    if (!nV) throw err('format');
    const parts = [], vOff = [], vCnt = [], aOff = [], aCnt = []; let pos = 0, i = 0, j = 0, aT = 0, aPos = 0, t = 0;
    while (i < nV || j < A.n) {
      t += STEP;
      let from = -1, to = -1, cnt = 0;
      const cut = () => { if (cnt) { vOff.push(pos); vCnt.push(cnt); parts.push([0, from, to]); pos += to - from; cnt = 0; } };
      const lim = t * V.timescale;
      while (i < nV && (S.dts[i] - S.dts[0] < lim || j >= A.n)) { if (cnt && S.off[i] !== to) cut(); if (!cnt) from = S.off[i]; to = S.off[i] + S.size[i]; cnt++; i++; if (cnt >= 2000) cut(); }
      cut();
      const a0 = aPos, j0 = j;
      if (A.fixed) { const k = Math.min(A.n - j, i >= nV ? A.sampleRate : Math.max(0, Math.round(t * A.sampleRate) - j)); j += k; aT += k; aPos += k * A.fixed; }
      else while (j < A.n && (aT < t * A.sampleRate || i >= nV) && j - j0 < 65535) { aT += A.dur[j]; aPos += A.size[j]; j++; }
      if (j > j0) { aOff.push(pos); aCnt.push(j - j0); parts.push([1, a0, aPos]); pos += aPos - a0; }
    }
    const vDur = S.dts[nV - 1] + S.dur[nV - 1] - S.dts[0], vSec = vDur / V.timescale, mv = (s) => Math.round(s * ms), id = V.id || 1, aid = id + 1;
    let stsd = V.stsd, tk = V.tkhd;
    if (info.format === 'webm') {
      const conf = V.type === 'av01' ? bx('av1C', V.priv) : V.type === 'avc1' ? bx('avcC', V.priv) : V.type === 'hvc1' ? bx('hvcC', V.priv) : bx('vpcC', [1, 0, 0, 0], [0, 31, (8 << 4) | 2, 1, 1, 1, 0, 0]);
      stsd = bx('stsd', n32(0), n32(1), bx(V.type, [0, 0, 0, 0, 0, 0], n16(1), new Uint8Array(16), n16(V.w), n16(V.h), n32(0x480000), n32(0x480000), n32(0), n16(1), new Uint8Array(32), n16(24), n16(0xffff), conf));
      tk = tkhd(id, mv(vSec), V.dw || V.w, V.dh || V.h, 0);
    }
    const keys = []; let allKey = true; for (let k = 0; k < nV; k++) if (S.key[k]) keys.push([k + 1]); else allKey = false;
    let cto = false; for (let k = 0; k < nV && !cto; k++) if (S.cto[k]) cto = true;
    const sizes = (n, arr) => bx('stsz', n32(0), n32(0), n32(n), words(n, (set) => { for (let k = 0; k < n; k++) set(k, arr[k]); }));
    const offV = Math.round((S.dts[0] / V.timescale) * ms);  // Bild beginnt später als bei null (WebM, Fragmente): vorne Pause
    const edit = (rows) => bx('edts', bx('elst', n32(0), n32(rows.length), ...rows.map((r) => [...n32(r[0]), ...n32(r[1]), ...n32(65536)])));
    const edV = V.edts || (offV > 0 || V.lead ? edit([...(offV > 0 ? [[offV, 0xffffffff]] : []), [mv(vSec), V.lead || 0]]) : new Uint8Array(0));
    const aN = aT - (A.skip || 0), edA = A.skip ? edit([[mv(aN / A.sampleRate), A.skip]]) : new Uint8Array(0);         // Vorlauf des Ton-Kodierers überspringen
    const fixed = {
      vStbl: [stsd, table('stts', 0, runs(nV, (k) => S.dur[k])), ...(cto ? [table('ctts', 1, runs(nV, (k) => S.cto[k]))] : []), ...(allKey ? [] : [table('stss', 0, keys)]), stsc(vCnt), sizes(nV, S.size)],
      aStbl: A.fixed ? [audioStsd(A), table('stts', 0, [[A.n, 1]]), stsc(aCnt), bx('stsz', n32(0), n32(A.fixed), n32(A.n))]
        : [audioStsd(A), table('stts', 0, runs(A.n, (k) => A.dur[k])), stsc(aCnt), sizes(A.n, A.size)]
    };
    const total = Math.max(mv(vSec) + offV, mv(aN / A.sampleRate));
    const moovOf = (base) => bx('moov',
      bx('mvhd', [1, 0, 0, 0], n64(0), n64(0), n32(ms), n64(total), n32(65536), n16(256), new Uint8Array(10), MATRIX, new Uint8Array(24), n32(aid + 1)),
      bx('trak', tk, edV, bx('mdia', mdhd(V.timescale, vDur), hdlr('vide', 'Video'), bx('minf', bx('vmhd', [0, 0, 0, 1], new Uint8Array(8)), DINF(), bx('stbl', ...fixed.vStbl, stco(vOff.map((x) => x + base)))))),
      bx('trak', tkhd(aid, mv(aN / A.sampleRate), 0, 0, 256), edA, bx('mdia', mdhd(A.sampleRate, aT), hdlr('soun', 'Audio'), bx('minf', bx('smhd', n32(0), n32(0)), DINF(), bx('stbl', ...fixed.aStbl, stco(aOff.map((x) => x + base)))))));
    const ftyp = bx('ftyp', str4('isom'), n32(512), str4('isom'), str4('iso2'), str4('mp41'), ...(V.type.startsWith('avc') ? [str4('avc1')] : []));
    const head = pos + 16 > 0xffffffff ? 16 : 8;
    let moov = moovOf(0); for (let k = 0; k < 3; k++) { const next = moovOf(ftyp.length + moov.length + head); const same = next.length === moov.length; moov = next; if (same) break; }
    const mh = head === 16 ? Uint8Array.from([...n32(1), ...str4('mdat'), ...n64(pos + 16)]) : Uint8Array.from([...n32(pos + 8), ...str4('mdat')]);
    // Stücke zu großen Blöcken zusammensetzen. (Ein Blob aus zehntausenden Ausschnitten würde den Browser beim Öffnen lange beschäftigen.)
    const BLOCK = 8388608, rd = [new Reader(src, BLOCK), new Reader(A.data, 1048576)], size = ftyp.length + moov.length + mh.length + pos; let out = new Uint8Array(BLOCK), n = 0, sent = 0;
    const put = async (b) => { for (let a = 0; a < b.length;) { const k = Math.min(b.length - a, BLOCK - n); out.set(b.subarray(a, a + k), n); n += k; a += k; if (n === BLOCK) { await o.sink.write(out); sent += n; out = new Uint8Array(BLOCK); n = 0; if (o.onProgress) o.onProgress(sent / size); } } };
    await put(ftyp); await put(moov); await put(mh);
    for (const [w, a, z] of parts) for (let p = a; p < z; p += BLOCK) await put(await rd[w].bytes(p, Math.min(BLOCK, z - p)));
    if (n) await o.sink.write(out.subarray(0, n));
    return size;
  };
})();
