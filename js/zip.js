/* ZIP lesen und schreiben, ohne die Datei in den Arbeitsspeicher zu laden (ein ganzer Film als Dub-Pack ist über 1 GB groß).
   Unkomprimierte Einträge sind beim Lesen nur ein Ausschnitt der Datei, beim Schreiben wird nichts kopiert.
   VD.Zip.read(blob) -> [{ path, size, read(cap) -> Blob }]      VD.Zip.write([{ path, data: Blob|string }], onProgress) -> Blob */
(function () {
  const VD = (window.VD = window.VD || {});
  const Z = (VD.Zip = {});
  const MAX = 0xffffffff;
  const buf = async (blob, a, z) => new DataView(await blob.slice(a, z).arrayBuffer());
  const u64 = (d, o) => d.getUint32(o + 4, true) * 4294967296 + d.getUint32(o, true);
  const name = (b, utf8) => { try { return new TextDecoder('utf-8', { fatal: !utf8 }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); } };

  /* Kann der Browser gepackte Einträge selbst entpacken? */
  Z.canInflate = (() => { try { return !!new DecompressionStream('deflate-raw'); } catch { return false; } })();

  async function inflate(part, cap) {
    const rd = part.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const blobs = []; let list = [], held = 0, n = 0;
    for (;;) {
      const { done, value } = await rd.read(); if (done) break;
      n += value.length;
      if (n > cap) { rd.cancel().catch(() => {}); throw new Error('too large'); }   // ZIP-Bombe: es zählt, was wirklich herauskommt
      list.push(value); held += value.length;
      if (held > 16777216) { blobs.push(new Blob(list)); list = []; held = 0; }
    }
    return new Blob([...blobs, ...list]);
  }

  Z.read = async (blob) => {
    const bad = () => new Error('zip');
    const t0 = Math.max(0, blob.size - 65557), tail = await buf(blob, t0, blob.size); let e = -1;
    for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw bad();
    let count = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), at = tail.getUint32(e + 16, true);
    if ((count === 0xffff || size === MAX || at === MAX) && e >= 20 && tail.getUint32(e - 20, true) === 0x07064b50) {   // Zip64
      const p = u64(tail, e - 20 + 8), d = await buf(blob, p, p + 56); if (d.byteLength < 56 || d.getUint32(0, true) !== 0x06064b50) throw bad();
      count = u64(d, 32); size = u64(d, 40); at = u64(d, 48);
    }
    if (at + size > blob.size || size > 134217728) throw bad();
    const d = await buf(blob, at, at + size), out = new Map(); let p = 0;
    for (let i = 0; i < count && p + 46 <= d.byteLength; i++) {
      if (d.getUint32(p, true) !== 0x02014b50) throw bad();
      const flags = d.getUint16(p + 8, true), method = d.getUint16(p + 10, true), nl = d.getUint16(p + 28, true), xl = d.getUint16(p + 30, true), cl = d.getUint16(p + 32, true);
      let cs = d.getUint32(p + 20, true), us = d.getUint32(p + 24, true), lo = d.getUint32(p + 42, true);
      const path = name(new Uint8Array(d.buffer, p + 46, nl), !!(flags & 0x800));
      for (let x = p + 46 + nl, xe = x + xl; x + 4 <= xe;) {
        const id = d.getUint16(x, true), ln = d.getUint16(x + 2, true); let q = x + 4;
        if (id === 1) { if (us === MAX) { us = u64(d, q); q += 8; } if (cs === MAX) { cs = u64(d, q); q += 8; } if (lo === MAX) lo = u64(d, q); }
        x += 4 + ln;
      }
      p += 46 + nl + xl + cl;
      if (path.endsWith('/')) continue;
      out.set(path, { path, size: us, read: async (cap) => {
        if (flags & 1 || (method !== 0 && method !== 8)) throw bad();
        const h = await buf(blob, lo, lo + 30); if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50) throw bad();
        const a = lo + 30 + h.getUint16(26, true) + h.getUint16(28, true); if (a + cs > blob.size) throw bad();
        const part = blob.slice(a, a + cs);
        if (method === 0) { if (part.size > cap) throw new Error('too large'); return part; }
        return inflate(part, cap);
      } });
    }
    return [...out.values()];
  };

  /* ---------- Schreiben ---------- */
  const T = (() => { const t = [new Uint32Array(256)]; for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[0][i] = c >>> 0; } for (let j = 1; j < 8; j++) { t[j] = new Uint32Array(256); for (let i = 0; i < 256; i++) t[j][i] = (t[j - 1][i] >>> 8) ^ t[0][t[j - 1][i] & 255]; } return t; })();
  const crc = (c, b) => {
    const [t0, t1, t2, t3, t4, t5, t6, t7] = T; let i = 0; c = ~c;
    for (const z = b.length - 7; i < z; i += 8) { c ^= b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24); c = t7[c & 255] ^ t6[(c >>> 8) & 255] ^ t5[(c >>> 16) & 255] ^ t4[c >>> 24] ^ t3[b[i + 4]] ^ t2[b[i + 5]] ^ t1[b[i + 6]] ^ t0[b[i + 7]]; }
    for (; i < b.length; i++) c = t0[(c ^ b[i]) & 255] ^ (c >>> 8);
    return ~c >>> 0;
  };
  Z._crc = (b) => crc(0, b);

  Z.write = async (files, onProgress) => {
    const enc = new TextEncoder(), parts = [], dir = []; let pos = 0, seen = 0;
    const list = files.map((f) => ({ path: f.path, blob: f.data instanceof Blob ? f.data : new Blob([f.data]) })), all = list.reduce((s, f) => s + f.blob.size, 0) || 1;
    if (all > 4.2e9 || list.length > 65000) throw new Error('too large');
    const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const f of list) {
      let c = 0;
      for (let o = 0; o < f.blob.size; o += 8388608) { const b = new Uint8Array(await f.blob.slice(o, o + 8388608).arrayBuffer()); c = crc(c, b); seen += b.length; if (onProgress) onProgress((seen / all) * 100); }
      const n = enc.encode(f.path), core = (d, o) => { d.setUint16(o, 0x800, true); d.setUint16(o + 2, 0, true); d.setUint16(o + 4, time, true); d.setUint16(o + 6, date, true); d.setUint32(o + 8, c, true); d.setUint32(o + 12, f.blob.size, true); d.setUint32(o + 16, f.blob.size, true); d.setUint16(o + 20, n.length, true); };
      const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); core(h, 6);
      const e = new DataView(new ArrayBuffer(46)); e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); e.setUint16(6, 20, true); core(e, 8); e.setUint32(42, pos, true);
      parts.push(h.buffer, n, f.blob); dir.push(e.buffer, n); pos += 30 + n.length + f.blob.size;
    }
    const size = dir.reduce((s, x) => s + x.byteLength, 0), end = new DataView(new ArrayBuffer(22));
    if (pos + size > MAX) throw new Error('too large');
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, list.length, true); end.setUint16(10, list.length, true); end.setUint32(12, size, true); end.setUint32(16, pos, true);
    return new Blob([...parts, ...dir, end.buffer], { type: 'application/zip' });
  };
})();
