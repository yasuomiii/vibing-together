/* Rauschunterdrückung (RNNoise): Einstellung gilt pro Gerät, standardmäßig an. Schalter in Lobby und Spielkopf.
   Das Mikro wird immer unverändert aufgenommen; gefiltert wird erst danach (clean). Live gefiltert hatten Aufnahmen Lücken: Der
   Filter hielt leise Silben für Geräusch und überlastete schwache Computer. */
(function () {
  const VD = (window.VD = window.VD || {});
  const h = VD.h;
  const D = (VD.Denoise = new VD.Emitter());
  D.mics = new Set();
  D.enabled = VD.store.get('denoise', true) !== false;

  /* RNNoise: 48 kHz, Blöcke zu 480 Werten (10 ms). Exporte: c Speicher, d Start, f anlegen, h freigeben, g malloc, i free, j rechnen */
  const FRAME = 480; let core = null, ok = false;
  D.load = () => core || (core = (async () => {
    const r = await fetch('vendor/rnnoise/rnnoise.wasm'); if (!r.ok) throw new Error('wasm ' + r.status);
    const c = { x: null }, mem = () => c.x.c;
    const { instance } = await WebAssembly.instantiate(await r.arrayBuffer(), { a: { a: (n) => { try { mem().grow(Math.ceil((n - mem().buffer.byteLength) / 65536)); return 1; } catch { return 0; } }, b: (d, s, n) => { new Uint8Array(mem().buffer).copyWithin(d, s, s + n); } } });
    c.x = instance.exports; c.x.d(); ok = true; D.emit('change'); return c;
  })().catch((e) => { core = null; ok = false; console.warn('Rauschunterdrückung nicht verfügbar', e); return null; }));

  /* Filtert eine fertige Aufnahme (Float32Array, 48 kHz) und lässt etwas Original stehen: beim Sprechen mehr (so bleiben leise Silben,
     Atmer und Flüstern erhalten), in Pausen fast nichts. Geht etwas schief, kommt der Ton unverändert zurück. */
  D.clean = async (x) => {
    const c = await D.load(); if (!c || !x.length) return x;
    const e = c.x, st = e.f(), ptr = e.g(FRAME * 4); if (!st || !ptr) return x;
    const n = Math.ceil(x.length / FRAME), wet = new Float32Array((n + 1) * FRAME), vad = new Float32Array(n + 2); let t = performance.now();
    try {
      // RNNoise liefert einen Block später und braucht einen Moment zum Einhören: denselben Anfang vorab einmal durchlaufen lassen
      const warm = Math.min(n, 40);
      for (let k = -warm; k <= n; k++) {
        const g = new Float32Array(e.c.buffer, ptr, FRAME), from = (k < 0 ? -k - 1 : k) * FRAME;
        for (let i = 0; i < FRAME; i++) g[i] = (x[from + i] || 0) * 32768;
        const v = e.j(st, ptr, ptr); if (k < 0) continue;
        const o = new Float32Array(e.c.buffer, ptr, FRAME); vad[k] = v;
        if (k > 0) for (let i = 0, q = (k - 1) * FRAME; i < FRAME; i++) wet[q + i] = o[i] / 32768;
        if (performance.now() - t > 30) { await VD.sleep(0); t = performance.now(); }
      }
    } finally { e.h(st); e.i(ptr); }
    // Sprachanteil: 120 ms voraus und 250 ms nachlaufend, damit Wortanfänge und -enden nicht angeschnitten werden
    // Was deutlich lauter ist als die Umgebung, zählt mit: Geflüstertes, Gezischtes und Geräusche mit dem Mund erkennt RNNoise nicht als Sprache.
    const lv = new Float32Array(n); for (let k = 0; k < n; k++) { let e2 = 1e-10; for (let i = k * FRAME, z = Math.min(x.length, i + FRAME); i < z; i++) e2 += x[i] * x[i]; lv[k] = 10 * Math.log10(e2 / FRAME); }
    const floor = VD.clamp(lv.slice().sort()[Math.floor(n * 0.1)], -75, -45);   // höchstens -45 dB: Ein langer Schrei ohne Pause ist kein Umgebungsgeräusch
    for (let k = 0; k < n; k++) vad[k] = Math.max(Math.min(1, vad[k] * 1.4), Math.min(1, (lv[k] - floor - 6) / 8));
    const out = new Float32Array(x.length); let m = 0.06;
    for (let k = 0; k < n; k++) {
      let s = 0; for (let j = Math.max(0, k - 25); j <= Math.min(n, k + 12); j++) if (vad[j] > s) s = vad[j];
      const to = 0.06 + 0.34 * s, from = m; m += (to - m) * 0.35;
      for (let i = 0, q = k * FRAME; i < FRAME && q < x.length; i++, q++) { const a = from + ((m - from) * i) / FRAME; out[q] = x[q] * a + wet[q] * (1 - a); }
    }
    return out;
  };

  D.ready = () => ok && D.mics.size > 0;
  D.busy = () => Array.from(D.mics).some((m) => m.busy);
  D.attach = (m) => { D.mics.add(m); D.load(); D.emit('change'); };
  D.detach = (m) => { D.mics.delete(m); D.emit('change'); };

  D.toggle = () => {
    if (!D.ready()) { VD.toast(VD.t('Rauschunterdrückung ist in diesem Browser nicht verfügbar.'), 'warn'); return; }
    if (D.busy()) { VD.toast(VD.t('Während der Aufnahme lässt sich der Filter nicht umschalten.')); return; }
    D.enabled = !D.enabled; VD.store.set('denoise', D.enabled);
    D.emit('change');
  };

  const state = () => D.ready() && D.enabled;
  const title = () => (!D.ready() ? VD.t('Rauschunterdrückung nicht verfügbar') : D.enabled ? VD.t('Hintergrundgeräusche filtern: an') : VD.t('Hintergrundgeräusche filtern: aus'));

  /* Schalter mit Beschriftung (Lobby) */
  D.switchEl = () => {
    const b = h('button', { class: 'dn-switch', type: 'button', role: 'switch', onclick: () => { D.toggle(); VD.sfx && VD.sfx.play('tap'); } }, h('i'), h('span', { text: VD.t('Hintergrundgeräusche filtern') }));
    const sync = () => { b.setAttribute('aria-checked', String(state())); b.classList.toggle('on', state()); b.classList.toggle('na', !D.ready()); b.title = title(); };
    const f = () => { if (!b.isConnected && b._seen) { D.off('change', f); return; } b._seen = b._seen || b.isConnected; sync(); };
    D.on('change', f); sync();
    return b;
  };
  /* Kleiner Knopf für Kopfzeilen */
  D.iconEl = () => {
    const b = h('button', { class: 'icon-btn dn-icon', type: 'button', 'aria-label': VD.t('Hintergrundgeräusche filtern'), onclick: () => D.toggle() }, '≋');
    const sync = () => { b.classList.toggle('off', !state()); b.title = title(); b.setAttribute('aria-pressed', String(state())); };
    const f = () => { if (!b.isConnected && b._seen) { D.off('change', f); return; } b._seen = b._seen || b.isConnected; sync(); };
    D.on('change', f); sync();
    return b;
  };
})();
