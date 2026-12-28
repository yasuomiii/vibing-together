/* Stimmen und Hintergrund trennen (Dub-Pack-Ersteller). Rechnet mit dem Modell SCNet auf dem Gerät, nichts wird hochgeladen.
   Der Ton wird in Abschnitte von 11 Sekunden zerlegt, die sich überlappen; mehrere Arbeiter (js/separate-worker.js) rechnen gleichzeitig.
   VD.Separate.run(open, { onLoad(0..1), onStep(0..1), onPart(from, voice, back) }) liefert { done, stop() }.
   open() ergibt die Quelle mit 44100 Hz: { length, read(from, n) } mit einem oder zwei Float32Array. onPart bekommt den fertigen Ton
   der Reihe nach, je [links, rechts]; so liegt auch bei langen Videos nie alles im Speicher. done ergibt true oder null (abgebrochen). */
(function () {
  const VD = (window.VD = window.VD || {});
  const here = (document.currentScript && document.currentScript.src) || document.baseURI;
  const WORKER_URL = new URL('separate-worker.js', here).href, MODEL_URL = new URL('../vendor/scnet/scnet.int8.onnx', here).href;
  const SR = 44100, SEG = 485100, STEP = Math.round(SEG * 0.75), EDGE = SEG - STEP, FADE = Math.round(SEG * 0.1);

  /* Ein Arbeiter braucht etwa 1 GB Speicher und einen Prozessorkern: zwei Kerne bleiben für den Rest des Geräts frei */
  const workers = (jobs) => Math.max(1, Math.min(jobs, 3, (navigator.hardwareConcurrency || 2) - 2, Math.floor((navigator.deviceMemory || 8) / 2.5)));

  async function fetchModel(onLoad, signal) {
    const r = await fetch(MODEL_URL, { signal }); if (!r.ok) throw new Error('HTTP ' + r.status);
    const total = Number(r.headers.get('content-length')) || 12900277, rd = r.body.getReader(), parts = []; let got = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onLoad(Math.min(1, got / total)); }
    return new Blob(parts).arrayBuffer();
  }

  async function split(open, o, S) {
    const src = await open(), n = src.length;
    const read = async (from, len) => { const x = await src.read(from, len); return [x[0], x[1] || x[0]]; };
    // Das Modell erwartet Ton mit Mittelwert 0 und Streuung 1
    let mean = 0, sq = 0;
    for (let p = 0; p < n; p += SEG) { const [l, r] = await read(p, Math.min(SEG, n - p)); for (let i = 0; i < l.length; i++) { const v = (l[i] + r[i]) / 2; mean += v; sq += v * v; } }
    mean /= n;
    const std = Math.sqrt(Math.max(0, sq / n - mean * mean)) + 1e-8;
    const starts = []; for (let s = -EDGE; ; s += STEP) { starts.push(s); if (s + SEG >= n + EDGE) break; }
    // Vor dem Anfang und nach dem Ende wird der Ton gespiegelt, damit auch die Ränder sauber sind
    const at = (i) => { const p = 2 * Math.max(1, n - 1), k = ((i % p) + p) % p; return Math.min(k < n ? k : p - k, n - 1); };
    const piece = async (s) => {
      const end = s + SEG, lo = Math.max(0, end > n ? Math.min(s, 2 * n - 1 - end) : s), x = await read(lo, Math.min(n, end) - lo);
      return x.map((d) => { const a = new Float32Array(SEG); for (let i = 0; i < SEG; i++) a[i] = (d[at(s + i) - lo] - mean) / std; return a; });
    };
    // Fertige Abschnitte der Reihe nach überblenden; was kein späterer Abschnitt mehr berührt, wird ausgegeben
    const sum = [0, 1, 2].map(() => new Float32Array(SEG)), ready = new Map(); let out = 0, chain = Promise.resolve();
    const flush = async () => {
      for (; ready.has(out); out++) {
        const part = ready.get(out), s = starts[out]; ready.delete(out);
        for (let i = 0; i < SEG; i++) { const g = Math.min(1, (i + 1) / FADE, (SEG - i) / FADE); sum[0][i] += part[0][i] * g; sum[1][i] += part[1][i] * g; sum[2][i] += g; }
        const a = Math.max(0, -s), z = Math.min(out === starts.length - 1 ? SEG : STEP, n - s);
        if (z > a) {
          const voice = [0, 1].map((c) => { const v = new Float32Array(z - a); for (let i = a; i < z; i++) v[i - a] = (sum[c][i] / sum[2][i]) * std; return v; });
          const back = (await read(s + a, z - a)).map((x, c) => x.map((v, i) => v - voice[c][i]));
          o.onPart(s + a, voice, back);
        }
        sum.forEach((x) => { x.copyWithin(0, STEP); x.fill(0, EDGE); });
        o.onStep((out + 1) / starts.length);
      }
    };
    const model = await fetchModel(o.onLoad, S.ac.signal);
    S.ac.signal.throwIfAborted(); o.onStep(0);
    let next = 0;
    const work = () => new Promise((resolve, reject) => {
      const w = new Worker(WORKER_URL, { type: 'module' }); S.workers.push(w);
      const step = async () => {
        if (next >= starts.length) { w.terminate(); resolve(); return; }
        const id = next++, [l, r] = await piece(starts[id]);
        w.postMessage({ type: 'run', id, l, r }, [l.buffer, r.buffer]);
      };
      w.onerror = (e) => reject(new Error(e.message || 'Worker'));
      w.onmessage = ({ data: d }) => {
        if (d.type === 'error') { reject(new Error(d.message)); return; }
        if (d.type === 'done') { ready.set(d.id, [d.l, d.r]); chain = chain.then(flush); chain.catch(reject); }
        step().catch(reject);
      };
      w.postMessage({ type: 'load', model });
    });
    await Promise.all(Array.from({ length: workers(starts.length) }, work));
    await chain;
    return true;
  }

  VD.Separate = {
    SR,
    /* Geht das hier? Am Handy reicht der Speicher nicht. */
    ok: () => { try { return !!window.Worker && !matchMedia('(hover: none) and (pointer: coarse)').matches; } catch { return false; } },
    /* Ungefähre Dauer in Sekunden für sec Sekunden Ton (etwa 18 Sekunden je Abschnitt und Arbeiter) */
    guess: (sec) => { const n = Math.max(1, Math.ceil((sec * SR + 2 * EDGE - SEG) / STEP) + 1); return Math.ceil(n / workers(n)) * 18; },
    run(open, o) {
      const S = { workers: [], ac: new AbortController() }; let stop;
      const end = () => { S.ac.abort(); S.workers.forEach((w) => w.terminate()); };
      const stopped = new Promise((r) => { stop = () => r(null); });
      return { stop, done: Promise.race([split(open, o, S), stopped]).finally(end) };
    }
  };
})();
