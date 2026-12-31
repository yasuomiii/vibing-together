/* Szene: aus einem Dub-Pack wird ein Spielplan.
   - jede Zeile hat Charakter, Zeitstempel im Video und Länge der Originalaufnahme
   - Charaktere werden auf Spieler verteilt (bei mehr Spielern als Charakteren werden die Zeilen aufgeteilt)
   - Der fertige Mix legt alle Aufnahmen auf die Zeitachse des Videos                         */
(function () {
  const VD = (window.VD = window.VD || {});
  const A = window.VDA;
  const SR = A.SR;
  const G = window.VD_CONFIG.game;
  const LEAD = G.leadSec, TRAIL = G.trailSec;   // Sekunden Vor- und Nachlauf um eine Zeile (config.js)
  const Scene = (VD.Scene = {});

  const toI16 = (f) => new Uint8Array(VD.f32ToI16(f).buffer);

  /* Lange Szene (z. B. ein ganzer Film)? Dann bleibt der Ton in Dateien und wird nur stückweise gelesen (js/longplay.js) */
  Scene.isLong = (pack) => Math.max(pack.videoDur || 0, ...pack.lines.slice(-1).map((l) => l.ts)) > (G.longSec || 900);
  const clip16 = async (l) => { const buf = await VD.Packs.getBuffer(l); if (!(buf.duration <= 600)) throw new Error(VD.t('Eine Zeile im Pack ist zu lang.')); return { dur: buf.duration, v16: VD.Media.resample(VD.audio.toMono(buf), buf.sampleRate, 16000) }; };
  /* Stille am Anfang einer Originalzeile in Sekunden (0, wenn sie gleich losgeht): Auto-Sync richtet sich nach dem ersten Wort */
  const leadIn = (v16) => { const sp = A.speechSpan(v16, 16000); return sp && sp.start < 0.4 ? sp.start : 0; };
  /* Wo in der Originalzeile gesprochen wird: [[Anfang, Ende], …] in Sekunden ab line.ts, für Auto-Sync Satz für Satz */
  const phrases = (v16) => A.phrases(v16, 16000).map((p) => [Math.round(p.start * 1000) / 1000, Math.round(p.end * 1000) / 1000]);
  const longCache = new WeakMap();
  Scene.buildLong = async function (pack, onStatus) {
    let c = longCache.get(pack);
    if (!c) {
      await VD.audio.ensure();
      const lines = []; let n = 0;
      for (const l of pack.lines) {
        if (n % 5 === 0 && onStatus) onStatus(VD.t('Bereite Zeile {n}/{total} vor …', { n: n + 1, total: pack.lines.length }));
        const { dur, v16 } = await clip16(l), o = { idx: n++, id: l.id, caption: l.caption, char: l.char, ts: l.ts, dur, blob: l.blob, imgBlob: l.imgBlob, s0: Math.max(0, l.ts - LEAD), s1: l.ts + dur + TRAIL, v16 };
        o._pk = Scene.peaks(o, 160); o.os = leadIn(v16); o.ph = phrases(v16); delete o.v16; lines.push(o);
      }
      c = { dur: Math.max(pack.videoDur || 0, ...lines.slice(-50).map((l) => l.s1)), lines, back: null };
      for (const l of lines) if (l.s1 > c.dur) c.dur = l.s1;
      if (pack.backing) {
        try {
          let w = await VD.Media.openWav(pack.backing);
          if (!w || w.sampleRate !== SR || w.channels !== 1 || w.bits !== 16) {        // einmal umrechnen und so im Pack ablegen
            const st = (f) => onStatus && onStatus(VD.t('Bereite den Hintergrundton vor … {p} %', { p: Math.round(f * 100) })); st(0);
            pack.backing = await VD.Media.toWav(pack.backing, SR, st); await VD.Packs.update(pack); w = await VD.Media.openWav(pack.backing);
          }
          c.back = w;
        } catch (e) { console.warn('Hintergrundton', e); VD.toast(VD.t('Der Hintergrundton des Packs lässt sich in diesem Browser nicht lesen. Es geht ohne ihn weiter.'), 'warn'); }
      }
      longCache.set(pack, c);
    }
    return { id: VD.uid(), long: true, pack, title: pack.name, author: pack.author, dur: c.dur, lines: c.lines.map((l) => Object.assign({}, l)), chars: pack.chars.slice(), back: c.back, back24: null, back16: null };
  };
  /* Originalton einer Zeile (lange Szene), mono 24 kHz, 16 Bit */
  Scene.origBytesLong = async function (scene, line) {
    const n = Math.round((line.s1 - line.s0) * SR), out = scene.back ? await scene.back.read(Math.round(line.s0 * SR), n) : new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] *= G.backingInOriginal;
    const v = VD.Media.resample((await clip16(line)).v16, 16000, SR), off = Math.round((line.ts - line.s0) * SR);
    for (let i = 0; i < v.length && off + i < n; i++) out[off + i] += v[i];
    let pk = 0; for (let i = 0; i < n; i++) { const a = Math.abs(out[i]); if (a > pk) pk = a; }
    if (pk > 0.95) { const k = 0.95 / pk; for (let i = 0; i < n; i++) out[i] *= k; }
    return toI16(out);
  };
  /* Lange Szene mit Originalstimmen (Vorschau) oder mit den Aufnahmen (Ergebnis). takes: Map(Zeile -> { n, load() }) */
  Scene.origSource = (scene) => new VD.MixSource({ length: Math.round(scene.dur * SR), sr: SR, back: scene.back, backGain: G.backingInOriginal,
    segs: scene.lines.map((l) => ({ at: Math.round(l.ts * SR), n: Math.ceil(l.dur * SR), load: async () => VD.Media.resample((await clip16(l)).v16, 16000, SR) })) });
  Scene.finalSource = (scene, takes) => new VD.MixSource({ length: Math.round(scene.dur * SR), sr: SR, back: scene.back, backGain: G.backingInMix,
    segs: scene.lines.filter((l) => takes.has(l.idx)).map((l) => ({ at: Math.round(l.s0 * SR), n: takes.get(l.idx).n, load: takes.get(l.idx).load })) });

  /* Pack -> Szene (dekodiert alle Zeilen einmal) */
  const decoded = new WeakMap();   // pro Pack einmal dekodiert; weitere Runden starten sofort
  Scene.build = async function (pack, onStatus) {
    if (Scene.isLong(pack)) return Scene.buildLong(pack, onStatus);
    const hit = decoded.get(pack);
    if (hit) return { id: VD.uid(), pack, title: pack.name, author: pack.author, dur: hit.dur, lines: hit.lines.map((l) => Object.assign({}, l)), chars: pack.chars.slice(), back24: hit.back24, back16: hit.back16 };
    await VD.audio.ensure();
    const lines = [];
    let n = 0;
    for (const l of pack.lines) {
      onStatus && onStatus(VD.t('Bereite Zeile {n}/{total} vor …', { n: ++n, total: pack.lines.length }));
      const buf = await VD.Packs.getBuffer(l);
      if (!(buf.duration <= 600)) throw new Error(VD.t('Eine Zeile im Pack ist zu lang.'));   // Schutz vor riesigen Ton-Dateien im Pack
      const mono = VD.audio.toMono(buf);
      const v16 = await VD.audio.resample(mono, buf.sampleRate, 16000);
      lines.push({ idx: lines.length, id: l.id, caption: l.caption, char: l.char, ts: l.ts, dur: buf.duration, v16, os: leadIn(v16), ph: phrases(v16), imgBlob: l.imgBlob });
    }
    const dur = Math.max(pack.videoDur || 0, ...lines.map((l) => l.ts + l.dur + TRAIL));
    lines.forEach((l) => { l.s0 = Math.max(0, l.ts - LEAD); l.s1 = Math.min(dur, l.ts + l.dur + TRAIL); });
    let back24 = null, back16 = null;
    const bb = await VD.Packs.getBacking(pack);
    if (bb) {
      const m = VD.audio.toMono(bb);
      back24 = await VD.audio.resample(m, bb.sampleRate, SR);
      back16 = await VD.audio.resample(m, bb.sampleRate, 16000);
    }
    decoded.set(pack, { dur, lines, back24, back16 });
    return { id: VD.uid(), pack, title: pack.name, author: pack.author, dur, lines: lines.map((l) => Object.assign({}, l)), chars: pack.chars.slice(), back24, back16 };
  };

  /* Reihenfolge beim Aufnehmen: erst alle Zeilen eines Charakters, dann der nächste. Die Charaktere kommen in der Reihenfolge ihres ersten Auftritts. */
  Scene.byRole = (scene, idx) => {
    const first = new Map(); idx.slice().sort((a, b) => a - b).forEach((i) => { const c = scene.lines[i].char; if (!first.has(c)) first.set(c, i); });
    return idx.slice().sort((a, b) => first.get(scene.lines[a].char) - first.get(scene.lines[b].char) || a - b);
  };
  const ordered = (scene, p) => { p.assign.lineIdx = Scene.byRole(scene, p.assign.lineIdx); p.assign.chars = [...new Set(p.assign.lineIdx.map((i) => scene.lines[i].char))]; };

  /* Ganze Rollen: Jeder Charakter bleibt bei einer Stimme. Geteilt wird nur, wenn sich mehrere denselben Charakter wünschen
     oder wenn es mehr Spieler als Charaktere gibt. chars: größte zuerst. */
  function wholeRoles(players, chars, byChar, useWishes) {
    const own = new Map(chars.map((c) => [c, []])), size = (c) => byChar.get(c).length;   // Charakter -> seine Sprecher
    const has = (p) => chars.filter((c) => own.get(c).includes(p));
    const load = (p) => has(p).reduce((s, c) => s + size(c) / own.get(c).length, 0);
    const empty = () => players.filter((p) => !has(p).length), free = () => chars.filter((c) => !own.get(c).length);
    if (useWishes !== false) players.forEach((p) => new Set(p.wishes || []).forEach((c) => { if (own.has(c) && own.get(c).length < size(c)) own.get(c).push(p); }));
    // Zu wenige freie Rollen für die anderen: Wer mehrere Wunschrollen hat, gibt welche ab (die kleinste zuerst, lieber eine, die sonst niemand spricht)
    while (empty().length > free().length) {
      const p = players.reduce((m, q) => (has(q).length > has(m).length ? q : m)), l = has(p);
      if (l.length < 2) break;
      const c = l.filter((x) => own.get(x).length === 1).pop() || l.pop();
      own.set(c, own.get(c).filter((x) => x !== p));
    }
    // Freie Rollen bekommen die Spieler mit „Überrasch mich“ (hat jeder eine Wunschrolle, dann alle), immer der, der bisher am wenigsten hat
    const open = empty().length ? empty() : players;
    free().forEach((c) => own.get(c).push(open.reduce((m, q) => (load(q) < load(m) ? q : m))));
    // Mehr Spieler als Rollen: die Rolle mit den meisten Zeilen je Sprecher teilen
    empty().forEach((p) => {
      const c = chars.filter((x) => own.get(x).length < size(x)).sort((a, b) => size(b) / own.get(b).length - size(a) / own.get(a).length)[0];
      if (c) own.get(c).push(p);
    });
    players.forEach((p) => { p.assign = { chars: [], lineIdx: [] }; });
    own.forEach((ps, c) => { const l = byChar.get(c), n = ps.length; ps.forEach((p, i) => p.assign.lineIdx.push(...l.slice(Math.round((i * l.length) / n), Math.round(((i + 1) * l.length) / n)))); });
  }

  /* Zeilen auf Spieler verteilen. mode: 'random' (ganze Rollen, siehe wholeRoles) | 'fair' (jeder etwa gleich viele Zeilen)
     Fair:
     0. Wunschrollen (p.wishes, beliebig viele) bekommt der Spieler sicher. Wünschen sich mehrere denselben Charakter, teilen sie ihn.
     1. Die übrigen Charaktere werden ganz verteilt (größte zuerst an den, der bisher am wenigsten hat).
        Ist das fair, bleibt jeder Charakter bei einer Stimme.
     2. Sonst werden Charaktere in zusammenhängende Stücke geteilt, bis alle gleich viele Zeilen haben (höchstens eine Zeile Unterschied).
     Wer schon durch seinen Wunsch mehr hat, bekommt nichts dazu.
     Mehr Spieler als Zeilen: der Rest schaut zu. */
  Scene.assign = function (scene, recs, mode, useWishes) {
    const players = VD.shuffle(recs);
    if (!players.length) return players;
    const byChar = new Map();
    scene.chars.forEach((c) => byChar.set(c, scene.lines.filter((l) => l.char === c).map((l) => l.idx)));
    const chars = VD.shuffle(scene.chars.filter((c) => byChar.get(c).length));   // gleich große Charaktere zufällig
    chars.sort((x, y) => byChar.get(y).length - byChar.get(x).length);
    const give = (p, c, idxs) => { if (!idxs.length) return; if (!p.assign.chars.includes(c)) p.assign.chars.push(c); p.assign.lineIdx.push(...idxs); };
    const load = (p) => p.assign.lineIdx.length;

    if (mode !== 'fair') { wholeRoles(players, chars, byChar, useWishes); players.forEach((p) => ordered(scene, p)); return players; }

    // 0) Wunschrollen: jeder bekommt seinen Wunsch-Charakter komplett. Nur wenn sonst für Spieler ohne Wunsch
    //    zu wenig übrig bliebe, wird bei den größten Wunsch-Rollen etwas abgezogen (die Zeilen gehen an die anderen).
    const total = chars.reduce((s, c) => s + byChar.get(c).length, 0);
    const wished = new Map();
    if (useWishes !== false) players.forEach((p) => new Set(p.wishes || []).forEach((c) => { if (chars.includes(c)) { if (!wished.has(c)) wished.set(c, []); wished.get(c).push(p); } }));
    const want = [];                                          // [Spieler, Charakter, Zeilen laut Wunsch]
    wished.forEach((ps, c) => { const n = byChar.get(c).length; ps.forEach((p, j) => want.push([p, c, Math.floor(n / ps.length) + (j < n % ps.length ? 1 : 0)])); });
    const served = new Set(want.filter((w) => w[2] > 0).map((w) => w[0])).size;      // Wunsch-Spieler, die wirklich Zeilen ihrer Rolle bekommen
    const room = total - (players.length - served);   // mindestens eine Zeile bleibt für jeden ohne Wunsch übrig
    let cap = Math.max(0, ...want.map((w) => w[2]));
    while (cap > 1 && want.reduce((s, w) => s + Math.min(w[2], cap), 0) > room) cap--;
    // Sehr viele Wünsche bei wenigen Zeilen: Wer mehrere hat, gibt den letzten ab, damit für jeden etwas übrig bleibt
    const count = (p) => want.filter((w) => w[0] === p && w[2] > 0).length;
    while (want.reduce((s, w) => s + Math.min(w[2], cap), 0) > room) { const w = want.filter((x) => x[2] > 0 && count(x[0]) > 1).sort((x, y) => count(y[0]) - count(x[0])).pop(); if (!w) break; w[2] = 0; }
    const avail = new Map();                                  // Zeilen, die noch zu verteilen sind, je Charakter
    const plan = [];                                          // [Spieler, Charakter, Zeilen]
    chars.forEach((c) => {
      const ps = wished.get(c), idxs = byChar.get(c);
      if (!ps) { avail.set(c, idxs.slice()); return; }
      let at = 0;
      want.filter((w) => w[1] === c).forEach(([p, , k0]) => { const k = Math.min(k0, cap); plan.push([p, c, idxs.slice(at, at + k)]); at += k; });
      if (at < idxs.length) avail.set(c, idxs.slice(at));
    });
    const start = () => {
      players.forEach((p) => { p.assign = { chars: [], lineIdx: [] }; });
      plan.forEach(([p, c, idxs]) => give(p, c, idxs));
    };
    const rest = chars.filter((c) => avail.has(c));
    start();
    const base = new Map(players.map((p) => [p, load(p)]));
    // Ziel pro Spieler: die übrigen Zeilen auffüllen, immer an den mit den wenigsten (bei Gleichstand in Spieler-Reihenfolge)
    const target = new Map(base);
    let R = rest.reduce((s, c) => s + avail.get(c).length, 0);
    while (R-- > 0) { const p = players.reduce((m, q) => (target.get(q) < target.get(m) ? q : m)); target.set(p, target.get(p) + 1); }
    const full = players.filter((p) => base.get(p) >= target.get(p));   // durch Wunsch schon genug (oder mehr Spieler als Zeilen)
    const fair = () => {
      if (full.some((p) => load(p) !== base.get(p))) return false;
      const open = players.filter((p) => !full.includes(p));
      if (!open.length) return true;
      const l = open.map(load);
      return Math.max(...l) - Math.min(...l) <= 1 && open.every((p) => load(p) > 0);
    };

    // 1) ganze Charaktere
    const open = players.filter((p) => !full.includes(p));
    if (open.length) rest.forEach((c) => { const p = open.reduce((m, q) => (load(q) < load(m) ? q : m)); give(p, c, avail.get(c)); });
    if (!fair()) {
      // 2) aufteilen bis zum Ziel
      start();
      const cap = (p) => target.get(p) - load(p);
      for (const c of rest) {
        let left = avail.get(c).slice();
        while (left.length) {
          const can = players.filter((p) => cap(p) > 0);
          if (!can.length) break;
          // erst wer den ganzen Rest aufnehmen kann (Charakter bleibt zusammen), sonst wer am meisten Platz hat
          const fit = can.filter((p) => cap(p) >= left.length);
          const p = fit.length ? fit.reduce((m, q) => (cap(q) < cap(m) ? q : m)) : can.reduce((m, q) => (cap(q) > cap(m) ? q : m));
          const k = Math.min(cap(p), left.length);
          give(p, c, left.slice(0, k)); left = left.slice(k);
        }
      }
    }
    players.forEach((p) => ordered(scene, p));
    return players;
  };

  /* Wem gehört welche Rolle eines gespeicherten Stands? Gleiches Gerät, sonst gleicher Name. rest: Rollen von Leuten, die gerade fehlen */
  const norm = (x) => String(x || '').trim().toLowerCase();
  Scene.sameName = (g, p) => !g.local && !p.isLocal && norm(g.name) === norm(p.name);
  Scene.matchGroups = function (recs, groups) {
    const free = new Set(recs), who = new Map(); let rest = groups.slice();
    for (const same of [(g, p) => g.pid === p.pid, (g, p) => !!g.local && !!p.isLocal, Scene.sameName])
      rest = rest.filter((g) => { const p = [...free].find((x) => same(g, x)); if (p) { free.delete(p); who.set(g, p); } return !p; });
    return { who, rest, free };
  };

  /* Gespeicherten Stand fortsetzen: Jeder bekommt wieder seine Zeilen. Rollen von Leuten, die heute fehlen, bleiben für sie aufgehoben,
     außer der Host gibt sie jemandem (give: Map Gruppe -> pid). Fehlt niemand, übernimmt ein neuer Spieler offene Zeilen vom am stärksten Belasteten.
     Liefert die aufgehobenen Rollen. */
  Scene.assignSaved = function (scene, recs, groups, done, give) {
    const total = scene.lines.length, used = new Set(), get = new Map(recs.map((p) => [p, []])), away = [];
    const open = (p) => get.get(p).filter((i) => !done.has(i)).length;
    const { who, free } = Scene.matchGroups(recs, groups);
    for (const g of groups) {
      const idx = (g.lineIdx || []).filter((i) => Number.isInteger(i) && i >= 0 && i < total && !used.has(i) && used.add(i)), to = give && give.get(g), p = who.get(g) || (to && recs.find((x) => x.pid === to));
      if (p) { get.get(p).push(...idx); free.delete(p); } else if (idx.length) away.push(Object.assign({}, g, { lineIdx: idx }));
    }
    const lost = scene.lines.map((l) => l.idx).filter((i) => !used.has(i));
    if (lost.length) { const p = recs.reduce((m, q) => (open(q) < open(m) ? q : m)); get.get(p).push(...lost); free.delete(p); }
    if (!away.some((g) => g.lineIdx.some((i) => !done.has(i)))) for (const p of free) {
      const from = recs.reduce((m, q) => (open(q) > open(m) ? q : m)), mine = get.get(from), todo = mine.filter((i) => !done.has(i)).sort((a, b) => a - b); if (todo.length < 2) break;
      const by = new Map(); todo.forEach((i) => { const c = scene.lines[i].char; if (!by.has(c)) by.set(c, []); by.get(c).push(i); });
      const move = new Set(by.size > 1 ? [...by.values()].sort((a, b) => Math.abs(a.length - todo.length / 2) - Math.abs(b.length - todo.length / 2))[0] : todo.slice(Math.ceil(todo.length / 2)));
      get.set(from, mine.filter((i) => !move.has(i))); get.set(p, [...move]);
    }
    recs.forEach((p) => { p.assign = { chars: [], lineIdx: get.get(p) }; ordered(scene, p); });
    return away;
  };

  /* Hüllkurve der Originalstimme einer Zeile über die Zeitachse s0..s1 (0..100), für die Wellenform am Handy */
  Scene.peaks = function (line, n) {
    n = n || 160;
    const out = new Array(n).fill(0), d = (line.s1 - line.s0) / n;
    let mx = 0;
    for (let b = 0; b < n; b++) {
      const t0 = line.s0 + b * d;
      const i0 = Math.max(0, Math.floor((t0 - line.ts) * 16000)), i1 = Math.min(line.v16.length, Math.ceil((t0 + d - line.ts) * 16000));
      let m = 0; for (let i = i0; i < i1; i++) { const v = Math.abs(line.v16[i]); if (v > m) m = v; }
      out[b] = m; if (m > mx) mx = m;
    }
    return out.map((v) => (mx > 0 ? Math.round((v / mx) * 100) : 0));
  };

  /* Originalton einer Zeile für den Knopf "Original": Stimme + Musik/Geräusche, mono 16 kHz */
  Scene.origBytes = function (scene, line) {
    const n = Math.round((line.s1 - line.s0) * 16000);
    const out = new Float32Array(n);
    if (scene.back16) { const o = Math.round(line.s0 * 16000); for (let i = 0; i < n; i++) out[i] = (scene.back16[o + i] || 0) * G.backingInOriginal; }
    const off = Math.round((line.ts - line.s0) * 16000);
    for (let i = 0; i < line.v16.length && off + i < n; i++) out[off + i] += line.v16[i];
    let pk = 0; for (let i = 0; i < n; i++) { const a = Math.abs(out[i]); if (a > pk) pk = a; }
    if (pk > 0.95) { const k = 0.95 / pk; for (let i = 0; i < n; i++) out[i] *= k; }
    return toI16(out);
  };

  /* Ganze Szene für die gemeinsame Pack-Vorschau: Originalstimmen + Musik/Geräusche zu einer Spur gerechnet, mono 16 kHz */
  Scene.previewMix = function (scene) {
    const n = Math.round(scene.dur * 16000);
    const out = new Float32Array(n);
    if (scene.back16) for (let i = 0; i < n; i++) out[i] = (scene.back16[i] || 0) * G.backingInOriginal;
    for (const l of scene.lines) {
      const at = Math.round(l.ts * 16000);
      for (let i = 0; i < l.v16.length && at + i < n; i++) out[at + i] += l.v16[i];
    }
    let pk = 0; for (let i = 0; i < n; i++) { const a = Math.abs(out[i]); if (a > pk) pk = a; }
    if (pk > 0.95) { const k = 0.95 / pk; for (let i = 0; i < n; i++) out[i] *= k; }
    return out;
  };

  /* Fertiger Mix (Float32 @ SR): alle Aufnahmen der Runde (takes: Map<Zeile, {raw}>), fehlende Zeilen bleiben still */
  Scene.finalMix = function (scene, takes) {
    const n = Math.round(scene.dur * SR);
    const out = new Float32Array(n);
    if (scene.back24) for (let i = 0; i < n; i++) out[i] = (scene.back24[i] || 0) * G.backingInMix;
    for (const l of scene.lines) {
      const take = takes.get(l.idx);
      if (!take) continue;                                        // ohne Aufnahme bleibt die Zeile still (keine Originalstimme)
      const src = take.raw, at = Math.round(l.s0 * SR);
      for (let i = 0; i < src.length && at + i < n; i++) out[at + i] += src[i];
    }
    let pk = 0; for (let i = 0; i < n; i++) { const a = Math.abs(out[i]); if (a > pk) pk = a; }
    if (pk > 0.92) { const k = 0.92 / pk; for (let i = 0; i < n; i++) out[i] *= k; }
    return out;
  };

  Scene.videoMime = (pack) => {
    const n = (pack.videoName || '').toLowerCase();
    if (/\.ogv$/.test(n)) return 'video/ogg; codecs="theora"';
    if (/\.webm$/.test(n)) return 'video/webm';
    return 'video/mp4';
  };
})();
