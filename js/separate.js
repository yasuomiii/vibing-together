/* Stimmen und Hintergrund trennen (Dub-Pack-Ersteller). Rechnet mit dem Modell SCNet auf dem Gerät, nichts wird hochgeladen.
   Der Ton wird in Abschnitte von 11 Sekunden zerlegt, die sich überlappen; mehrere Arbeiter (js/separate-worker.js) rechnen gleichzeitig.
   VD.Separate.run(kanäle, { onLoad(0..1), onStep(0..1) }) mit ein oder zwei Float32Array (44100 Hz) liefert { done, stop() };
   done ergibt { voice: [l, r], back: [l, r] } oder null, wenn abgebrochen wurde. */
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

  async function split(chans, o, S) {
    const l = chans[0], r = chans[1] || l, n = l.length;
    // Das Modell erwartet Ton mit Mittelwert 0 und Streuung 1
    let mean = 0, sq = 0;
    for (let i = 0; i < n; i++) mean += (l[i] + r[i]) / 2;
    mean /= n;
    for (let i = 0; i < n; i++) { const d = (l[i] + r[i]) / 2 - mean; sq += d * d; }
    const std = Math.sqrt(sq / n) + 1e-8, voice = [new Float32Array(n), new Float32Array(n)], sum = new Float32Array(n);
    const starts = []; for (let s = -EDGE; ; s += STEP) { starts.push(s); if (s + SEG >= n + EDGE) break; }
    // Vor dem Anfang und nach dem Ende wird der Ton gespiegelt, damit auch die Ränder sauber sind
    const at = (i) => { const p = 2 * Math.max(1, n - 1), k = ((i % p) + p) % p; return Math.min(k < n ? k : p - k, n - 1); };
    const piece = (x, s) => { const a = new Float32Array(SEG); for (let i = 0; i < SEG; i++) a[i] = (x[at(s + i)] - mean) / std; return a; };
    const model = await fetchModel(o.onLoad, S.ac.signal);
    let next = 0, ready = 0;
    const work = () => new Promise((resolve, reject) => {
      const w = new Worker(WORKER_URL, { type: 'module' }); S.workers.push(w);
      const step = () => {
        if (next >= starts.length) { w.terminate(); resolve(); return; }
        const id = next++, a = piece(l, starts[id]), b = piece(r, starts[id]);
        w.postMessage({ type: 'run', id, l: a, r: b }, [a.buffer, b.buffer]);
      };
      w.onerror = (e) => reject(new Error(e.message || 'Worker'));
      w.onmessage = ({ data: d }) => {
        if (d.type === 'error') { reject(new Error(d.message)); return; }
        if (d.type === 'done') {
          const s = starts[d.id];
          for (let i = Math.max(0, -s); i < SEG && s + i < n; i++) {
            const g = Math.min(1, (i + 1) / FADE, (SEG - i) / FADE), k = s + i;
            voice[0][k] += d.l[i] * g; voice[1][k] += d.r[i] * g; sum[k] += g;
          }
          o.onStep(++ready / starts.length);
        }
        step();
      };
      w.postMessage({ type: 'load', model });
    });
    await Promise.all(Array.from({ length: workers(starts.length) }, work));
    const back = [new Float32Array(n), new Float32Array(n)];
    [l, r].forEach((x, c) => { for (let i = 0; i < n; i++) { voice[c][i] = (voice[c][i] / sum[i]) * std; back[c][i] = x[i] - voice[c][i]; } });
    return { voice, back };
  }

  VD.Separate = {
    SR,
    /* Geht das hier? Am Handy reicht der Speicher nicht. */
    ok: () => { try { return !!window.Worker && !matchMedia('(hover: none) and (pointer: coarse)').matches; } catch { return false; } },
    /* Ungefähre Dauer in Sekunden für sec Sekunden Ton (etwa 18 Sekunden je Abschnitt und Arbeiter) */
    guess: (sec) => { const n = Math.max(1, Math.ceil((sec * SR + 2 * EDGE - SEG) / STEP) + 1); return Math.ceil(n / workers(n)) * 18; },
    run(chans, o) {
      const S = { workers: [], ac: new AbortController() }; let stop;
      const end = () => { S.ac.abort(); S.workers.forEach((w) => w.terminate()); };
      const stopped = new Promise((r) => { stop = () => r(null); });
      return { stop, done: Promise.race([split(chans, o, S), stopped]).finally(end) };
    }
  };
})();
