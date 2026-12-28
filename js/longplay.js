/* Lange Szenen (ab config.js game.longSec, z. B. ein ganzer Film): Ton wird erst beim Abspielen Stück für Stück gerechnet.
   - VD.MixSource   Tonspur aus Hintergrund + einzelnen Stücken (Aufnahmen oder Originalzeilen); read(von, anzahl)
   - VD.ScenePlayer dasselbe für kurze Szenen (fertiger Ton im Speicher, gemeinsamer Start auf allen Geräten)
   - VD.LongPlayer  Video und MixSource gemeinsam abspielen, anhalten und springen */
(function () {
  const VD = (window.VD = window.VD || {});

  /* o: { length (Samples), sr, back: { read, sampleRate } | null, backGain, segs: [{ at, n, load() -> Promise<Float32Array> }] } */
  VD.MixSource = class {
    constructor(o) {
      Object.assign(this, o); this.duration = this.length / this.sr;
      this.segs = o.segs.slice().sort((a, b) => a.at - b.at); this.longest = this.segs.reduce((m, s) => Math.max(m, s.n), 0);
      this.cache = new Map();
    }
    _data(s) {
      let p = this.cache.get(s);
      if (p) { this.cache.delete(s); this.cache.set(s, p); return p; }
      p = Promise.resolve().then(s.load).catch((e) => { console.warn('Tonstück fehlt', e); return null; });
      this.cache.set(s, p); if (this.cache.size > 40) this.cache.delete(this.cache.keys().next().value);
      return p;
    }
    async read(from, n) {
      n = Math.max(0, Math.min(n, this.length - from));
      const out = this.back ? await this.back.read(from, n) : new Float32Array(n), g = this.back ? this.backGain : 0;
      for (let i = 0; i < n; i++) out[i] *= g;
      let lo = 0, hi = this.segs.length; const min = from - this.longest;
      while (lo < hi) { const m = (lo + hi) >> 1; if (this.segs[m].at < min) lo = m + 1; else hi = m; }
      const hit = []; for (let k = lo; k < this.segs.length && this.segs[k].at < from + n; k++) if (this.segs[k].at + this.segs[k].n > from) hit.push(this.segs[k]);
      const data = await Promise.all(hit.map((s) => this._data(s)));
      hit.forEach((s, k) => { const d = data[k]; if (!d) return; const a = Math.max(0, from - s.at), z = Math.min(d.length, from + n - s.at), o = s.at - from; for (let i = a; i < z; i++) out[o + i] += d[i]; });
      for (let i = 0; i < n; i++) { const v = out[i], a = v < 0 ? -v : v; if (a > 0.7) out[i] = (v < 0 ? -1 : 1) * (0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25)); }   // Spitzen weich begrenzen
      return out;
    }
  };
  VD.MixSource.of = (f32, sr) => ({ length: f32.length, sr, duration: f32.length / sr, read: async (from, n) => f32.slice(from, Math.min(f32.length, from + n)) });

  /* Spielt eine Quelle ab Position pos (Sekunden) zum Zeitpunkt at (Uhr des AudioContext). first: schon gelesener Anfang */
  const CHUNK = 4, AHEAD = 14;
  function stream(src, pos, at, first, dest, onEnd) {
    const ctx = VD.audio.ctx, nodes = new Set(); let alive = true, timer = 0, p = Math.round(pos * src.sr), t = Math.ceil(at * ctx.sampleRate) / ctx.sampleRate;
    const t0 = t;
    const add = (x) => {
      if (!x.length) return;
      let when = t, off = 0; const now = ctx.currentTime + 0.01, d = x.length / src.sr;
      t += d; p += x.length;
      if (when < now) { off = now - when; when = now; if (off >= d) return; }     // Lesen kam zu spät: Anfang weglassen, Gleichlauf halten
      const n = ctx.createBufferSource(); n.buffer = VD.audio.fromFloat(x, src.sr); n.connect(dest); n.onended = () => { nodes.delete(n); n.disconnect(); }; nodes.add(n); n.start(when, off);
    };
    add(first);
    const loop = async () => {
      try {
        while (alive && p < src.length && t < ctx.currentTime + AHEAD) { const x = await src.read(p, CHUNK * src.sr); if (!alive) return; if (!x.length) { p = src.length; break; } add(x); }
      } catch (e) { console.warn('Ton lesen', e); }
      if (!alive) return;
      if (p >= src.length && ctx.currentTime >= t) { alive = false; onEnd(); return; }
      timer = setTimeout(loop, 500);
    };
    loop();
    return { time: () => pos + Math.max(0, ctx.currentTime - t0), stop() { alive = false; clearTimeout(timer); nodes.forEach((n) => { try { n.stop(); n.disconnect(); } catch { /* ignore */ } }); nodes.clear(); } };
  }

  /* o: { video (VD.Video-Element oder null), src (MixSource), gain, dest, onChange(), onEnd() } */
  VD.LongPlayer = class {
    constructor(o) { this.o = o; this.src = o.src; this.dur = o.src.duration; this.at = 0; this.playing = false; this.loading = false; this.token = 0; this.s = null; this.shown = false; }
    get pos() { return this.s ? Math.min(this.dur, this.s.time()) : this.at; }
    _change() { if (this.o.onChange) this.o.onChange(); }
    _halt() { this.token++; clearInterval(this.iv); if (this.s) { this.s.stop(); this.s = null; } const v = this.o.video; if (v) { try { v.pause(); if (!v.isOgv) v.playbackRate = 1; } catch { /* ignore */ } } }
    async play(from) {
      this.at = from != null ? VD.clamp(from, 0, this.dur) : this.pos; if (this.at > this.dur - 0.1) this.at = 0;
      this._halt(); const my = this.token, v = this.o.video, sr = this.src.sr;
      this.playing = true; this.loading = true; this._change();
      const ctx = await VD.audio.ensure();
      if (!this.gain) { this.gain = ctx.createGain(); this.gain.connect(this.o.dest || ctx.destination); } this.gain.gain.value = this.o.gain == null ? 0.95 : this.o.gain;
      const base = Math.floor(this.at * sr), head = this.src.read(base, 8 * sr);
      if (v) { try { await VD.Video.seek(v, this.at, 8000); if (my !== this.token) return; await v.play(); const w = performance.now(); while (performance.now() - w < 2500 && v.currentTime < this.at + 0.03 && !v.ended) await VD.sleep(15); } catch (e) { console.warn('Video startet nicht', e); } }
      const x = await head; if (my !== this.token) return;
      const lat = ctx.outputLatency || 0, live = v && !v.ended && v.currentTime >= this.at && v.currentTime < this.at + 6;   // Ton dort einsetzen, wo das Bild gerade ist
      const p = Math.min(this.dur - 0.05, live ? v.currentTime + 0.1 + lat : this.at), k = Math.max(0, Math.min(x.length, Math.round(p * sr) - base));
      this.s = stream(this.src, p, ctx.currentTime + 0.1, x.subarray(k), this.gain, () => { if (my !== this.token) return; this._halt(); this.at = this.dur; this.playing = false; this._change(); if (this.o.onEnd) this.o.onEnd(); });
      this.loading = false; this._change();
      if (v) this.iv = setInterval(() => {
        if (!this.s || v.seeking) return;
        const want = this.s.time() - lat; if (ctx.state !== 'running') return;
        if (v.ended || (v.duration > 0 && want > v.duration - 0.2)) return;             // Bild ist kürzer als der Ton
        if (v.paused) { const q = v.play(); if (q && q.catch) q.catch(() => {}); }
        const d = v.currentTime - want;
        if (Math.abs(d) > (v.isOgv ? 0.15 : 0.6)) { try { v.currentTime = want + 0.15; } catch { /* ignore */ } } else if (!v.isOgv) v.playbackRate = Math.abs(d) < 0.03 ? 1 : d > 0 ? 0.95 : 1.05;   // unhörbar nachziehen (das Video ist stumm)
      }, 400);
    }
    pause() { this.at = this.pos; this._halt(); this.playing = false; this.loading = false; this._change(); }
    toggle() { if (this.playing) this.pause(); else this.play(); }
    async seek(t) { t = VD.clamp(t, 0, this.dur); if (this.playing) return this.play(t); this.at = t; this._change(); if (this.o.video) await VD.Video.seek(this.o.video, t, 8000); }
    setGain(g) { this.o.gain = g; if (this.gain) this.gain.gain.value = g; }
    destroy() { this._halt(); this.playing = false; if (this.gain) { this.gain.disconnect(); this.gain = null; } this.o.onChange = this.o.onEnd = null; }
  };

  /* Kurze Szene: gleiche Bedienung wie LongPlayer, der Ton liegt aber fertig im Speicher.
     o: { video, buf (AudioBuffer), onChange(), onEnd() }. play(von, inMs): inMs = gemeinsamer Start auf allen Geräten in so vielen Millisekunden */
  VD.ScenePlayer = class {
    constructor(o) { this.o = o; this.dur = o.buf.duration; this.at = 0; this.base = 0; this.playing = false; this.token = 0; this.h = null; this.sync = null; }
    get pos() { return this.playing && this.h ? Math.min(this.dur, this.base + this.h.elapsed()) : this.at; }
    _change() { if (this.o.onChange) this.o.onChange(); }
    _halt() { this.token++; if (this.sync) { this.sync.stop(); this.sync = null; } if (this.h) { this.h.stop(); this.h = null; } if (this.o.video) { try { this.o.video.pause(); } catch { /* ignore */ } } }
    async play(from, inMs) {
      let at = VD.clamp(from != null ? from : this.pos, 0, this.dur); if (at > this.dur - 0.1) at = 0;
      this._halt(); const my = this.token, v = this.o.video, alive = () => my === this.token; this.at = at; this.playing = true; this._change();
      const make = (off, delay) => { const o = Math.min(at + off, this.dur - 0.01); this.base = o; return (this.h = VD.audio.play(this.o.buf, { gain: 0.95, delay, offset: o })); };
      if (v) {
        try { const s = await VD.Video.syncPlay(v, at, make, inMs != null ? { inMs, alive } : { alive }); if (!alive()) { if (s) s.stop(); return; } this.sync = s; }
        catch (e) { console.warn('Video startet nicht', e); if (!alive()) return; }
      }
      if (!this.h) make(0, inMs != null ? Math.max(0.02, inMs / 1000) : 0.02);
      this.h.done.then(() => { if (!alive()) return; this._halt(); this.at = this.dur; this.playing = false; this._change(); if (this.o.onEnd) this.o.onEnd(); });
    }
    pause(at) { this.at = at != null ? VD.clamp(at, 0, this.dur) : this.pos; this._halt(); this.playing = false; this._change(); if (at != null && this.o.video) VD.Video.seek(this.o.video, this.at); }
    toggle() { if (this.playing) this.pause(); else this.play(); }
    seek(t) { if (this.playing) return this.play(t); this.pause(t); }
    destroy() { this._halt(); this.playing = false; this.o.onChange = this.o.onEnd = null; }
  };

  /* So weit springen Pfeiltasten und Tipps auf das Bild */
  VD.seekStep = (p) => (p.dur < 180 ? 5 : 10);

  /* Bedienleiste (gleiche Bausteine wie die Pack-Vorschau): Abspielen/Pause, Balken zum Springen, Zeit */
  const fmt = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, z = (n) => String(n).padStart(2, '0'); return (h ? h + ':' + z(m) : m) + ':' + z(s % 60); };
  VD.fmtTime = fmt;
  VD.LongPlayer.controls = (get) => {
    const h = VD.h, fill = h('i', { class: 'pv-fill' }), time = h('span', { class: 'pv-time', text: '0:00' });
    const btn = h('button', { class: 'btn sm pv-play', type: 'button', onclick: () => { const p = get(); if (p) p.toggle(); } }, '▶ ' + VD.t('Abspielen'));
    const track = h('div', { class: 'pv-track', role: 'slider', tabindex: '0', 'aria-label': VD.t('Position'), 'aria-valuemin': '0', 'aria-valuemax': '0', 'aria-valuenow': '0' }, fill);
    let drag = null, raf = 0;
    const draw = () => {
      const p = get(); if (!p) return; const pos = drag != null ? drag : p.pos;
      fill.style.transform = `scaleX(${p.dur ? Math.min(1, pos / p.dur) : 0})`; time.textContent = fmt(pos) + ' / ' + fmt(p.dur);
      track.setAttribute('aria-valuemax', String(Math.round(p.dur))); track.setAttribute('aria-valuenow', String(Math.round(pos))); track.setAttribute('aria-valuetext', time.textContent);
      const l = p.playing ? '❚❚ ' + VD.t('Pause') : '▶ ' + VD.t('Abspielen'); if (btn.textContent !== l) btn.textContent = l;
    };
    const loop = () => { cancelAnimationFrame(raf); draw(); const p = get(); if (p && p.playing && el.isConnected) raf = requestAnimationFrame(loop); };
    const at = (e) => { const r = track.getBoundingClientRect(), p = get(); return VD.clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1) * (p ? p.dur : 0); };
    track.addEventListener('pointerdown', (e) => { if (!get()) return; e.preventDefault(); if (track.setPointerCapture) track.setPointerCapture(e.pointerId); drag = at(e); draw(); });
    track.addEventListener('pointermove', (e) => { if (drag != null) { drag = at(e); draw(); } });
    const up = (e) => { if (drag == null) return; const t = e.type === 'pointercancel' ? null : at(e); drag = null; if (t != null && get()) get().seek(t); draw(); };
    track.addEventListener('pointerup', up); track.addEventListener('pointercancel', up);
    track.addEventListener('keydown', (e) => { const p = get(), k = p ? VD.seekStep(p) : 10, s = { ArrowLeft: -k, ArrowRight: k, PageDown: -30 * k, PageUp: 30 * k }[e.key]; if (s && p) { e.preventDefault(); p.seek(p.pos + s); } });
    const el = h('div', { class: 'pv-ctl' }, btn, track, time);
    return { el, sync: loop };
  };
})();
