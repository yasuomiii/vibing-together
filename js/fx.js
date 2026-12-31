/* ------------------------------------------------------------------
   Stimmeffekte (reines JS, ohne DOM -> auch in Node testbar)
   Jeder Effekt bekommt ein Float32Array (Mono, Rate sr) und liefert ein Float32Array GLEICHER Länge.
   VDFX.apply(name, x, sr, { targetDb, pitch }) verschiebt die Tonhöhe (Halbtöne vom Regler), rechnet den Effekt, gleicht danach die Lautstärke an und begrenzt weich.
   VDFX.applyPart(…, range) macht dasselbe nur mit einem Teil der Aufnahme.
------------------------------------------------------------------- */
(function (root) {
  'use strict';
  const FX = {};
  const TWO_PI = Math.PI * 2;

  FX.NAMES = ['none', 'low', 'high', 'robot', 'echo', 'phone', 'reverb', 'villain', 'possessed', 'possessed2', 'door', 'thoughts', 'film', 'water', 'radio', 'mega'];
  FX.isName = (n) => FX.NAMES.indexOf(n) >= 0;

  /* ---- Tonhöhe ändern, Länge bleibt: erst WSOLA-Zeitdehnung um r, dann auf Länge N zurücklesen (Tempo r) ---- */
  function stretch(x, r) {
    const N = x.length, W = 1024, Hs = W >> 1, tol = 256, Ha = Hs / r;
    const pad = W + tol;
    const xp = new Float32Array(N + 2 * pad); xp.set(x, pad);
    const M = Math.ceil(N * r);
    const y = new Float32Array(M + 2 * W), nrm = new Float32Array(M + 2 * W);
    const win = new Float32Array(W);
    for (let i = 0; i < W; i++) win[i] = 0.5 - 0.5 * Math.cos((TWO_PI * (i + 0.5)) / W);
    let prev = 0;
    for (let k = 0; k * Hs < M + Hs; k++) {
      const nominal = Math.round(k * Ha);
      let pos = nominal;
      if (k > 0) {
        // Stelle suchen, an der der Anfang des neuen Fensters am besten an die natürliche Fortsetzung des alten passt
        const ref = prev + Hs;
        let best = -Infinity;
        for (let d = -tol; d <= tol; d += 2) {
          const p = nominal + d;
          if (p < -pad + 1 || p + W + pad > N + pad) continue;
          let c = 0;
          for (let i = 0; i < Hs; i += 2) c += xp[pad + ref + i] * xp[pad + p + i];
          if (c > best) { best = c; pos = p; }
        }
      }
      prev = pos;
      const o = k * Hs;
      for (let i = 0; i < W; i++) {
        const a = pad + pos + i;
        if (a < 0 || a >= xp.length) continue;
        const w = win[i];
        y[o + i] += xp[a] * w; nrm[o + i] += w;
      }
    }
    for (let i = 0; i < y.length; i++) if (nrm[i] > 1e-3) y[i] /= nrm[i];
    return y;
  }
  FX.pitch = function (x, semitones) {
    const N = x.length;
    if (!N || !semitones) return Float32Array.from(x);
    const r = Math.pow(2, semitones / 12);
    const s = stretch(x, r);
    const out = new Float32Array(N);
    for (let n = 0; n < N; n++) {
      const t = n * r, i = Math.floor(t), f = t - i;
      const a = i < s.length ? s[i] : 0, b = i + 1 < s.length ? s[i + 1] : 0;
      out[n] = a + (b - a) * f;
    }
    return out;
  };

  /* ---- Roboter: Ringmodulation (55 Hz) mit etwas trockenem Anteil, leichte Verzerrung ---- */
  FX.robot = function (x, sr) {
    const out = new Float32Array(x.length), w = (TWO_PI * 55) / sr;
    for (let i = 0; i < x.length; i++) {
      const v = x[i] * (0.75 * Math.sin(w * i)) + 0.3 * x[i];
      out[i] = Math.tanh(2.2 * v) / 1.2;
    }
    return out;
  };

  /* ---- Biquad (RBJ), Direct Form I ---- */
  function biquad(x, sr, type, fc, q) {
    const w0 = (TWO_PI * fc) / sr, cs = Math.cos(w0), al = Math.sin(w0) / (2 * q);
    let b0, b1, b2;
    if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; } else { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; }
    const a0 = 1 + al, a1 = (-2 * cs) / a0, a2 = (1 - al) / a0;
    b0 /= a0; b1 /= a0; b2 /= a0;
    const y = new Float32Array(x.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
    }
    return y;
  }
  /* Bandpass aus je 2 Filtern (steiler) */
  function band(x, sr, lo, hi) {
    const h = Math.min(hi, sr * 0.45), y = biquad(biquad(x, sr, 'hp', lo, 0.707), sr, 'hp', lo, 0.707);
    return biquad(biquad(y, sr, 'lp', h, 0.707), sr, 'lp', h, 0.707);
  }
  /* ---- Telefon: Bandpass 300–3400 Hz und leichte Sättigung ---- */
  FX.phone = function (x, sr) {
    const y = band(x, sr, 300, 3400);
    for (let i = 0; i < y.length; i++) y[i] = Math.tanh(1.8 * y[i]) / 1.1;
    return y;
  };

  /* Weiches Ausblenden am Ende (verhindert einen Knacks, wenn ein Nachhall abgeschnitten wird) */
  function fadeEnd(y, sr, sec) {
    const n = Math.min(y.length, Math.round(sr * sec));
    for (let i = 0; i < n; i++) { const g = i / n; y[y.length - 1 - i] *= g * g * (3 - 2 * g); }
    return y;
  }

  /* ---- Echo: zwei Wiederholungen (180 ms und 360 ms), Rest nach dem Ende der Aufnahme abgeschnitten ---- */
  FX.echo = function (x, sr) {
    const N = x.length, y = new Float32Array(N), d1 = Math.round(sr * 0.18), d2 = Math.round(sr * 0.36);
    for (let i = 0; i < N; i++) y[i] = x[i] + (i >= d1 ? 0.5 * x[i - d1] : 0) + (i >= d2 ? 0.25 * x[i - d2] : 0);
    return fadeEnd(y, sr, 0.08);
  };

  /* ---- Hall: einfacher Raumhall (4 Kammfilter mit Dämpfung + 2 Allpässe, Schroeder), Nachhall am Ende ausgeblendet ---- */
  FX.reverb = function (x, sr) {
    const N = x.length, wet = new Float32Array(N);
    const combs = [0.0297, 0.0371, 0.0411, 0.0437].map((s) => Math.round(sr * s));
    for (const D of combs) {
      const buf = new Float32Array(D); let p = 0, lp = 0;
      for (let i = 0; i < N; i++) {
        const o = buf[p];
        lp = o * 0.65 + lp * 0.35;                       // Höhen im Nachhall dämpfen
        buf[p] = x[i] + 0.8 * lp;
        wet[i] += o * 0.25;
        if (++p === D) p = 0;
      }
    }
    let y = wet;
    for (const s of [0.0126, 0.0100]) {
      const D = Math.round(sr * s), buf = new Float32Array(D), o2 = new Float32Array(N); let p = 0;
      for (let i = 0; i < N; i++) {
        const b = buf[p], v = y[i] + 0.5 * b;
        buf[p] = v; o2[i] = b - 0.5 * v;
        if (++p === D) p = 0;
      }
      y = o2;
    }
    const out = new Float32Array(N);
    for (let i = 0; i < N; i++) out[i] = 0.7 * x[i] + 1.1 * y[i];
    return fadeEnd(out, sr, 0.08);
  };

  /* Lautstärke-Verlauf (0…): folgt lauten Stellen schnell und fällt in rel Sekunden wieder ab */
  function envelope(x, sr, rel) {
    const e = new Float32Array(x.length), a = Math.exp(-1 / (sr * 0.004)), r = Math.exp(-1 / (sr * rel)); let v = 0;
    for (let i = 0; i < x.length; i++) { const u = Math.abs(x[i]); v = u + (v - u) * (u > v ? a : r); e[i] = v; }
    return e;
  }
  /* Schwankende Verzögerung (Sekunden): lässt die Tonhöhe leiern. mid: Mitte, depth: Ausschlag, hz: Tempo */
  function wobble(x, sr, mid, depth, hz, phase) {
    const y = new Float32Array(x.length), w = (TWO_PI * hz) / sr;
    for (let i = 0; i < x.length; i++) {
      const t = i - sr * (mid + depth * Math.sin(w * i + phase)), k = Math.floor(t), f = t - k;
      if (k >= 0 && k + 1 < x.length) y[i] = x[k] + (x[k + 1] - x[k]) * f;
    }
    return y;
  }
  /* Rauschen, bei jedem Rechnen gleich (sonst klingt dieselbe Aufnahme jedes Mal anders) */
  function noise(n) { const y = new Float32Array(n); let s = 1; for (let i = 0; i < n; i++) { s = (Math.imul(s, 1664525) + 1013904223) | 0; y[i] = s / 2147483648; } return y; }

  const lp = (x, sr, fc, q = 0.707) => biquad(x, sr, 'lp', fc, q), hp = (x, sr, fc, q = 0.707) => biquad(x, sr, 'hp', fc, q);
  /* Spuren mischen: mix([Spur, Lautstärke], …) */
  function mix(...parts) { const y = new Float32Array(parts[0][0].length); for (const [x, g] of parts) for (let i = 0; i < y.length; i++) y[i] += g * x[i]; return y; }
  /* Einzelne Wiederholungen ohne das Original: [[Millisekunden, Lautstärke], …] */
  function taps(x, sr, list) { const y = new Float32Array(x.length); for (const [ms, g] of list) { const d = Math.round((sr * ms) / 1000); for (let i = d; i < y.length; i++) y[i] += g * x[i - d]; } return y; }

  /* ---- Bösewicht: tief und rau, hallt wie in einer Maske; helle Anteile bleiben, damit man alles versteht ---- */
  FX.villain = function (x, sr) {
    const a = FX.pitch(x, -4), w = (TWO_PI * 34) / sr, m = mix([a, 1], [FX.pitch(x, -9), 0.3]), D = Math.round(sr * 0.0031), mask = new Float32Array(x.length);
    for (let i = 0; i < m.length; i++) { m[i] *= 0.8 + 0.2 * Math.sin(w * i); mask[i] = m[i] + (i >= D ? 0.72 * mask[i - D] : 0); }
    const y = mix([m, 0.3], [hp(mask, sr, 140), 0.8], [lp(mask, sr, 220, 1.2), 0.6], [taps(mask, sr, [[23, 0.22], [41, 0.16], [67, 0.1]]), 1], [hp(a, sr, 2000), 0.9]);
    for (let i = 0; i < y.length; i++) y[i] = Math.tanh(1.4 * y[i]);
    return fadeEnd(y, sr, 0.05);
  };
  /* ---- Besessen: die eigene Stimme, darunter leise zwei viel tiefere ---- */
  FX.possessed = function (x, sr) {
    const low = lp(mix([wobble(FX.pitch(x, -9), sr, 0.03, 0.002, 0.8, 0), 1], [wobble(FX.pitch(x, -14), sr, 0.045, 0.003, 0.5, 1), 0.7]), sr, 2600);
    return fadeEnd(mix([x, 1], [low, 0.75], [taps(low, sr, [[90, 0.35], [170, 0.2]]), 1]), sr, 0.05);
  };
  /* ---- Besessen 2: fünf leicht versetzte, leiernde Stimmen, zwei davon höher und tiefer ---- */
  FX.possessed2 = function (x, sr) {
    const out = Float32Array.from(x), up = FX.pitch(x, 4), lo = FX.pitch(x, -5);
    [[x, 0.022, 0.003, 0.9, 0], [x, 0.034, 0.003, 1.3, 2], [up, 0.028, 0.002, 1.1, 1], [lo, 0.04, 0.002, 0.7, 3]].forEach(([s, m, d, hz, ph]) => { const v = wobble(s, sr, m, d, hz, ph); for (let i = 0; i < out.length; i++) out[i] += 0.7 * v[i]; });
    return fadeEnd(out, sr, 0.05);
  };
  /* ---- Hinter der Tür: gedämpft, wie aus dem Nebenzimmer ---- */
  FX.door = function (x, sr) {
    const y = lp(x, sr, 1500, 0.8);
    return fadeEnd(mix([y, 1], [lp(x, sr, 260, 1.1), 0.7], [taps(y, sr, [[11, 0.35], [19, 0.28], [31, 0.2]]), 1], [hp(x, sr, 1500), 0.12]), sr, 0.05);
  };
  /* ---- Gedanken: weich und nah, mit leisem, schwebendem Nachklang ---- */
  FX.thoughts = function (x, sr) {
    const s = hp(x, sr, 260), tail = lp(hp(taps(s, sr, [[110, 0.34], [173, 0.3], [241, 0.26], [317, 0.21], [409, 0.17], [521, 0.13], [643, 0.1]]), sr, 400), sr, 3000);
    return fadeEnd(mix([s, 0.8], [hp(s, sr, 2600), 1], [wobble(s, sr, 0.017, 0.0016, 0.7, 0), 0.55], [wobble(tail, sr, 0.01, 0.003, 0.4, 1), 0.9]), sr, 0.12);
  };
  /* ---- Alter Film: dünn, leicht leiernd, mit Rauschen und Knistern ---- */
  FX.film = function (x, sr) {
    const y = band(wobble(x, sr, 0.012, 0.0022, 0.9, 0), sr, 380, 3000), hiss = band(noise(x.length), sr, 700, 5000);
    let pk = 1e-4; for (let i = 0; i < y.length; i++) pk = Math.max(pk, Math.abs(y[i]));
    let seed = 11, next = 0, click = 0;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 8) / 16777216; };
    for (let i = 0; i < y.length; i++) {
      if (i >= next) { click = (rnd() - 0.5) * 0.55 * rnd(); next = i + Math.round(sr * (0.01 + 0.13 * rnd())); }   // nächster Knackser
      click *= 0.86;
      y[i] = Math.tanh((2.6 * y[i]) / pk) * 0.6 + hiss[i] * 0.03 + (i & 1 ? click : -click);
    }
    return y;
  };
  /* ---- Unter Wasser: dumpf, wabernd, mit Blubbern, solange gesprochen wird ---- */
  FX.water = function (x, sr) {
    const y = biquad(biquad(wobble(x, sr, 0.012, 0.005, 2.2, 0), sr, 'lp', 750, 1.4), sr, 'lp', 900, 0.8), e = envelope(x, sr, 0.25);
    let ph = 0, at = 0, len = 1, f0 = 0, seed = 7;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 8) / 16777216; };
    for (let i = 0; i < y.length; i++) {
      if (i >= at + len) { at = i + Math.round(sr * 0.09 * rnd()); len = Math.round(sr * (0.04 + 0.07 * rnd())); f0 = 250 + 450 * rnd(); ph = 0; }   // nächste Blase, ihr Ton steigt an
      if (i >= at) { const q = (i - at) / len; ph += (TWO_PI * f0 * (1 + q)) / sr; y[i] += 0.3 * e[i] * Math.sin(ph) * Math.sin(Math.PI * q); }
    }
    return y;
  };
  /* ---- Funkgerät: schmales Band, stark verzerrt, mit Rauschen beim Sprechen ---- */
  FX.radio = function (x, sr) {
    const y = band(x, sr, 550, 2400), e = envelope(x, sr, 0.18), nz = band(noise(x.length), sr, 900, 4500);
    let pk = 1e-4; for (let i = 0; i < y.length; i++) pk = Math.max(pk, Math.abs(y[i]));
    for (let i = 0; i < y.length; i++) y[i] = Math.tanh((6 * y[i]) / pk) * 0.4 + nz[i] * Math.min(0.12, e[i]);
    return y;
  };
  /* ---- Megafon: plärrend und verzerrt, mit kurzem Rückschlag ---- */
  FX.mega = function (x, sr) {
    const y = biquad(band(x, sr, 450, 4200), sr, 'lp', 1800, 3), d = Math.round(sr * 0.09);
    let pk = 1e-4; for (let i = 0; i < y.length; i++) pk = Math.max(pk, Math.abs(y[i]));
    for (let i = 0; i < y.length; i++) y[i] = Math.max(-0.5, Math.min(0.5, (3 * y[i]) / pk));
    const out = Float32Array.from(y); for (let i = d; i < out.length; i++) out[i] += 0.3 * y[i - d];
    return fadeEnd(out, sr, 0.05);
  };

  /* Rohen Effekt rechnen (ohne Lautstärke-Angleich). Unbekannt oder none: Kopie. */
  FX.raw = function (name, x, sr) {
    switch (name) {
      case 'low': return FX.pitch(x, -5);
      case 'high': return FX.pitch(x, 5);
      default: return FX.isName(name) && name !== 'none' ? FX[name](x, sr) : Float32Array.from(x);
    }
  };

  /* Effekt + Lautstärke wieder auf das Ziel bringen (VDA.normalize: Pegel angleichen, Spitzen weich begrenzen).
     Liefert immer ein Array gleicher Länge wie x. */
  FX.apply = function (name, x, sr, opt) {
    const pitch = (opt && opt.pitch) || 0;
    if (!x || !x.length || !FX.isName(name) || (name === 'none' && !pitch)) return x;
    let y = FX.raw(name, pitch ? FX.pitch(x, pitch) : x, sr);
    const A = root.VDA;
    if (A && A.normalize) {
      try { const n = A.normalize(y, sr, { targetDb: opt && opt.targetDb }); if (!n.silent && n.data.length === y.length) y = n.data; } catch (e) { /* roh behalten */ }
    }
    for (let i = 0; i < y.length; i++) if (!Number.isFinite(y[i])) y[i] = 0;   // NaN/Inf unschädlich machen
    return y;
  };

  /* Effekt nur auf einen Teil der Aufnahme (range = [Anfang, Ende] in Sekunden). Die Kanten blenden 20 ms weich über, Echo und Hall dürfen
     bis zu 0,7 s nachklingen. Die Lautstärke bleibt die der Stelle: Ein Flüstern wird nicht so laut wie der Rest. */
  FX.applyPart = function (name, x, sr, opt, range) {
    const s = Math.max(0, Math.round(range[0] * sr)), e = Math.min(x.length, Math.round(range[1] * sr)), f = Math.round(sr * 0.02);
    if (e - s < 2 * f) return x;
    const end = Math.min(x.length, e + (name === 'film' ? 0 : Math.round(sr * 0.7)));   // der alte Film rauscht auch ohne Stimme: kein Nachklang
    const edge = (i) => Math.min(1, (i - s) / f, (e - i) / f), part = new Float32Array(end - s), out = Float32Array.from(x);
    for (let i = s; i < e; i++) { part[i - s] = x[i] * edge(i); out[i] -= part[i - s]; }
    const lv = root.VDA.normalize(part.slice(0, e - s), sr), wet = FX.apply(name, part, sr, Object.assign({}, opt, { targetDb: lv.silent ? opt.targetDb : Math.min(opt.targetDb, lv.levelDb) }));
    for (let i = s; i < end; i++) out[i] += wet[i - s] * Math.min(1, (i - s) / f, (end - i) / f);
    return out;
  };

  root.VDFX = FX;
  if (typeof module !== 'undefined' && module.exports) module.exports = FX;
})(typeof window !== 'undefined' ? window : globalThis);
