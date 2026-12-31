/* Untertitel-Datei für ein Dub-Pack: Statt des Originaltexts und seiner automatischen Übersetzung erscheint der Text aus
   einer Untertitel-Datei (.srt, .vtt oder ZIP) des ganzen Films. Die Datei sucht man selbst im Internet; das Spiel lädt nichts herunter.
   1. Die Zeilen des Packs werden in die Sprache der Datei übersetzt (js/translate.js).
   2. Aus ähnlichen Wörtern ergibt sich, wo im Film die Szene liegt (locate).
   3. Danach bekommt jede Zeile die Sätze, die nach Zeit und Wortlaut passen (assign).
   Gespeichert wird im Pack: line.own = { de: 'Text' }, dazu line.ownAuto, wenn die Zeile in der Datei fehlte und automatisch übersetzt ist. */
(function () {
  const VD = (window.VD = window.VD || {});
  const h = VD.h;

  /* ---------- Datei lesen (auch für den Ersteller) ---------- */
  /* Textdatei lesen: UTF-8, UTF-16 oder (viele Film-Untertitel) die alte Windows-Kodierung. Sonst werden Umlaute zu Fragezeichen. */
  async function readText(file) {
    const b = new Uint8Array(await file.arrayBuffer());
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder(VD.lang === 'ru' ? 'windows-1251' : 'windows-1252').decode(b); }
  }
  /* Untertitel (.srt / .vtt) -> Zeilen */
  function parse(text) {
    const lines = [];
    const tm = (s) => { const m = s.trim().replace(',', '.').match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/); return m ? (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) + (m[4] ? +('0.' + m[4].padEnd(3, '0')) : 0) : null; };
    const blocks = String(text).replace(/^﻿/, '').replace(/\r/g, '').split(/\n{2,}/);
    for (const b of blocks) {
      const ls = b.split('\n').filter((x) => x.trim() !== '');
      const i = ls.findIndex((x) => x.includes('-->'));
      if (i < 0) continue;
      const [a, rest] = ls[i].split('-->');
      const s = tm(a), e = tm((rest || '').trim().split(/\s+/)[0] || '');
      if (s == null || e == null) continue;
      const txt = ls.slice(i + 1).join(' ').replace(/<[^>]*>/g, '').replace(/\{[^}]*\}/g, '').replace(/^\s*[-–]\s*/, '').replace(/\s+/g, ' ').trim();
      if (txt) lines.push({ start: s, end: e, text: txt });
    }
    return lines;
  }
  /* Datei für den Import: auch ein ZIP mit einer oder mehreren Untertitel-Dateien (die größte zählt).
     Hinweise für Gehörlose, Sprechernamen und Liedzeichen gehören nicht zum gesprochenen Text. */
  async function readCues(file) {
    if (file.size > 2e7) throw new Error('too large');
    let f = file;
    if (/\.zip$/i.test(file.name)) { f = (await VD.Zip.read(file)).filter((x) => /\.(srt|vtt)$/i.test(x.path) && !/__MACOSX/.test(x.path)).sort((a, b) => b.size - a.size)[0]; if (!f) return []; f = await f.read(1e7); }
    return parse(await readText(f)).map((c) => ({ start: c.start, end: Math.max(c.end, c.start + 0.3), text: c.text.replace(/\[[^\]]*\]|\([^)]*\)|[♪♫]/g, ' ').replace(/(^|\s)\p{Lu}[\p{Lu} .]+:\s/gu, '$1').replace(/\s+/g, ' ').replace(/^[-–]\s*/, '').trim() }))
      .filter((c) => /\p{L}/u.test(c.text)).sort((a, b) => a.start - b.start);
  }

  /* ---------- Zuordnen ---------- */
  const RATES = [1, 25 / 23.976, 23.976 / 25];   // Fernsehfassungen laufen 4 % schneller als der Kinofilm, dann wandern die Zeiten
  const words = (t) => new Set((t.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || []).map((w) => w.normalize('NFD').replace(/[\u0300-\u036f]/g, '').slice(0, 5)));   // Wortanfang: Endungen stören nicht

  /* Wortschatz der Datei: Seltene Wörter zählen viel, Allerweltswörter wenig */
  function vocabulary(cues) {
    const at = new Map();
    cues.forEach((c, i) => { c.words = words(c.text); c.words.forEach((w) => { if (at.has(w)) at.get(w).push(i); else at.set(w, [i]); }); });
    const weight = (w) => { const x = at.get(w); return x ? Math.log(1 + cues.length / x.length) ** 2 : 9; };
    const size = (set) => { let s = 0; set.forEach((w) => { s += weight(w); }); return Math.sqrt(s) || 1; };
    const alike = (a, b) => { let s = 0; a.forEach((w) => { if (b.has(w)) s += weight(w); }); return s / (size(a) * size(b)); };
    return { at, weight, size, alike };
  }

  /* Alle Paare aus Pack-Zeile und Untertitel mit ähnlichem Wortlaut */
  function pairs(lines, cues, voc) {
    const out = [], many = Math.max(25, cues.length * 0.06);
    cues.forEach((c) => { c.size = voc.size(c.words); });
    lines.forEach((l, i) => {
      const sum = new Map(), size = voc.size(l.words);
      l.words.forEach((w) => { const x = voc.at.get(w); if (x && x.length <= many) x.forEach((j) => sum.set(j, (sum.get(j) || 0) + voc.weight(w))); });
      sum.forEach((s, j) => { const sim = s / (size * cues[j].size); if (sim > 0.25) out.push({ i, sim, ts: l.ts, at: cues[j].start }); });
    });
    return out;
  }

  /* Der Zeitunterschied, bei dem die meisten Zeilen zugleich passen. score = Summe der Ähnlichkeiten.
     not: Zeitunterschied, der nicht zählt (um zu sehen, wie gut dieselben Zeilen anderswo im Film passen) */
  const SPAN = 3;
  function peak(votes, rate, not) {
    const v = votes.map((p) => ({ i: p.i, sim: p.sim, off: p.at / rate - p.ts })).filter((p) => not == null || Math.abs(p.off - not) > 2 * SPAN).sort((a, b) => a.off - b.off);
    const cur = new Map(), best = (a) => (a.length ? Math.max(...a) : 0);   // cur: Zeile -> ihre Ähnlichkeiten im Fenster
    let hi = 0, score = 0, top = null;
    for (let lo = 0; lo < v.length; lo++) {
      for (; hi < v.length && v[hi].off - v[lo].off <= SPAN; hi++) { const a = cur.get(v[hi].i) || [], was = best(a); a.push(v[hi].sim); cur.set(v[hi].i, a); score += best(a) - was; }
      if (!top || score > top.score) top = { lo, hi, score };
      const a = cur.get(v[lo].i), was = best(a); a.splice(a.indexOf(v[lo].sim), 1); score += best(a) - was;
    }
    if (!top) return null;
    const win = v.slice(top.lo, top.hi);
    return { off: win[win.length >> 1].off, rate, score: top.score, lines: new Set(win.map((x) => x.i)) };
  }
  /* Sicher ist eine Stelle nur, wenn dieselben Zeilen nirgends sonst im Film auch nur annähernd so gut passen */
  const sure = (p, votes) => {
    if (!p || p.lines.size < 2 || p.score <= 1) return false;
    const other = peak(votes.filter((x) => p.lines.has(x.i)), p.rate, p.off);
    return !other || p.score >= 1.5 * other.score;
  };

  /* Stellen im Film: meist eine. Ist das Pack aus mehreren Stellen geschnitten, gehört eine Zeile zu der, zu der auch ihre Nachbarn gehören;
     am Übergang bleibt sie lieber leer. */
  function locate(lines, cues, voc) {
    const all = pairs(lines, cues, voc);
    let first = null;
    RATES.forEach((r) => { const p = peak(all, r); if (p && (!first || p.score > first.score * 1.08)) first = p; });
    if (!sure(first, all)) return null;
    const of = new Array(lines.length).fill(null);
    for (let p = first, n = 0; p && n < 12; n++) {
      p.lines.forEach((i) => { of[i] = p; });
      const open = all.filter((x) => !of[x.i]); p = peak(open, first.rate);
      if (!sure(p, open) || p.lines.size < 3) break;
    }
    const next = (i, d) => { while (i >= 0 && i < of.length && !of[i]) i += d; return of[i]; };
    return lines.map((_, i) => { const a = next(i, -1), b = next(i, 1); return !a || !b || a === b ? a || b : null; });
  }

  /* Der Nutzer hat gesagt, wo die Szene im Film beginnt: in der Nähe die Stelle suchen, an der die Zeiten am besten passen */
  function near(lines, cues, voc, from) {
    const starts = cues.map((c) => c.start).sort((a, b) => a - b), all = pairs(lines, cues, voc); let top = null;
    const gap = (x) => { let a = 0, b = starts.length; while (a < b) { const m = (a + b) >> 1; if (starts[m] < x) a = m + 1; else b = m; } return Math.min(Math.abs((starts[a] ?? 1e9) - x), Math.abs((starts[a - 1] ?? 1e9) - x)); };
    for (let off = from - 20; off <= from + 20; off += 0.25) {
      let s = -Math.abs(off - from) * 0.01;
      for (const l of lines) s += Math.max(0, 1 - gap(l.ts + off) / 0.8);
      for (const p of all) s += 2 * p.sim * Math.max(0, 1 - Math.abs(p.at - p.ts - off) / 1.5);
      if (!top || s > top.s) top = { s, off, rate: 1 };
    }
    return lines.map(() => top);
  }

  /* Untertitel in einzelne Sätze zerlegen (oft stehen zwei Sprecher in einem); die Zeit wird nach Länge aufgeteilt */
  function sentences(cues) {
    const out = [];
    for (const c of cues) {
      const parts = c.text.split(/(?<=[.!?…।]["»“”']?)\s+/).map((x) => x.replace(/^[-–]\s*/, '').trim()).filter(Boolean);
      let at = c.start; const per = (c.end - c.start) / Math.max(1, parts.join('').length);
      for (const p of parts) { const d = per * p.length; out.push({ text: p, mid: at + d / 2, words: words(p) }); at += d; }
    }
    return out;
  }

  /* Jeder Satz geht an höchstens eine Zeile, die Reihenfolge bleibt erhalten (beste Gesamtsumme) */
  function assign(lines, places, cues, voc) {
    const got = lines.map(() => []), units = sentences(cues);
    for (const p of new Set(places.filter(Boolean))) {
      const mine = lines.map((l, i) => i).filter((i) => places[i] === p).map((i) => ({ i, a: (lines[i].ts + p.off) * p.rate, b: (lines[i].end + p.off) * p.rate, words: lines[i].words })).sort((x, y) => x.a - y.a);
      const tree = new Array(mine.length + 1).fill(null);   // bestes Ergebnis bis zu einer Zeile (Fenwick-Baum)
      const upTo = (k) => { let m = null; for (let x = k + 1; x > 0; x -= x & -x) if (tree[x] && (!m || tree[x].s > m.s)) m = tree[x]; return m; };
      const put = (k, v) => { for (let x = k + 1; x < tree.length; x += x & -x) if (!tree[x] || v.s > tree[x].s) tree[x] = v; };
      let lo = 0;
      for (const u of units) {
        while (lo < mine.length && mine[lo].a < u.mid - 45) lo++;
        const add = [];
        for (let k = lo; k < mine.length && mine[k].a < u.mid + 3; k++) {
          const l = mine[k], d = Math.max(0, l.a - u.mid, u.mid - l.b); if (d > 3) continue;
          const s = 0.6 * (1 - d / 1.5) + 1.6 * voc.alike(u.words, l.words) - 0.15; if (s < 0.3) continue;
          const prev = upTo(k); add.push([k, { s: s + (prev ? prev.s : 0), i: l.i, text: u.text, prev }]);
        }
        add.forEach(([k, v]) => put(k, v));
      }
      for (let x = mine.length ? upTo(mine.length - 1) : null; x; x = x.prev) got[x.i].unshift(x.text);
    }
    return got.map((t) => t.join(' ').slice(0, 400));
  }

  /* lines: { ts, end, text (Original samt Übersetzung) }, cues: { start, end, text }, from: Beginn im Film (Sekunden) oder null
     Ergebnis: ein Text pro Zeile ('' = nichts gefunden) oder null, wenn die Stelle nicht sicher zu finden ist */
  function match(lines, cues, from) {
    lines.forEach((l) => { l.words = words(l.text); });
    const voc = vocabulary(cues), places = from == null ? locate(lines, cues, voc) : near(lines, cues, voc, from);
    return places && assign(lines, places, cues, voc);
  }

  /* Texte des Packs in die Sprache der Datei übersetzen. Geht das auf diesem Gerät nicht, zählt nur der Originaltext. */
  function translate(texts, lang, stale, onStep) {
    return new Promise((done) => {
      const out = new Map(), todo = new Set(texts); let wait = 0;
      const step = () => onStep(out.size, todo.size, wait);
      if (!todo.size) { done(out); return; }
      VD.Translate.run([...todo], (cap, tr) => { out.set(cap, tr); wait = 0; step(); if (out.size === todo.size) done(out); }, () => { const s = stale(); if (s) done(out); return s; },
        { lang, all: texts, onWait: (p) => { if (p < 0) done(out); else { wait = p; step(); } }, onFail: () => done(out) });
    });
  }

  /* Ungefähres Ende einer Zeile: nach Textlänge, höchstens bis zur nächsten */
  const packLines = (pack, tr) => {
    const at = pack.lines.map((l) => l.ts).sort((a, b) => a - b);
    return pack.lines.map((l) => ({ ts: l.ts, end: Math.min(at.find((x) => x > l.ts) ?? Infinity, l.ts + 0.5 + l.caption.length * 0.075), text: l.caption + ' ' + (tr.get(l.caption) || '') }));
  };
  /* "42:10" oder "1:02:10" -> Sekunden, sonst null */
  const seconds = (s) => { const m = String(s).trim().match(/^(?:(\d{1,2}):)?(\d{1,3}):(\d{2})$/); return m ? (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) : null; };
  const langName = (c) => (VD.LANGS.find((l) => l.c === c) || { n: c }).n;

  /* ---------- Fenster ---------- */
  function open(pack, from, onSaved) {
    if (document.querySelector('.modal.subi-modal:not(.mo-ghost)')) return;
    const t = VD.t, T = VD.Translate;
    let gone = false, busy = false, lang = '', inputs = null, cues = null, tr = null;
    const close = () => { gone = true; box.remove(); document.removeEventListener('keydown', onKey); if (from && from.isConnected) from.focus(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const say = (text, kind) => { status.textContent = text; status.className = 'status ' + (kind || ''); };
    const setBusy = (on) => { busy = on; pick.disabled = on; again.disabled = on; };

    const film = h('input', { class: 'inp', type: 'text', value: pack.name, maxlength: 100, 'aria-label': t('Name des Films') });
    const search = (e) => { e.preventDefault(); const q = film.value.trim(); if (q) window.open('https://www.google.com/search?q=' + encodeURIComponent(q + ' ' + t('deutsche Untertitel') + ' srt'), '_blank', 'noopener,noreferrer'); else film.focus(); };
    const file = h('input', { type: 'file', accept: '.srt,.vtt,.zip', hidden: true, onchange: () => { const f = file.files[0]; file.value = ''; if (f) load(f); } });
    const pick = h('button', { class: 'btn', type: 'button', onclick: () => file.click() }, t('Datei auswählen'));
    const status = h('p', { class: 'status', role: 'status' });
    const time = h('input', { class: 'inp', type: 'text', placeholder: '0:42:10', maxlength: 8, 'aria-label': t('Beginn der Szene im Film') });
    const again = h('button', { class: 'btn', type: 'submit' }, t('Nochmal suchen'));
    const manual = h('form', { class: 'subi-find', hidden: true, onsubmit: (e) => { e.preventDefault(); const s = seconds(time.value); if (s == null) { say(t('Schreibe die Zeit so: 0:42:10'), 'err'); time.focus(); } else find(s); } },
      h('p', { text: t('Ist es der richtige Film? Dann schreibe hier, wann die Szene im Film ungefähr beginnt:') }), time, again);
    const list = h('div', { class: 'subi-list' });
    const check = h('details', { hidden: true }, h('summary', { class: 'field-l', text: t('Zeilen selbst prüfen (freiwillig)') }), list);
    const saveBtn = h('button', { class: 'btn primary', type: 'button', hidden: true, onclick: store }, t('Speichern'));
    const drop = h('button', { class: 'btn', type: 'button', hidden: !pack.lines.some((l) => l.own), onclick: () => { pack.lines.forEach((l) => { delete l.own; delete l.ownAuto; }); finish(t('Es gilt wieder die automatische Übersetzung.')); } }, t('Import entfernen'));

    const finish = async (msg) => { saveBtn.disabled = drop.disabled = true; await VD.Packs.update(pack); if (!gone) close(); VD.toast(msg); onSaved(); };
    const captions = pack.lines.map((l) => l.caption).filter(Boolean);
    /* Automatische Übersetzung einer Zeile ('' = noch keine da). Ist der Text schon in der Sprache der Datei, bleibt er, wie er ist. */
    const auto = (l) => (tr && tr.has(l.caption) ? tr.get(l.caption) || l.caption : (l.ownAuto && l.own && l.own[lang]) || '');
    async function store() {
      const texts = inputs.map((x) => x.value.trim());
      saveBtn.disabled = drop.disabled = true;
      // Leere Felder bekommen die automatische Übersetzung, damit nirgends der Originaltext dazwischen steht
      if (!tr && texts.includes('')) tr = await translate(captions, lang, () => gone, () => {});
      if (gone) return;
      pack.lines.forEach((l, i) => {
        const text = texts[i] || auto(l);
        delete l.own; delete l.ownAuto;
        if (text) l.own = { [lang]: text };
        if (text && !texts[i]) l.ownAuto = true;
      });
      finish(t('Untertitel gespeichert.'));
    }
    /* Alle Zeilen zum Prüfen und Ändern; ein leeres Feld bekommt die automatische Übersetzung */
    function show(texts) {
      inputs = pack.lines.map((l, i) => h('input', { class: 'inp', type: 'text', lang, value: texts[i], maxlength: 400, placeholder: auto(l) || t('automatische Übersetzung'), 'aria-label': l.caption }));
      list.replaceChildren(...pack.lines.map((l, i) => {
        const row = h('div', { class: 'subi-row' }, h('small', {}, h('b', { text: l.char + ': ' }), l.caption), h('span', { class: 'subi-auto', text: t('automatisch übersetzt') }), inputs[i]);
        const mark = () => row.classList.toggle('auto', !inputs[i].value.trim());
        inputs[i].addEventListener('input', mark); mark();
        return row;
      }));
      check.hidden = saveBtn.hidden = false;
    }
    function find(at) {
      const texts = match(packLines(pack, tr), cues, at), n = texts ? texts.filter(Boolean).length : 0;
      manual.hidden = !!n; check.open = false; check.hidden = saveBtn.hidden = true;
      if (!n) { say(t('Die Szene wurde in dieser Datei nicht gefunden.'), 'err'); return; }
      show(texts);
      say(t('{n} von {total} Zeilen gefunden ({lang}). Der Rest wird automatisch übersetzt.', { n, total: texts.length, lang: langName(lang) }), 'ok');
      status.scrollIntoView({ block: 'start' });
    }
    async function load(f) {
      if (busy) return;
      setBusy(true); manual.hidden = check.hidden = saveBtn.hidden = true; say(t('Lese Dateien …'));
      try {
        cues = await readCues(f);
        if (gone) return;
        if (!cues.length) { say(t('In der Datei wurden keine Untertitel gefunden. Es muss eine .srt- oder .vtt-Datei sein (auch im ZIP).'), 'err'); return; }
        const texts = cues.map((c) => c.text); lang = T.detect(texts.slice(0, 80).join(' '), texts);
        if (!T.LANGS.includes(lang)) { say(t('Die Sprache dieser Untertitel kennt das Spiel nicht.'), 'err'); return; }
        tr = await translate(captions, lang, () => gone, (n, total, wait) => { if (!gone) say(wait ? t('Übersetzung lädt … {p} %', { p: wait }) : t('Suche die Szene im Film … {n}/{total}', { n, total })); });
        if (!gone) find(null);
      } catch (e) { console.warn('Untertitel-Datei', e); if (!gone) say(t('Diese Datei kann nicht gelesen werden.'), 'err'); } finally { setBusy(false); }
    }

    const box = h('div', { class: 'modal subi-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'subi-t', onclick: (e) => { if (e.target === box && !busy && saveBtn.hidden) close(); } },
      h('div', { class: 'modal-card' },
        h('h2', { id: 'subi-t', text: t('Untertitel importieren') }),
        h('p', { text: t('Statt des Originaltexts und der automatischen Übersetzung steht dann nur noch der Text aus einer Untertitel-Datei des Films da. Die Charaktere bleiben gleich.') }),
        h('form', { class: 'subi-find', onsubmit: search }, h('span', { class: 'field-l', text: t('1. Datei suchen') }), film, h('button', { class: 'btn', type: 'submit' }, t('Im Internet suchen')),
          h('p', { class: 'muted', text: t('Öffnet Google in einem neuen Tab. Lade dort die Untertitel des ganzen Films herunter (.srt, .vtt oder ZIP).') })),
        h('div', { class: 'subi-find' }, h('span', { class: 'field-l', text: t('2. Datei hier auswählen') }), pick, file),
        status, manual, check,
        h('div', { class: 'modal-btns' }, saveBtn, h('button', { class: 'btn', type: 'button', onclick: close }, t('Schließen')), drop)));
    document.addEventListener('keydown', onKey);
    document.body.append(box);
    // Schon importiert: gleich zeigen, was gespeichert ist
    const has = T.LANGS.find((c) => pack.lines.some((l) => l.own && l.own[c]));
    if (has) { lang = has; show(pack.lines.map((l) => (!l.ownAuto && l.own && l.own[has]) || '')); say(t('Untertitel sind importiert ({lang}).', { lang: langName(has) }), 'ok'); }
    pick.focus({ preventScroll: true });
  }

  /* Importierter Text einer Zeile. Er ersetzt bei allen im Raum Originaltext und Übersetzung, egal welche Sprache sie eingestellt haben. Sonst undefined */
  VD.ownText = (l) => { const s = l.own && Object.values(l.own)[0]; return typeof s === 'string' && s ? s.slice(0, 400) : undefined; };
  VD.SubImport = { readText, parse, match, open };
})();
