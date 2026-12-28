/* Übersetzung der Untertitel in die eingestellte Sprache, ohne fremden Dienst: Bergamot (die Technik der Firefox-Übersetzung) läuft
   als WebAssembly in einem eigenen Worker, die Sprachmodelle liegen in vendor/bergamot/models. Es gibt kein Tageslimit, und kein Text
   verlässt die Geräte der Runde. Jede Richtung geht über Englisch (Deutsch -> Französisch = de-en + en-fr).
   Ergebnisse bleiben auf dem Gerät gespeichert. */
(function () {
  const VD = (window.VD = window.VD || {});
  const DIR = 'vendor/bergamot/', LANGS = ['de', 'en', 'es', 'fr', 'pt', 'ru', 'hi'];

  /* ---------- Sprache erkennen ---------- */
  // Häufige kurze Wörter. it, nl, pl, tr und sv sind nur dabei, damit solche Texte nicht für eine der anderen Sprachen gehalten werden.
  const WORDS = {
    de: "ich nicht und ist bin bist sind auch noch schon aber oder wenn dann kein keine mein meine dein deine habe haben hab kann jetzt hier mit auf für ein eine einen der die das den dem du wir ihr nein doch mal nur sehr gut sag bitte danke warum wieso weil alles nichts ja sie es wollen machen gehen kommen sein wird werden hat hast soll muss mich dich uns euch ihm ihn wo wer weg kommt geht macht na zu von was wie so da er war im am zum aus bei nach vor über einfach leute weißt weiß los komm lass mir dir",
    en: "the you what are is i it to of my me this that do don't no yes your we he she they have got just oh hey why how can not and in a for on with be was all i'm you're it's that's let's here there now know go get come right okay who where him her us them will would did if but so up out about look like want need at from let him one his",
    es: "el la los las un una que de no sí es en y a por para con mi tu su me te se lo le qué cómo dónde quién está estoy estás son soy eres muy pero más aquí ahora bien todo nada vamos hola gracias esto eso porque cuando como si ya hay tengo tiene quiero puedo hacer del al nos yo ella usted oye bueno",
    fr: "le la les un une des du de et est je tu il elle nous vous ils on ne pas que qui quoi ce cette ça c'est j'ai mon ma mes ton ta son sa dans sur avec pour mais ou où oui non bien très tout rien ici maintenant merci pourquoi comment suis es sont ai as avons avez fait faire aller va au aux en y me te se moi toi lui plus si",
    pt: "o a os as um uma que de não sim é em e por para com meu minha teu seu sua me te se lhe você vocês eu ele ela nós está estou são sou és muito mas mais aqui agora bem tudo nada vamos olá obrigado obrigada isso isto porque quando como já há tenho tem quero posso fazer do da dos das no na ao pra foi então",
    it: "il lo la gli le un una di che non sì è in e per con mio tuo suo mi ti si ci vi cosa come dove chi sono sei siamo ma più qui ora bene tutto niente andiamo ciao grazie questo quello perché quando se già c'è ho hai ha voglio posso fare del della nel io lei lui",
    nl: "ik niet en is ben bent zijn ook nog al maar of als dan geen mijn jouw heb hebben heeft kan nu hier met op voor een het de je jij wij jullie nee toch heel goed alsjeblieft dank waarom omdat alles niets wat wie waar hij zij naar van dat dit",
    pl: "nie to się na co jest że ja ty jak tak w z do mnie ci mi czy ale już tylko dla po od był jestem jesteś tu teraz dobrze",
    tr: "bir bu ne ve ben sen değil var yok için çok ama evet hayır mı mi mu nasıl neden şimdi burada iyi tamam",
    sv: "jag inte och är att det en ett du vi ni han hon men eller som på med för av till vad var här nu ja nej kan har ska"
  };
  const SET = {}; for (const l in WORDS) for (const w of WORDS[l].split(' ')) (SET[w] = SET[w] || []).push(l);
  // Buchstaben, die für eine Sprache sprechen
  const CHARS = { de: /[äöüß]/i, es: /[ñ¿¡]/i, pt: /[ãõ]/i, fr: /[èêùûîœëï]|\b(?:qu|[cdjlmnst])['’](?=[aeiouyhéèê])/i, pl: /[łąęśżźćń]/i, tr: /[ğış]/i, sv: /å/i };
  const score = (t) => {
    const s = {};
    for (const w of t.toLowerCase().replace(/’/g, "'").match(/[\p{L}']+/gu) || []) { const l = SET[w]; if (l) for (const x of l) s[x] = (s[x] || 0) + 1 / Math.sqrt(l.length); }
    for (const l in CHARS) if (CHARS[l].test(t)) s[l] = (s[l] || 0) + 1.5;
    return s;
  };
  const best = (s, not) => Object.keys(s).filter((l) => l !== not).sort((a, b) => s[b] - s[a])[0] || '';
  const script = (t) => {
    const n = (re) => (t.match(re) || []).length, all = n(/\p{L}/gu); if (!all) return 'none';
    if (n(/\p{Script=Latin}/gu) * 2 >= all) return '';
    if (n(/\p{Script=Cyrillic}/gu) * 2 >= all) return /[іїєґўјљњћђџ]/i.test(t) ? 'none' : 'ru';
    if (n(/\p{Script=Devanagari}/gu) * 2 >= all) return 'hi';
    return 'none';
  };
  /* Hauptsprache des Packs aus allen Zeilen zusammen: viel sicherer als jede kurze Zeile für sich */
  const known = new WeakMap();
  const packLang = (all) => { if (known.has(all)) return known.get(all); const r = packLang0(all); known.set(all, r); return r; };
  const packLang0 = (all) => { const s = {}; for (const c of all) { const t = clean(c); if (script(t) !== '') continue; const x = score(t); for (const l in x) s[l] = (s[l] || 0) + x[l]; } return best(s); };
  /* Sprache einer Zeile: die des Packs, außer die Zeile gehört klar zu einer anderen. '' = unbekannt oder kein Text */
  const lineLang = (t, main) => {
    const sc = script(t); if (sc === 'none') return ''; if (sc) return sc;
    const s = score(t), b = best(s);
    if (b && b !== main && s[b] >= (main ? 1.9 : 0.7) && s[b] - (s[main] || 0) >= (main ? 1.4 : 0)) return b;
    return main || 'en';
  };

  /* ---------- Text vor- und nachbereiten ---------- */
  // "[Peter] “Text”" -> "Text"
  const clean = (t) => String(t || '').replace(/^\s*\[[^\]]*\]\s*/, '').replace(/<[^>]{1,20}>|[♪♫]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s"“”„«»']+|[\s"“”„«»']+$/g, '').trim();
  const same = (a, b) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  // Durchgehend GROSS geschriebenes übersetzt das Modell schlecht: klein schreiben, Satzanfänge groß
  const calm = (t) => (/\p{L}{2}/u.test(t) && t === t.toUpperCase() && t !== t.toLowerCase() && /\s/.test(t) ? t.toLowerCase().replace(/(^|[.!?…]\s+|-\s*)(\p{L})/gu, (_m, a, b) => a + b.toUpperCase()).replace(/\bi\b/g, 'I') : t);
  const steps = (from, to) => (from === 'en' || to === 'en' ? [[from, to]] : [[from, 'en'], ['en', to]]);
  /* Was ist zu tun? null = nichts zu übersetzen */
  const plan = (caption, lang, main) => {
    const t = clean(caption); if (t.length < 2 || !/\p{L}/u.test(t) || !LANGS.includes(lang)) return null;
    const from = lineLang(t, main); if (!LANGS.includes(from) || from === lang) return null;
    return { text: calm(t), raw: t, from };
  };

  /* ---------- Übersetzer im Worker ---------- */
  const E = { w: null, id: 0, calls: new Map(), models: [], idle: 0 };
  const phone = () => { try { return matchMedia('(hover: none) and (pointer: coarse)').matches; } catch { return false; } };
  const able = () => { try { return !!window.Worker && !!window.DecompressionStream && WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch { return false; } };
  const stop = (err) => { clearTimeout(E.idle); if (E.w) E.w.terminate(); E.w = null; E.models = []; const c = [...E.calls.values()]; E.calls.clear(); c.forEach((x) => x[1](err || new Error('stop'))); };
  const call = (name, args, ms) => new Promise((res, rej) => {
    const id = ++E.id, to = setTimeout(() => stop(new Error('timeout ' + name)), ms || 90000), end = (f) => (v) => { clearTimeout(to); f(v); };
    E.calls.set(id, [end(res), end(rej)]); E.w.postMessage({ id, name, args });
  });
  async function engine() {
    clearTimeout(E.idle); if (E.w) return;
    const w = (E.w = new Worker(DIR + 'translator-worker.js'));
    w.onmessage = (e) => { const c = E.calls.get(e.data.id); if (!c) return; E.calls.delete(e.data.id); if (e.data.error) c[1](new Error(e.data.error.message || 'Übersetzer')); else c[0](e.data.result); };
    w.onerror = (e) => { if (E.w === w) stop(new Error(e.message || 'worker')); };
    await call('initialize', [{ cacheSize: 0 }]);
  }
  /* Jede Datei wird nur einmal geladen, auch wenn sie gerade schon im Voraus geholt wird */
  const flying = new Map();
  function load(name, onBytes) {
    let f = flying.get(name);
    if (f) onBytes(f.got);
    else {
      f = { got: 0, subs: [] }; flying.set(name, f);
      f.p = fetchFile(name, (n) => { f.got += n; f.subs.forEach((s) => s(n)); }).finally(() => flying.delete(name));
    }
    f.subs.push(onBytes); return f.p;
  }
  /* Datei laden und auspacken. Manche Server packen .gz schon beim Ausliefern aus, deshalb zählt der Dateianfang. */
  async function fetchFile(name, onBytes) {
    const ac = new AbortController(); let to = 0; const alive = () => { clearTimeout(to); to = setTimeout(() => ac.abort(), 30000); }; alive();   // 30 s ohne neue Daten = abgerissen
    try {
      const r = await fetch(DIR + 'models/' + name, { signal: ac.signal }); if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { net: true });
      const rd = r.body.getReader(), parts = [];
      for (;;) { const { done, value } = await rd.read(); if (done) break; alive(); parts.push(value); onBytes(value.length); }
      const b = new Blob(parts), h = new Uint8Array(await b.slice(0, 2).arrayBuffer());
      return await (h[0] === 31 && h[1] === 139 ? new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : b.arrayBuffer());
    } catch (e) { throw Object.assign(e instanceof Error ? e : new Error(String(e)), { net: true }); } finally { clearTimeout(to); }
  }
  const PARTS = ['model', 'lex', 'vocab'];
  async function model(from, to, keep, onPart) {
    const k = from + '-' + to, at = E.models.indexOf(k);
    if (at >= 0) { E.models.push(E.models.splice(at, 1)[0]); return; }
    let got = 0; const onB = (n) => { got += n; onPart(Math.min(1, got / (k.includes('hi') ? 16e6 : 25.8e6))); };
    const [m, lex, voc] = await Promise.all(PARTS.map((x) => load(k + '.' + x + '.gz', onB)));
    await engine();
    // Höchstens vier Modelle im Speicher (am Handy zwei); das am längsten unbenutzte geht zuerst
    while (E.models.length >= (phone() ? 2 : 4)) { const i = E.models.findIndex((x) => !keep.includes(x)); if (i < 0) break; const [f, t] = E.models.splice(i, 1)[0].split('-'); await call('freeTranslationModel', [{ from: f, to: t }]); }
    await call('loadTranslationModel', [{ from, to }, { model: m, shortlist: lex, vocabs: [voc] }]);
    E.models.push(k);
  }

  /* ---------- Gespeicherte Übersetzungen (höchstens 6000, die ältesten fallen weg) ---------- */
  const KEY = 'vt-tr2';
  let cache = new Map(), saveT = 0;
  try { cache = new Map(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch { cache = new Map(); }
  try { localStorage.removeItem('vt-tr'); } catch { /* ignore */ }   // Ergebnisse des früheren Dienstes
  const save = () => { clearTimeout(saveT); saveT = 0; try { localStorage.setItem(KEY, JSON.stringify([...cache])); } catch { /* voll oder gesperrt */ } };
  const keep = (k, v) => { cache.set(k, v); while (cache.size > 6000) cache.delete(cache.keys().next().value); if (!saveT) saveT = setTimeout(save, 1500); };
  window.addEventListener('pagehide', () => { if (saveT) save(); });

  /* ---------- Warteschlange ---------- */
  const jobs = []; let running = false, wake = null, crashed = 0;
  const pause = (ms) => new Promise((r) => { const to = setTimeout(r, ms); wake = () => { clearTimeout(to); r(); }; });
  window.addEventListener('online', () => { if (wake) wake(); });
  const broken = () => crashed >= 3 || !able();
  async function work() {
    if (running) return; running = true; let fails = 0;
    while (jobs.length) {
      const j = jobs[0];
      if (j.stale()) { jobs.shift(); continue; }
      j.todo = j.todo.filter((x) => { const v = cache.get(x.key); if (v == null) return true; j.onEach(x.cap, v); return false; });   // hat ein anderer Auftrag schon erledigt
      if (!j.todo.length) { jobs.shift(); continue; }
      if (broken()) { jobs.shift(); j.onFail(j.todo.map((x) => x.cap)); continue; }
      const from = j.todo[0].from, part = j.todo.filter((x) => x.from === from).slice(0, 8), st = steps(from, j.lang), names = st.map((s) => s.join('-'));
      try {
        for (let i = 0; i < st.length; i++) await model(st[i][0], st[i][1], names, (p) => j.onWait(Math.round(((i + p) / st.length) * 100)));
        const out = await call('translate', [{ models: st.map(([a, b]) => ({ from: a, to: b })), texts: part.map((x) => ({ text: x.text, html: false })) }]);
        part.forEach((x, i) => { let o = String((out[i] && out[i].target && out[i].target.text) || '').trim().slice(0, 400); if (/^\p{Lu}/u.test(x.text)) o = o.charAt(0).toUpperCase() + o.slice(1);
          const v = o && !same(o, x.raw) ? o : ''; keep(x.key, v); if (!j.stale()) j.onEach(x.cap, v); });
        j.todo = j.todo.filter((x) => !part.includes(x)); fails = crashed = 0;
      } catch (e) {
        console.warn('Übersetzung', e); j.onWait(-1);
        // Nichts geht verloren: Die Zeilen bleiben in der Schlange und werden erneut versucht
        if (e && e.net) { fails++; await pause(Math.min(60000, 3000 * 2 ** (fails - 1))); } else { crashed++; stop(e); }
      }
    }
    running = false; E.idle = setTimeout(() => stop(), 60000);   // nach einer Minute ohne Arbeit den Speicher freigeben
  }

  /* ---------- Im Voraus laden ---------- */
  let ready = '';
  /* Holt Übersetzer und Sprachmodelle (von der Sprache from in die eingestellte) schon vor dem Spiel in den Browser-Speicher.
     Nicht am Handy (dort übersetzt der Host) und nicht bei eingeschaltetem Datensparen. Geht etwas schief, lädt das Spiel sie wie sonst nach. */
  async function prepare(from) {
    const sw = navigator.serviceWorker, key = from + '-' + VD.lang;
    if (ready === key || !sw || phone() || !able() || (navigator.connection && navigator.connection.saveData)) return;
    ready = key;
    const pairs = LANGS.includes(from) && from !== VD.lang ? steps(from, VD.lang) : [];
    try {
      await sw.ready;
      if (!sw.controller) await new Promise((r) => sw.addEventListener('controllerchange', r, { once: true }));   // erst dann wird das Geladene behalten
      const has = (f) => caches.match(DIR + f);
      for (const f of ['translator-worker.js', 'bergamot-translator-worker.js', 'bergamot-translator-worker.wasm']) if (!(await has(f))) await (await fetch(DIR + f)).arrayBuffer();
      for (const p of pairs) for (const x of PARTS) { const f = p.join('-') + '.' + x + '.gz'; if (!(await has('models/' + f))) await load(f, () => {}); }
    } catch (e) { console.warn('Übersetzer im Voraus laden', e); if (ready === key) ready = ''; }
  }

  VD.Translate = {
    prepare,
    LANGS, detect: (t, all) => lineLang(clean(t), packLang(all || [t])), packLang,
    /* Handys lassen lieber den Host übersetzen (kein großer Download, kein Rechnen während der Aufnahme) */
    preferHost: () => phone() || !able(),
    ok: () => !broken(),
    /* Übersetzt die Texte in die eingestellte Sprache; onEach(text, übersetzung) kommt für jeden Text ('' = nichts zu übersetzen).
       o: all = alle Texte der Szene (für die Spracherkennung), lang, first = vordrängeln, onWait(Prozent | -1), onFail(texte) = dieses Gerät kann es nicht */
    run(captions, onEach, isStale, o) {
      o = o || {}; const lang = o.lang || VD.lang, main = packLang(o.all || captions), todo = [];
      for (const cap of captions) {
        const key = lang + '|' + main + '|' + cap, v = cache.get(key);
        if (v != null) { onEach(cap, v); continue; }
        const p = plan(cap, lang, main); if (!p) { onEach(cap, ''); continue; }
        todo.push(Object.assign(p, { cap, key }));
      }
      if (!todo.length) return;
      const nop = () => {}, j = { lang, todo, onEach, stale: isStale || (() => false), onWait: o.onWait || nop, onFail: o.onFail || nop };
      if (o.first) jobs.unshift(j); else jobs.push(j);   // die Schleife schaut vor jedem Päckchen neu, wer vorne steht
      work();
    }
  };
})();
