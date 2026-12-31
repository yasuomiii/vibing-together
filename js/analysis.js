/* ------------------------------------------------------------------
   Signalanalyse (reines JS, ohne DOM -> auch in Node testbar)
   - Normalisierung (Lautstärke-Angleich)
   - Sprachanfang erkennen (speechSpan) und Take verschieben (autoSync, syncParts)
------------------------------------------------------------------- */
(function (root) {
  'use strict';
  const A = {};
  const TWO_PI = Math.PI * 2;

  A.SR = 24000; // Übertragungs- und Analyse-Samplerate

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const log10 = Math.log10 || ((v) => Math.log(v) / Math.LN10);

  /* Hochpass 1. Ordnung (entfernt Gleichanteil & Brummen) */
  A.highpass = function (x, sr, fc) {
    const y = new Float32Array(x.length);
    const rc = 1 / (TWO_PI * (fc || 80));
    const dt = 1 / sr;
    const a = rc / (rc + dt);
    let py = 0, px = x.length ? x[0] : 0;
    for (let i = 0; i < x.length; i++) {
      const v = a * (py + x[i] - px);
      y[i] = v; py = v; px = x[i];
    }
    return y;
  };

  A.percentile = function (arr, p) {
    if (!arr.length) return 0;
    const s = Array.prototype.slice.call(arr).sort((a, b) => a - b);
    return s[clamp(Math.floor(p * (s.length - 1)), 0, s.length - 1)];
  };

  /* RMS in dB pro Frame (hopN Samples, Fenster = 1.5 * hop) */
  A.envDb = function (x, hopN) {
    const win = Math.round(hopN * 1.5);
    const n = Math.max(0, Math.floor(x.length / hopN));
    const out = new Float32Array(n);
    for (let f = 0; f < n; f++) {
      const s = f * hopN, e = Math.min(x.length, s + win);
      let sum = 0;
      for (let i = s; i < e; i++) sum += x[i] * x[i];
      const rms = Math.sqrt(sum / Math.max(1, e - s));
      out[f] = 20 * log10(rms + 1e-9);
    }
    return out;
  };

  /* Lautstärke-Normalisierung: misst den Pegel nur auf "aktiven" Frames
     (Sprache), hebt leise Stimmen an, begrenzt Spitzen weich. */
  A.normalize = function (x, sr, opt) {
    const o = Object.assign({ targetDb: -20, peakDb: -1.5, maxGainDb: 40, minGainDb: -24 }, opt);
    const y = A.highpass(x, sr, 80);
    const hopN = Math.round(sr * 0.02);
    const db = A.envDb(y, hopN);
    if (db.length < 3) return { data: y, gainDb: 0, levelDb: -120, silent: true, noiseDb: -120 };
    const noise = A.percentile(db, 0.2);
    const maxDb = A.percentile(db, 0.98);
    const thr = Math.min(maxDb - 3, Math.max(noise + 8, maxDb - 35, -62));
    let pow = 0, cnt = 0;
    for (let i = 0; i < db.length; i++) if (db[i] > thr) { pow += Math.pow(10, db[i] / 10); cnt++; }
    const silent = cnt < 3 || maxDb < -58 || (maxDb - noise < 8 && maxDb < -38);   // laut und gleichmäßig ist kein Rauschen, sondern z. B. ein langer Schrei
    if (silent) return { data: y, gainDb: 0, levelDb: maxDb, silent: true, noiseDb: noise };
    const level = 10 * log10(pow / cnt);
    const gainDb = clamp(o.targetDb - level, o.minGainDb, o.maxGainDb);
    const g = Math.pow(10, gainDb / 20);
    const lim = Math.pow(10, o.peakDb / 20), knee = lim * 0.7, span = lim - knee;
    for (let i = 0; i < y.length; i++) {
      let v = y[i] * g;
      const a = Math.abs(v);
      if (a > knee) v = Math.sign(v) * (knee + span * Math.tanh((a - knee) / span));
      y[i] = v;
    }
    return { data: y, gainDb, levelDb: level, silent: false, noiseDb: noise };
  };

  /* Energie in 10-ms-Schritten und Schwelle für Sprache, oder null, wenn sich Sprache nicht sicher vom Rauschen trennen lässt.
     Schwelle = Rauschpegel (Median der leisesten 20 % der Fenster) + Abstand, aber auch höchstens 32 dB unter der Spitze. */
  const HOP = 0.01, MIN_RUN = 6;   // MIN_RUN: erst ab 60 ms am Stück zählt es als Sprache (ein Klacken oder Atmen reicht nicht)
  function levels(x, sr) {
    const hop = Math.max(1, Math.round(sr * HOP));
    const db = A.envDb(A.highpass(x, sr, 80), hop);
    const n = db.length;
    if (n < 10) return null;
    const sorted = Array.prototype.slice.call(db).sort((p, q) => p - q);
    // Reine digitale Stille (Nullen) würde den Rauschpegel auf -180 dB drücken: nach unten bei -90 dB begrenzen
    const noise = Math.max(-90, sorted[Math.floor(Math.min(n - 1, n * 0.1))]);     // Median der leisesten 20 %
    const peak = sorted[Math.min(n - 1, Math.floor(0.98 * (n - 1)))];
    if (peak < -55 || peak - noise < 12) return null;
    // Liegt die Spitze nur knapp über dem Rauschen, entscheidet das Rauschen; ist der Rauschwert hoch (kaum Stille im Take), begrenzt die Spitze die Schwelle
    const thr = Math.max(Math.min(noise + 10, peak - 20), peak - 32, -62, noise + 6);
    return { db, n, thr, soft: Math.max(Math.min(noise + 6, thr - 3), thr - 18), sec: (f) => (f * hop) / sr };
  }
  /* Leise Wortanfänge (Konsonanten) liegen unter der Schwelle: nach vorn ausdehnen, solange es deutlich lauter ist als Rauschen */
  const softStart = (l, start, min) => { for (let k = 0; k < 12 && start > min && l.db[start - 1] > l.soft; k++) start--; return start; };

  /* Sprachbeginn und -ende in einer Aufnahme (Sekunden) oder null, wenn nichts sicher erkannt wird.
     Beginnt es schon im allerersten Fenster, ist der Anfang unbekannt -> null. */
  A.speechSpan = function (x, sr) {
    const l = levels(x, sr); if (!l) return null;
    let start = -1, end = -1, run = 0;
    for (let i = 0; i <= l.n; i++) {
      if (i < l.n && l.db[i] > l.thr) { run++; continue; }
      if (run >= MIN_RUN) { if (start < 0) start = i - run; end = i; }
      else if (run >= 3 && start >= 0) end = i;
      run = 0;
    }
    if (start <= 0) return null;                                       // nicht gefunden oder schon im ersten Fenster
    return { start: l.sec(softStart(l, start, 1)), end: l.sec(end) };
  };

  /* Alle gesprochenen Stücke zwischen den Pausen (Sekunden). Lücken unter 0,15 s gehören zum Satz (z. B. vor einem p oder t). */
  A.phrases = function (x, sr) {
    const l = levels(x, sr), out = []; if (!l) return out;
    let run = 0, last = 0;
    for (let i = 0; i <= l.n; i++) {
      if (i < l.n && l.db[i] > l.thr) { run++; continue; }
      if (run >= MIN_RUN) { out.push({ start: l.sec(softStart(l, i - run, last)), end: l.sec(i) }); last = i; }
      run = 0;
    }
    return joinGaps(out, 0.15);
  };
  const joinGaps = (list, gap) => list.reduce((r, p) => { const q = r[r.length - 1]; if (q && p.start - q.end < gap) q.end = p.end; else r.push({ start: p.start, end: p.end }); return r; }, []);

  /* Auto-Sync: verschiebt ein Take (Zeitachse beginnt bei lead Sekunden Stille, dann die Aufnahme) so, dass der
     Sprachanfang bei target Sekunden liegt. Länge bleibt gleich. Verschiebt höchstens maxShift Sekunden und nie so,
     dass Sprache abgeschnitten wird (nach vorne nur um die Stille davor, nach hinten nur bis zum Ende der Sprache).
     Liefert { data, shift (s, positiv = später), onset (s) }; ohne sichere Erkennung bleibt shift 0. */
  A.autoSync = function (base, sr, o) {
    const opt = Object.assign({ lead: 0, target: 0, maxShift: 0.5, margin: 0.06, minShift: 0.015 }, o);
    const none = { data: base, shift: 0, onset: null };
    const pad = Math.min(base.length, Math.round(opt.lead * sr));
    const span = A.speechSpan(base.subarray(pad), sr);
    if (!span) return none;
    const onset = opt.lead + span.start, end = opt.lead + span.end, total = base.length / sr;
    let d = opt.target - onset;
    if (Math.abs(d) > opt.maxShift) return Object.assign({}, none, { onset });
    if (d < 0) d = -Math.min(-d, Math.max(0, onset - opt.margin));
    else d = Math.min(d, Math.max(0, total - end - opt.margin));
    if (Math.abs(d) < opt.minShift) return Object.assign({}, none, { onset });
    const k = Math.round(d * sr), out = new Float32Array(base.length);
    if (k > 0) out.set(base.subarray(0, base.length - k), k); else out.set(base.subarray(-k), 0);
    return { data: out, shift: k / sr, onset };
  };

  /* Auto-Sync Satz für Satz: Die Aufnahme wird in ihren Sprechpausen geteilt, und jedes Stück rückt an die Stelle, an der es im Original
     beginnt (ref: gesprochene Stücke des Originals auf der Zeitachse des Takes). Geschnitten wird nur in Pausen, das Tempo bleibt gleich.
     null = Stücke und Original passen nicht sicher zusammen, oder es reicht, die ganze Aufnahme zu verschieben (A.autoSync).
     Liefert sonst { data, shift (erstes Stück), parts (Zahl der verschobenen Stücke) } */
  A.syncParts = function (base, sr, o) {
    const lead = o.lead || 0, ref = o.ref || []; if (ref.length < 2) return null;
    const total = base.length / sr, own = A.phrases(base.subarray(Math.min(base.length, Math.round(lead * sr))), sr).map((p) => ({ start: lead + p.start, end: lead + p.end }));
    if (own.length < 2) return null;
    // Nicht jeder macht gleich viele Pausen: die feinste Teilung nehmen, bei der es auf beiden Seiten gleich viele Stücke sind und jedes Paar zusammenpasst
    const GAPS = [0.2, 0.25, 0.3, 0.4, 0.5, 0.7]; let best = null;
    for (const g of GAPS) for (const h of GAPS) {
      const a = joinGaps(own, g), b = joinGaps(ref, h); if (a.length !== b.length || a.length < 2 || (best && a.length < best.a.length)) continue;
      let cost = 0;
      const fits = a.every((p, i) => { const q = b[i], r = (p.end - p.start) / (q.end - q.start), d = Math.abs(q.start - p.start); cost += Math.abs(Math.log(r)) + d; return r > 0.4 && r < 2.5 && d <= (i ? 0.9 : 0.5); });
      cost /= a.length;
      if (fits && (!best || a.length > best.a.length || cost < best.cost)) best = { a, b, cost };
    }
    if (!best) return null;
    const { a, b } = best, d = [];
    a.forEach((p, i) => {
      let x = b[i].start - p.start; if (Math.abs(x) < (i ? 0.08 : 0.015)) x = 0;                 // was passt, bleibt
      if (i && Math.abs(x - d[i - 1]) < 0.08) x = d[i - 1];                                      // kaum anders als davor: zusammen lassen
      d.push(Math.max(x, i ? a[i - 1].end + d[i - 1] + 0.1 - p.start : Math.min(0, 0.06 - p.start)));   // nie in den Satz davor hinein
    });
    for (let i = a.length - 1, lim = Math.max(total - 0.06, a[i].end); i >= 0; i--) { d[i] = Math.min(d[i], lim - a[i].end); lim = a[i].start + d[i] - 0.1; }   // und nicht über das Ende hinaus
    if (a[0].start + d[0] < 0) return null;
    const groups = []; a.forEach((p, i) => { const g = groups[groups.length - 1]; if (g && Math.abs(g.d - d[i]) < 1e-6) g.n++; else groups.push({ from: i ? (a[i - 1].end + p.start) / 2 : 0, d: d[i], n: 1 }); });
    if (groups.length < 2) return null;
    const out = new Float32Array(base.length), fade = Math.round(sr * 0.015);
    groups.forEach((g, k) => {
      const s = Math.round(g.from * sr), e = k + 1 < groups.length ? Math.round(groups[k + 1].from * sr) : base.length, m = Math.round(g.d * sr);
      for (let i = Math.max(s, -m); i < e && i + m < out.length; i++) out[i + m] += base[i] * (k && i - s < fade ? (i - s) / fade : 1) * (k + 1 < groups.length && e - i < fade ? (e - i) / fade : 1);
    });
    return { data: out, shift: d[0], parts: groups.reduce((s, g) => s + (g.d ? g.n : 0), 0) };
  };

  /* Kante einer Auswahl auf die leiseste Stelle in der Nähe (60 ms) legen: Dort fällt ein Schnitt am wenigsten auf */
  const quietAt = (x, sr, t) => {
    const w = Math.round(sr * 0.01), r = 6, c = Math.round(t * sr); let best = c, min = Infinity;
    for (let k = -r; k <= r; k++) { const s = c + k * w; if (s < 0 || s + w > x.length) continue; let e = 0; for (let i = s; i < s + w; i++) e += x[i] * x[i]; e *= 1 + Math.abs(k) * 0.05; if (e < min) { min = e; best = s + (w >> 1); } }
    return t <= 0 ? 0 : t >= x.length / sr ? x.length : best;
  };
  /* Stück [s, e) von x an die Stelle at in out mischen, an beiden Enden 10 ms weich */
  const addPiece = (out, x, s, e, at, sr) => {
    const f = Math.min(Math.round(sr * 0.01), (e - s) >> 1);
    for (let i = Math.max(s, s - at); i < e && at + i - s < out.length; i++) out[at + i - s] += x[i] * (s > 0 || at > 0 ? Math.min(1, (i - s) / f) : 1) * (e < x.length ? Math.min(1, (e - i) / f) : 1);
  };
  /* Stelle [von, bis] (Sekunden) stumm schalten, die Länge bleibt */
  A.cutPart = function (x, sr, sel) {
    const s = quietAt(x, sr, sel[0]), e = quietAt(x, sr, sel[1]), out = new Float32Array(x.length);
    if (s > 0) addPiece(out, x, 0, s, 0, sr);
    if (e < x.length) addPiece(out, x, e, x.length, e, sr);
    return out;
  };
  /* Stelle [von, bis] durch neu Gesprochenes ersetzen. neu liegt auf derselben Zeitachse und beginnt bei at Sekunden (etwas vor der Stelle, endet etwas danach).
     Das neue Wort rückt an den Anfang des alten. Ist es länger, rückt der Rest des Satzes bis zur nächsten Pause ein wenig nach hinten (höchstens 0,6 s).
     Lässt sich Anfang oder Ende des neuen Worts nicht erkennen (z. B. den ganzen Satz mitgesprochen), wird genau die Stelle ausgetauscht. */
  A.patchPart = function (x, sr, sel, neu, at) {
    const out = A.cutPart(x, sr, sel), s = quietAt(x, sr, sel[0]), e = quietAt(x, sr, sel[1]), N = x.length;
    const span = A.speechSpan(neu, sr);
    if (!span || span.end > neu.length / sr - 0.04) {
      const o = Math.round(at * sr), from = Math.max(0, s - o); addPiece(out, neu, from, Math.min(neu.length, e - o), o + from, sr);
      return out;
    }
    const ps = A.phrases(x, sr), old = ps.find((p) => p.end * sr > s && p.start * sr < e);
    const n0 = Math.max(0, Math.round((span.start - 0.03) * sr)), n1 = Math.min(neu.length, Math.round((span.end + 0.06) * sr)), len = n1 - n0;
    let to = Math.max(s, old ? Math.round((old.start - 0.03) * sr) : s);
    to = Math.max(s, Math.min(to, e - len));                             // länger als das alte: erst den Platz davor nutzen
    // Was danach noch gesprochen wird, macht Platz: alles bis zu einer Pause, die groß genug ist
    const next = ps.filter((p) => p.end * sr > e + sr * 0.03), first = next[0];
    let d = first ? to + len - Math.max(e, Math.round((first.start - 0.03) * sr)) : 0;
    if (d > sr * 0.02) {
      const ends = next.map((p) => Math.min(N, Math.round((p.end + 0.05) * sr)));
      const room = next.map((p, i) => Math.max(0, i + 1 < next.length ? Math.round(next[i + 1].start * sr) - ends[i] : N - ends[i]));
      d = Math.min(d, Math.round(sr * 0.6));
      let k = room.findIndex((r) => r >= d); if (k < 0) k = room.indexOf(Math.max(...room));   // nirgends genug Platz: die größte Pause
      const last = ends[k]; d = Math.min(d, room[k]);
      out.fill(0, e); addPiece(out, x, e, last, e + d, sr); if (last < N) addPiece(out, x, last, N, last, sr);
      addPiece(out, neu, n0, Math.min(n1, n0 + Math.max(0, Math.max(e, Math.round((first.start - 0.03) * sr)) + d + Math.round(sr * 0.01) - to)), to, sr);
    } else addPiece(out, neu, n0, n1, to, sr);
    return out;
  };

  root.VDA = A;
  if (typeof module !== 'undefined' && module.exports) module.exports = A;
})(typeof window !== 'undefined' ? window : globalThis);
