/* Host: Spielablauf und Spielerverwaltung.
   Die Ansichten (DOM) liegen in hostviews.js und werden in den Prototyp gemischt. */
(function () {
  const VD = (window.VD = window.VD || {});
  const A = window.VDA;
  const CFG = window.VD_CONFIG;
  const SR = A.SR;
  const END = { end: true };
  const Scene = VD.Scene;

  const videoKey = (pk) => pk.id + ':' + (pk.video ? pk.video.size : 0);   // daran erkennt ein Gerät ein Video wieder
  const thumbs = new WeakMap();   // Pack -> kleines Bild
  const DEFAULTS = { assign: 'random', wishes: true, effects: true };
  // Für Spieler ohne Zeilen in dieser Runde (mehr Spieler als Zeilen oder Szene nicht geladen).
  // Texte, die an Handys gehen, bleiben deutsch: Jedes Gerät übersetzt sie selbst in seine Sprache (VD.t).
  const LOAD_FAILED = { spectate: true, title: 'Diesmal schaust du zu', text: 'Die Szene ließ sich nicht auf dein Gerät laden. In der nächsten Runde bist du wieder dabei.' };
  const WATCH = { spectate: true, title: 'Diesmal schaust du zu', text: 'In dieser Runde ist keine Zeile für dich dabei. Hier siehst du, wie weit die anderen sind.' };

  VD.Host = class {
    constructor(root) {
      this.root = root;
      this.players = new Map();
      this.banned = new Set();
      this.settings = Object.assign({}, DEFAULTS, VD.store.get('settings', {}));
      if (this.settings.assign !== 'fair') this.settings.assign = 'random';
      this.state = 'lobby';      // lobby | playing | final
      this.phase = 'lobby';
      this.lastPhase = { t: 'phase', phase: 'lobby' };
      this.pending = null;
      this.save = null; this.saveJob = Promise.resolve(); this.roundTakes = new Map();   // laufender Spielstand (js/saves.js)
    }

    /* ---------- Start / Netzwerk ---------- */
    async start() {
      this.buildFrame();
      this.showStage('boot', () => VD.h('div', { class: 'boot center' }, VD.h('span', { class: 'spinner big' }), VD.h('p', { class: 'lead', text: VD.t('Raum wird erstellt …') })));
      await VD.audio.ensure();
      await VD.Packs.init();
      this.net = new VD.HostNet();
      try {
        this.code = await this.net.open();
      } catch (e) {
        this.code = null;
        VD.toast(VD.t('Kein Online-Raum möglich: {e} Du kannst trotzdem allein auf diesem Gerät spielen.', { e: VD.friendlyNetError(e) }), 'warn');
      }
      this.net.on('hello', (link, m) => this.onHello(link, m));
      this.net.on('error', (e) => console.warn('peer', e));
      VD.Packs.on('change', () => this.onPacksChanged());
      this.updateRoomChip();
      document.addEventListener('keydown', (e) => this.onKey(e));
      VD.wake.on();
      this.gotoLobby();
    }

    onKey(e) {
      if (e.defaultPrevented || /^(input|textarea|select)$/i.test(e.target.tagName || '')) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      // „Weiter“ / „Jetzt ansehen“ mit P (die Leertaste drückt man zu leicht aus Versehen)
      if ((e.key || '').toLowerCase() === 'p' && this.state === 'playing') { e.preventDefault(); this.hostNext(); }
      if (this.longPlay && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); const l = this.longPlay; l.seek(VD.clamp(l.pos + (e.key === 'ArrowLeft' ? -1 : 1) * VD.seekStep(l), 0, l.dur)); }
    }

    /* ---------- Spieler ---------- */
    list() { return Array.from(this.players.values()); }
    connected() { return this.list().filter((p) => p.connected); }

    onHello(link, m) {
      const L = CFG.limits;
      const pid = String(m.pid || '');
      if (!/^[a-z0-9]{6,24}$/.test(pid)) { link.send({ t: 'reject', reason: 'Ungültige Spieler-ID.' }); link.close(); return; }
      if (this.banned.has(pid)) { link.send({ t: 'reject', reason: 'Der Host hat dich für diesen Raum gesperrt.' }); link.close(); return; }
      let p = this.players.get(pid);
      if (!p) {
        if (this.players.size >= L.maxPlayers) { link.send({ t: 'reject', reason: 'Der Raum ist voll.' }); link.close(); return; }
        const used = new Set(this.list().map((x) => x.color));
        const want = VD.COLORS.includes(m.color) && !used.has(m.color) ? m.color : VD.COLORS.find((c) => !used.has(c)) || VD.COLORS[0];
        p = { pid, pub: VD.uid(), color: want, ready: false, isLocal: false };   // pid ist geheim (nur dieses Gerät und der Host), pub geht an die anderen
        this.players.set(pid, p);
        p.active = this.state === 'lobby' || this.state === 'final';
        VD.sfx.play('join');
      } else if (p.link && p.link !== link) { try { p.link.close(); } catch { /* ignore */ } }
      // Namen: keine Steuer-, unsichtbaren und Richtungs-Zeichen, höchstens 4 Akzentzeichen in Folge (sonst sprengt es das Layout)
      p.name = Array.from(String(m.name || '').replace(/[\u0000-\u001f\u007f-\u009f<>\u00ad\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffc]/g, '').replace(/[\u{e0000}-\u{e007f}]/gu, '').replace(/(\p{M}{4})\p{M}+/gu, '$1').replace(/\s+/g, ' ').trim()).slice(0, L.maxNameLength).join('').trim() || VD.t('Spieler');
      p.emoji = VD.AVATARS.includes(m.emoji) ? m.emoji : '🎤';
      p.canRecord = !!m.canRecord;
      p.link = link; p.connected = true; p.lvl = 0; p.skipped = false;
      this.claimReserved(p);
      if (this.pv) this.pvMemberLost(p);   // eine neue Verbindung ist nie Teil einer laufenden Vorschau
      p.helloScene = m.sceneId || null;
      p.trl = this.trLang(m.trl);
      link.on('msg', (msg) => this.onPlayerMsg(p, msg));
      link.on('blob', (k, meta, bytes) => this.onPlayerBlob(p, k, meta, bytes));
      link.on('close', () => { if (p.link === link) { p.connected = false; if (this.pv) this.pvMemberLost(p); this.onRosterChanged(); this.progress(); if (this.updatePlay) this.updatePlay(); } });
      const snap = p.active ? this.lastPhase : this.lateJoinPhase();
      link.send({ t: 'welcome', pub: p.pub, color: p.color, snap: snap.phase === 'lobby' || (p.assign && p.active && this.state === 'playing') ? null : snap });
      if (this.state === 'lobby') link.send({ t: 'phase', phase: 'lobby' });
      this.onRosterChanged();
      if (this.updatePlay) this.updatePlay();
      if (m.hasMix && this.scene && p.helloScene === this.scene.id) p.mixLink = link;   // hat den fertigen Ton schon
      if (this.state === 'playing' && this.phase === 'final' && this.finalCtx && this.finalCtx.scene === this.scene && this.finalCtx.bytes && p.helloScene === this.scene.id && !m.hasMix && !p.isLocal && (p.assign ? p.loaded : p.watchLoaded)) {
        // Verbindung riss beim Laden des Ergebnisses ab: den fertigen Ton noch einmal schicken
        this.sendMix(p).then(() => { if (this.phase === 'final' && p.connected) p.link.send(this.lastPhase); }).catch(() => {});
      }
      if (this.state === 'playing' && this.scene && p.active && p.assign && p.helloScene !== this.scene.id) this.sendScene(p);   // auch während des Ladens: die alte Übertragung ist mit der Verbindung abgebrochen
      else if (this.state === 'playing' && this.scene && p.active && p.assign && p.helloScene === this.scene.id) this.sendProgress();
      else if (this.state === 'playing' && !p.assign) {
        // Zuschauer (später beigetreten oder ohne Zeile): sieht den Fortschritt und bekommt Video + Ergebnis zum Mitschauen
        if (!this.scene || p.helloScene !== this.scene.id) p.watchSent = null;
        this.sendWatch(p);
        this.sendProgress();
      }
    }

    onPlayerMsg(p, m) {
      switch (m.t) {
        case 'ready': p.ready = !!m.on; this.onRosterChanged(); break;
        case 'lvl': p.lvl = VD.clamp(Number(m.v) || 0, 0, 1); break;
        case 'caps':
          if (this.scene && p.assign && !p.assetsSent) { p.assetsSent = true; this.sendAssets(p, !!m.video, !!m.cached); }
          else if (this.scene && !p.assign && p.watchSent === this.scene.id && !p.assetsSent) { p.assetsSent = true; this.sendWatchAssets(p, !!m.video, !!m.cached); }
          break;
        case 'pre_caps': this.onPreCaps(p, m); break;
        case 'loaded': if (this.scene && p.assign && (!m.id || m.id === this.scene.id) && !p.loaded) { p.loaded = true; this.lateLoaded(p); this.progress(); this.refreshStrip(); } break;
        case 'prog':
          if (p.assign) {
            p.prog = { cur: VD.clamp(Math.round(Number(m.cur) || 1), 1, p.assign.lineIdx.length || 1), st: ['idle', 'rec', 'done'].includes(m.st) ? m.st : 'idle' };
            this.sendProgress(); this.refreshStrip(); if (this.updatePlay) this.updatePlay();
          }
          break;
        case 'done': if (this.phase === 'play' && p.assign) { p.wantDone = true; this.checkDone(p); } break;
        case 'undone': if (p.assign) { p.wantDone = false; p.done = false; this.sendProgress(); this.refreshStrip(); if (this.updatePlay) this.updatePlay(); } break;
        case 'need': this.onNeed(p, m); break;
        case 'flushed': p.flushed = true; break;
        case 'trq': this.onTranslate(p, m); break;
        case 'trl': p.trl = this.trLang(m.l); this.onRosterChanged(); break;
        case 'pv_caps': this.pvOnCaps(p, m); break;
        case 'pv_ready': this.pvOnReady(p, m); break;
        case 'leave': this.removePlayer(p, false); break;
        case 'wish': {
          // Wunschrolle aus der Lobby; gilt nur für Charaktere des gewählten Packs
          const pk = VD.Packs.current();
          p.wishes = pk && Array.isArray(m.c) ? pk.chars.filter((c) => m.c.includes(c)) : [];
          this.onRosterChanged();
          break;
        }
        default: break;
      }
    }

    /* Sprache, in die der Host für ein Gerät übersetzen soll ('' = es übersetzt selbst) */
    trLang(l) { return VD.Translate.LANGS.includes(l) ? l : ''; }
    /* Alle Texte eines Packs (gemerkt, solange es gewählt ist) */
    capsOf(pk) {
      if (!this._caps || this._caps.id !== pk.id) this._caps = { id: pk.id, all: pk.lines.map((l) => l.caption).filter(Boolean) };
      return this._caps.all;
    }
    /* Untertitel des gewählten Packs schon in der Lobby übersetzen: für dieses Gerät und für alle, die es den Host machen lassen */
    prepareSubs() {
      const pk = this.state === 'lobby' && VD.Packs.current(); if (!pk) { this._subsKey = ''; return; }
      const langs = new Set(this.connected().map((p) => (p.isLocal ? VD.lang : p.trl)).filter(Boolean)), key = pk.id + '|' + [...langs].sort().join();
      if (key === this._subsKey) return;
      this._subsKey = key;
      const caps = this.capsOf(pk);
      for (const lang of langs) VD.Translate.run([...new Set(caps)], () => {}, () => this._subsKey !== key || this.state !== 'lobby', { lang, all: caps });
    }

    /* Ein Handy bittet um Übersetzung seiner Zeilen: hier rechnen, Ergebnis Zeile für Zeile schicken */
    onTranslate(p, m) {
      const sc = this.scene; if (!sc || !p.assign || !VD.Translate.LANGS.includes(m.l) || !Array.isArray(m.i)) return;
      const mine = new Set(p.assign.lineIdx), by = new Map();
      for (const i of m.i.slice(0, CFG.limits.maxClipsPerPack)) if (mine.has(i)) { const c = sc.lines[i].caption || ''; if (by.has(c)) by.get(c).push(i); else by.set(c, [i]); }
      const caps = sc._caps || (sc._caps = sc.lines.map((l) => l.caption).filter(Boolean)); let last = -9;
      const send = (x) => { if (p.connected && p.link) p.link.send(x); };
      VD.Translate.run([...by.keys()], (c, s) => by.get(c).forEach((i) => send({ t: 'trr', l: m.l, i, s })), () => this.scene !== sc || !p.connected || !p.assign,
        { lang: m.l, all: caps, first: !!m.first, onWait: (n) => { if (n < 0 || Math.abs(n - last) >= 4 || n === 100) { last = n; send({ t: 'trw', p: n }); } }, onFail: () => send({ t: 'trfail' }) });
    }

    /* Eine Aufnahme ist nur gültig, wenn die Zeile zu den Charakteren des Spielers gehört */
    onPlayerBlob(p, kind, meta, bytes) {
      if (kind !== 'take' || !p.active || !p.assign || (this.phase !== 'play' && this.phase !== 'load')) return;
      const i = Number(meta.i);
      if (!Number.isInteger(i) || !p.assign.lineIdx.includes(i) || (meta.sc && this.scene && meta.sc !== this.scene.id)) return;   // auch nichts Verspätetes aus der vorigen Runde
      if (bytes.byteLength % 2 || bytes.byteLength > CFG.limits.maxTakeBytes) return;
      if (!bytes.byteLength) return;
      const i16 = new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      let raw = VD.i16ToF32(i16);
      // Eine Aufnahme darf nicht weit über ihre Zeile hinausragen und nicht lauter sein als eine normale (sonst übertönt sie das Ergebnis)
      const ln = this.scene && this.scene.lines[i];
      if (ln) { const max = Math.ceil((ln.s1 - ln.s0 + 3) * SR); if (raw.length > max) raw = raw.slice(0, max); }
      let pk = 0, en = 0;
      for (let k = 0; k < raw.length; k++) { const a = Math.abs(raw[k]); if (a > pk) pk = a; en += a * a; }
      const rms = Math.sqrt(en / raw.length);
      const g = Math.min(1, pk > 0.98 ? 0.98 / pk : 1, rms > 0.3 ? 0.3 / rms : 1);
      if (g < 1) for (let k = 0; k < raw.length; k++) raw[k] *= g;
      this.storeTake(p, i, raw);
      if (Number.isInteger(meta.v)) p.link.send({ t: 'got', i, v: meta.v });   // angekommen: Das Gerät darf seine Kopie loslassen
      this.checkDone(p);
    }
    /* Aufnahme merken und sofort in den Spielstand schreiben. Kurze Szene: bleibt im Speicher. Lange Szene: liegt nur im Spielstand. */
    storeTake(p, i, raw) {
      const save = this.save, long = this.scene && this.scene.long, i16 = VD.f32ToI16(raw);
      const take = long ? { n: raw.length, load: async () => VD.i16ToF32(i16) } : { n: raw.length, raw, load: async () => raw };
      p.takes.set(i, take); this.roundTakes.set(i, take);
      if (!save) return;
      const job = this.saveJob.then(() => VD.Saves.putTake(save.id, i, i16)).then(() => {
        if (long) take.load = async () => { const d = await VD.Saves.getTake(save.id, i); return d ? VD.i16ToF32(d) : null; };
        else take.saved = true;
      }).catch((e) => { console.warn('Aufnahme sichern', e); if (!this.saveWarned) { this.saveWarned = true; VD.toast(VD.t('Der Spielstand kann nicht gesichert werden (Speicher voll oder gesperrt?).'), 'warn'); } });
      this.saveJob = job;
      this.saveMeta();                                  // sofort, damit die Zahl der Zeilen auch nach einem Absturz stimmt
    }
    /* Eckdaten des Stands (Zahl der Zeilen, Zeit) ablegen, nach allem, was schon ansteht */
    saveMeta() {
      const save = this.save; if (!save) return Promise.resolve();
      save.n = this.roundTakes.size; save.updated = Date.now();
      const rec = Object.assign({}, save);
      this.saveJob = this.saveJob.then(() => VD.Saves.put(rec)).catch((e) => console.warn('Stand sichern', e));
      return this.saveJob;
    }
    checkDone(p) {
      const full = p.assign && p.assign.lineIdx.every((i) => p.takes.has(i));
      const was = p.done;
      p.done = !!(p.wantDone && full);
      if (p.done !== was) { VD.sfx.play('submit'); this.sendProgress(); this.refreshStrip(); if (this.updatePlay) this.updatePlay(); this.progress(); }
    }

    /* Host: nicht länger auf einen Spieler warten, der gerade weg ist. Seine bisherigen Takes bleiben im Ergebnis. */
    skipAway(p) { if (!p || p.connected) return; p.skipped = true; this.progress(); if (this.updatePlay) this.updatePlay(); }

    /* how: leer = geht selbst, 'kick' = entfernt (darf wieder beitreten), 'ban' = für diesen Raum gesperrt */
    removePlayer(p, how) {
      const ban = how === 'ban', link = p.link;
      // Gesperrt: seine Aufnahmen dieser Runde zählen nicht mehr. Sonst bleiben sie im Ergebnis.
      if (ban && this.state === 'playing' && p.takes) for (const i of p.takes.keys()) { this.roundTakes.delete(i); if (this.save) { const id = this.save.id; this.saveJob = this.saveJob.then(() => VD.Saves.removeTake(id, i)).catch(() => {}); } }
      if (ban && this.save) this.saveMeta();
      // Wer mitten in der Runde geht oder entfernt wird, dessen Rolle bleibt aufgehoben: Kommt er zurück, macht er dort weiter
      if (!ban && this.state === 'playing' && this.phase === 'play' && p.assign && !p.isLocal && this.reserved) this.reserved.push((this.save && this.save.groups.find((g) => g.pid === p.pid)) || { pid: p.pid, name: p.name, emoji: p.emoji, local: false, lineIdx: p.assign.lineIdx.slice() });
      if (p.isLocal) this._optOut = true;   // das eigene Gerät lässt sich jederzeit wieder dazunehmen, wird aber nicht von selbst wieder Mitspieler
      else if (ban) { this.banned.add(p.pid); link.send({ t: 'reject', reason: 'Der Host hat dich für diesen Raum gesperrt.' }); VD.toast(VD.t('{name} ist für diesen Raum gesperrt.', { name: p.name })); }
      else if (how) { link.send({ t: 'kicked' }); VD.toast(VD.t('{name} ist raus, kann aber wieder beitreten.', { name: p.name })); }
      if (how === 'kick' && !p.isLocal) setTimeout(() => link.close(), 400);   // erst muss die Nachricht ankommen, sonst verbindet sich das Gerät von selbst neu
      else link.close();
      if (p.isLocal) this.removeLocalPlayer(true);
      this.players.delete(p.pid);
      this.onRosterChanged(); this.progress();
      if (this.phase === 'play' && this.playCards && this.playCards.has(p.pid)) this.viewPlay(this.scene);   // seine Karte (und „ist kurz weg“) verschwindet
    }

    /* Aufgehobene Rolle (js/scene.js assignSaved): Wer mit gleichem Gerät oder Namen in die laufende Runde kommt, bekommt sie zurück */
    claimReserved(p) {
      if (this.state !== 'playing' || (this.phase !== 'play' && this.phase !== 'load') || !this.scene || p.assign || !p.canRecord || !this.reserved) return;
      const k = this.reserved.findIndex((g) => g.pid === p.pid || Scene.sameName(g, p)); if (k < 0) return;
      const g = this.reserved.splice(k, 1)[0]; g.pid = p.pid; g.name = p.name; g.emoji = p.emoji;
      Object.assign(p, { active: true, takes: new Map(), done: false, wantDone: false, loaded: false, loadFailed: false, assetsSent: false, prog: null });
      p.assign = { lineIdx: Scene.byRole(this.scene, g.lineIdx), chars: [] }; p.assign.chars = [...new Set(p.assign.lineIdx.map((i) => this.scene.lines[i].char))];
      p.assign.lineIdx.forEach((i) => { const t = this.roundTakes.get(i); if (t) p.takes.set(i, t); });
      if (p.assign.lineIdx.every((i) => p.takes.has(i))) p.done = p.wantDone = true;
      this.saveMeta();
      VD.toast(VD.t('{name} ist wieder da und spricht die aufgehobene Rolle weiter.', { name: p.name }), 'ok');
    }
    /* Abwesende, von denen es Aufnahmen gibt: Sie stehen beim Ergebnis mit in der Besetzung */
    absentCast() {
      return (this.reserved || []).filter((g) => g.lineIdx.some((i) => this.roundTakes.has(i))).map((g, k) => ({ pid: g.pid || 'x' + k, name: g.name, emoji: g.emoji, color: VD.COLORS[(k + 7) % VD.COLORS.length], assign: { chars: [...new Set(g.lineIdx.map((i) => this.scene.lines[i].char))] } }));
    }

    /* Wunschrollen erlauben (Schalter in der Lobby) */
    wishOn() { return this.settings.wishes !== false; }

    /* Stimmeffekte erlauben (Schalter in der Lobby); aus = Spieler sehen keine Auswahl und es wird nichts angewendet */
    fxOn() { return this.settings.effects !== false; }

    /* Kleines Bild des Packs für die Lobby der Mitspieler (Data-URL). Beim ersten Mal wird es gerechnet und dann nachgereicht. */
    packThumb(pk) {
      if (!pk.iconBlob) return '';
      if (!thumbs.has(pk)) {
        thumbs.set(pk, '');
        createImageBitmap(pk.iconBlob).then((b) => {
          const c = document.createElement('canvas'), s = Math.min(b.width, b.height); c.width = c.height = 96;
          c.getContext('2d').drawImage(b, (b.width - s) / 2, (b.height - s) / 2, s, s, 0, 0, 96, 96); b.close();
          thumbs.set(pk, c.toDataURL('image/png')); this.onRosterChanged();
        }).catch(() => { /* Bild unlesbar: dann ohne */ });
      }
      return thumbs.get(pk);
    }

    onRosterChanged() {
      const pk = VD.Packs.current();
      const chars = pk ? pk.chars.map((c) => ({ n: c, k: pk.lines.filter((l) => l.char === c).length })) : [];
      const pack = pk ? { name: pk.name, author: pk.author || '', n: pk.lines.length, img: this.packThumb(pk) } : null;
      const msg = { t: 'lobby', chars, pack, src: pk ? VD.Translate.packLang(this.capsOf(pk)) : '', wishOn: this.wishOn(), fxOn: this.fxOn(), players: this.list().map((p) => ({ pid: p.pub, name: p.name, emoji: p.emoji, color: p.color, ready: !!p.ready, connected: p.connected, wishes: p.wishes || [] })) };
      this.list().forEach((p) => p.connected && p.link.send(msg));
      this.refreshStrip();
      if (this.state === 'lobby') this.renderLobbyPlayers();
      this.prepareSubs();
      this.preVideo();
    }

    /* Ein Spieler mit Zeilen ist erst nach dem Start der Aufnahme fertig geladen (langsames Handy, neu verbunden):
       Er steigt jetzt ein, statt zuzuschauen. */
    lateLoaded(p) {
      if (this.state !== 'playing' || !p.connected) return;
      if (this.phase === 'play') { p.link.send({ t: 'phase', phase: 'play' }); this.sendProgress(); if (this.playCards && !this.playCards.has(p.pid)) this.viewPlay(this.scene); else if (this.updatePlay) this.updatePlay(); }
      else if (this.phase === 'final' && this.finalCtx && this.finalCtx.scene === this.scene) {
        if (!this.finalCtx.bytes) { p.link.send(this.lastPhase); return; }
        this.sendMix(p).then(() => { if (this.phase === 'final' && p.connected) p.link.send(this.lastPhase); }).catch(() => {});
      }
    }
    /* Den fertigen Ton an ein Gerät schicken, je Verbindung nur einmal */
    async sendMix(p) {
      const fc = this.finalCtx, link = p.link; if (!fc || !fc.bytes || p.mixLink === link) return;
      p.mixLink = link; await link.sendBlob('mix', { sr: SR, sc: fc.scene.id }, fc.bytes); p.hasMix = true;
    }

    /* Wer während einer Runde beitritt, sieht den Fortschritt der anderen und spielt ab der nächsten Runde mit */
    lateJoinPhase() {
      if (this.phase === 'final') return this.lastPhase;   // Ergebnis schauen alle gemeinsam an
      return { t: 'phase', phase: 'wait', spectate: true, title: 'Gleich bist du dabei', text: 'Gerade läuft eine Runde. Wenn alle fertig sind, schaust du dir das Ergebnis mit an. In der nächsten Runde spielst du dann mit.' };
    }

    bcast(msg, filter) { this.list().forEach((p) => { if (p.connected && (!filter || filter(p))) p.link.send(msg); }); }
    setPhase(phase, extra, perPlayer) {
      this.phase = phase;
      this.lastPhase = Object.assign({ t: 'phase', phase }, extra);
      this.list().forEach((p) => {
        if (!p.connected) return;
        if (p.active) p.link.send(perPlayer ? Object.assign({}, this.lastPhase, perPlayer(p)) : this.lastPhase);
        else if (this.state === 'playing') p.link.send(this.lateJoinPhase());
      });
      this.refreshStrip();
      this.updateBar();
    }

    /* ---------- Lokaler Mitspieler (Mikro dieses Geräts) ---------- */
    async addLocalPlayer() {
      if (this.local || this._localBusy) return;
      this._localBusy = true;
      const mic = new VD.Mic();
      try { await mic.start(); } catch (e) { this._localBusy = false; VD.toast(VD.t('Kein Mikrofonzugriff: {e}', { e: e.message === 'insecure' ? VD.t('Seite braucht HTTPS oder localhost.') : VD.t('Bitte erlauben.') }), 'warn'); return; }
      const profile = { pid: VD.store.get('hostPid', null) || VD.uid().replace(/[^a-z0-9]/g, 'x'), name: VD.store.get('hostName', 'Host'), emoji: '🎤', color: VD.COLORS[5] };
      VD.store.set('hostPid', profile.pid);
      const dock = VD.h('aside', { class: 'local-dock' });
      const head = VD.h('button', { class: 'dock-head', onclick: () => dock.classList.toggle('min') }, VD.h('span', { text: VD.t('Du spielst mit (dieses Gerät)') }), VD.h('i', { text: '–' }));
      const inner = VD.h('div', { class: 'pc-root dock-body' });
      dock.append(head, inner);
      this.root.append(dock);
      document.body.classList.add('has-dock');
      const pair = VD.localPair();
      const ctrl = new VD.Controller(inner, { mic, profile, local: true, onKicked: () => this.removeLocalPlayer(true), onAttention: () => dock.classList.remove('min'), onBig: (on, key) => { dock.classList.toggle('big', on); if (on) dock.classList.remove('min'); else if (key === 'final') dock.classList.add('min'); if (!on && this.strip) this.stripLoop(); } });
      this.local = { mic, ctrl, dock, pair, profile };
      this._localBusy = false;
      ctrl.attach(pair.client);
      this.onHello(pair.host, { t: 'hello', pid: profile.pid, name: profile.name, emoji: profile.emoji, color: profile.color, canRecord: true });
      const p = this.players.get(profile.pid);
      if (p) p.isLocal = true;
      this.renderLobbyPlayers();
      this.updateLobbySummary && this.updateLobbySummary();
    }
    removeLocalPlayer(fromPlayer) {
      if (!this.local) return;
      const { mic, ctrl, dock, pair, profile } = this.local;
      this.local = null;
      try { ctrl.destroy(); mic.stop(); pair.client.close(); } catch { /* ignore */ }
      dock.remove();
      document.body.classList.remove('has-dock');
      const p = this.players.get(profile.pid);
      if (p && !fromPlayer) this.players.delete(p.pid);
      this.onRosterChanged();
      this.updateLobbySummary && this.updateLobbySummary();
    }

    /* Raum schließen und zur Startseite: alle Spieler erfahren es, danach wird neu geladen */
    closeRoom() {
      this.pvAbort();
      this.bcast({ t: 'closed' });
      this.removeLocalPlayer(true);
      if (VD.music) VD.music.leave();
      setTimeout(() => { try { this.net && this.net.close(); } catch { /* ignore */ } location.href = location.pathname; }, 350);
    }

    /* ---------- Einstellungen ---------- */
    setSetting(k, v) { this.settings[k] = v; VD.store.set('settings', this.settings); }

    /* ---------- Host-Steuerung ---------- */
    hostNext() { if (this.gate) { this.gate.open('next'); VD.sfx.play('click'); } else this.pending = 'next'; }
    hostEnd() { if (this.state !== 'playing') return; if (this.gate) this.gate.open('end'); else this.pending = 'end'; }

    progress() { if (this.checkFn) this.checkFn(); }

    async waitPhase(o) {
      const gate = (this.gate = new VD.Gate());
      this.checkFn = o.check || null;
      const t0 = Date.now();
      if (this.pending) { const r = this.pending; this.pending = null; if (r !== 'next' || o.allowNext !== false) gate.open(r); }
      else if (o.check) o.check();
      while (!gate.done) {
        const lim = o.deadline ? o.deadline() : t0 + o.ms;
        const now = Date.now();
        if (now >= lim) { gate.open('timeout'); break; }
        await gate.wait(Math.min(200, lim - now));
        if (o.onTick) o.onTick(Date.now() - t0);
      }
      this.gate = null; this.checkFn = null;
      const r = gate.value;
      if (r === 'end') throw END;
      return r;
    }

    /* ---------- Spiel ---------- */
    /* saved: gespeicherter Stand, der fortgesetzt wird (Knopf „Weitermachen“ in der Lobby) */
    async startGame(saved) {
      // Ein zweiter Klick, während noch auf das Mikrofon gewartet wird, darf kein zweites Spiel starten
      if (this._starting || this.state !== 'lobby') return;
      const pack = saved ? this.savePack(saved) : VD.Packs.current();
      if (!pack) { VD.toast(VD.t('Lade zuerst ein Dub-Pack in die Lobby.'), 'warn'); return; }
      if (saved && VD.Packs.current() !== pack) VD.Packs.select(pack.id);
      let recs, give = null;
      this._starting = true;
      try {
        // Der Host spielt automatisch mit, außer er hat sich selbst entfernt
        if (!this.local && !this._optOut) await this.addLocalPlayer();
        recs = this.list().filter((p) => p.connected && p.canRecord);
        if (!recs.length) { VD.toast(VD.t('Mindestens ein Spieler mit Mikrofon wird gebraucht.'), 'warn'); return; }
        await VD.audio.ensure();
        if (saved) {
          give = await this.askMissing(saved, recs); if (!give) return;               // abgebrochen
          recs = this.list().filter((p) => p.connected && p.canRecord);               // während der Frage kann jemand gekommen oder gegangen sein
          if (!recs.length) { VD.toast(VD.t('Mindestens ein Spieler mit Mikrofon wird gebraucht.'), 'warn'); return; }
        }
      } finally { this._starting = false; }
      if (this.state !== 'lobby') return;
      this.pvAbort();   // eine laufende Vorschau endet überall, bevor die Runde beginnt
      this.state = 'playing'; this.pending = null;
      this.list().forEach((p) => { p.active = p.connected; p.skipped = false; p.ready = false; p.assign = null; p.takes = new Map(); p.done = false; p.wantDone = false; p.loaded = false; p.loadFailed = false; p.assetsSent = false; p.prog = null; p.watchSent = null; p.watchLoaded = false; p.hasMix = false; p.mixLink = null; });
      this.onRosterChanged();
      this.save = null; this.saveJob = Promise.resolve(); this.saveWarned = false; this.roundTakes = new Map(); this.reserved = []; this.give = give; let broke = false;
      try {
        await this.playScene(pack, recs, saved || null);
      } catch (e) {
        if (e !== END) { broke = true; console.error(e); VD.toast(VD.t('Fehler im Spielablauf: {e}', { e: e && e.message }), 'warn'); }
      }
      this.stopAudio();
      await this.endSave(broke);
      this.backToLobby();
    }
    savePack(s) { return VD.Packs.list.find((p) => p.id === s.packId) || VD.Packs.list.find((p) => VD.Packs.sig(p) === s.sig) || null; }
    /* Runde vorbei: Bewusst gespeicherte und lange Stände bleiben, kurze Runden räumen hinter sich auf */
    async endSave(broke) {
      const s = this.save; if (!s) return;
      try {
        await this.saveMeta();
        if (!s.n || !(s.keep || s.long || broke)) await VD.Saves.remove(s.id);
      } catch (e) { console.warn('Stand abschließen', e); }
      this.save = null;
    }
    /* Knopf „Speichern & beenden“: letzte Aufnahmen einsammeln, Stand sichern, zurück in die Lobby */
    async hostSave() {
      if (this.state !== 'playing' || !this.save || this._saving) return;
      const save = this.save, pack = this.scene.pack, takes = this.roundTakes; this._saving = true; save.keep = true;
      try {
        const ps = this.list().filter((p) => p.assign && p.connected && p.loaded); ps.forEach((p) => { p.flushed = false; p.link.send({ t: 'flush' }); });
        const t0 = Date.now(); while (Date.now() - t0 < 10000 && ps.some((p) => p.connected && !p.flushed)) await VD.sleep(60);
        await this.saveMeta();
        const there = await VD.Saves.get(save.id); if (!there) throw new Error('save');
        const lines = await VD.Saves.takeLines(save.id); if (this.saveWarned && lines.length < takes.size) throw new Error('save');
        VD.toast(VD.t('Stand gespeichert. In der Lobby geht es mit „Weitermachen“ genau hier weiter.'), 'ok');
        if (!pack.stored) VD.toast(VD.t('Dieses Pack ist nicht dauerhaft gespeichert. Zum Weitermachen nach dem Schließen musst du es noch einmal laden.'), 'warn');
        this._saving = false; if (this.save === save && this.phase === 'play') this.hostEnd();
      } catch (e) { console.warn('Speichern', e); this._saving = false; VD.toast(VD.t('Der Spielstand kann nicht gesichert werden (Speicher voll oder gesperrt?).'), 'warn'); }
    }

    stopAudio() {
      if (this.curPlay) { this.curPlay.stop(); this.curPlay = null; }
      if (this.fvideo) { try { this.fvideo.pause(); } catch { /* ignore */ } }
    }

    /* Szenen-Info an einen Spieler; die Medien folgen, sobald sein Gerät sagt, was es abspielen kann */
    sendScene(p) {
      const sc = this.scene;
      p.loaded = false; p.loadFailed = false; p.assetsSent = false;
      p.link.send({
        t: 'scene', id: sc.id, title: sc.title, author: sc.author, chars: p.assign.chars, lazy: !!sc.long, tr: VD.Translate.ok(),
        videoMime: Scene.videoMime(sc.pack), videoSize: sc.pack.video.size, videoKey: videoKey(sc.pack),
        lines: p.assign.lineIdx.map((i) => { const l = sc.lines[i]; return { i, caption: l.caption, own: sc.pack.lines[i].own, char: l.char, ts: l.ts, s0: l.s0, s1: l.s1, os: l.os, ph: l.ph, have: !!(p.takes && p.takes.has(i)), pk: sc.long ? undefined : l._pk || (l._pk = Scene.peaks(l, 160)) }; })
      });
      this.setPlayerPhase(p, { t: 'phase', phase: 'load' });
    }
    setPlayerPhase(p, msg) { if (p.connected) p.link.send(msg); }

    async sendAssets(p, video, cached) {
      const sc = this.scene, link = p.link, ok = () => this.scene === sc && p.link === link && p.connected;   // Runde beendet oder neu verbunden: aufhören
      try {
        // Lange Szene: Zeilen holt sich das Gerät einzeln, wenn es sie braucht (onNeed)
        if (!sc.long) for (const i of p.assign.lineIdx) {
          const l = sc.lines[i]; if (!ok()) return;
          if (l.imgBlob) await link.sendBlob('img', { i, sc: sc.id, mime: l.imgBlob.type || 'image/png' }, l._img || (l._img = new Uint8Array(await l.imgBlob.arrayBuffer())));
          await link.sendBlob('orig', { i, sc: sc.id, sr: 16000 }, l._orig || (l._orig = Scene.origBytes(sc, l)));
          if (ok() && p.takes.has(i)) await this.sendTake(p, i);
        }
        if (!ok()) return;
        // Das Gerät des Hosts liest das Video direkt aus dem Pack: keine Kopie, keine Größengrenze
        if (p.isLocal && this.local) { if (video) this.local.ctrl.useVideo(sc.pack.video, Scene.videoMime(sc.pack)); p.link.send({ t: 'assets_end', video: !!video }); return; }
        if (video && sc.pack.video.size <= CFG.limits.maxBlobBytes && !(await this.preDone(p, sc.pack)) && !cached) await link.sendBlob('video', { sc: sc.id, mime: sc.pack.video.type || Scene.videoMime(sc.pack) }, await this.videoBytes(sc.pack));
        if (ok()) link.send({ t: 'assets_end', video: !!video && sc.pack.video.size <= CFG.limits.maxBlobBytes });
      } catch (e) {
        // Nicht 90 s auf das Gerät warten: Es schaut diese Runde zu
        console.warn('Medien senden', e); if (!ok()) return;
        p.loadFailed = true;
        VD.toast(VD.t('Die Szene konnte nicht an {name} geschickt werden. {name} schaut diese Runde zu.', { name: p.name }), 'warn');
        this.progress(); if (this.updateLoad) this.updateLoad();
      }
    }

    async sendTake(p, i) { const link = p.link, sc = this.scene.id, x = await p.takes.get(i).load(); if (x) await link.sendBlob('mytake', { i, sc, sr: SR }, new Uint8Array(VD.f32ToI16(x).buffer)); }
    /* Lange Szene: Standbild, Originalton und (beim Fortsetzen) die eigene Aufnahme einer Zeile nachliefern */
    onNeed(p, m) {
      const sc = this.scene, i = m.i;
      if (!sc || !sc.long || !p.assign || !Number.isInteger(i) || !p.assign.lineIdx.includes(i)) return;
      if (p.needLink !== p.link) { p.needLink = p.link; p.need = new Set(); }   // neu verbunden: alte, abgebrochene Anfragen zählen nicht
      const q = p.need; if (q.has(i) || q.size > 12) return; q.add(i);
      const link = p.link, ok = () => this.scene === sc && p.link === link && p.connected;
      p.needJob = (p.needJob || Promise.resolve()).then(async () => {
        try {
          if (!ok()) return;
          const l = sc.lines[i];
          if (l.imgBlob) await link.sendBlob('img', { i, sc: sc.id, mime: l.imgBlob.type || 'image/png' }, new Uint8Array(await l.imgBlob.arrayBuffer()));
          if (ok()) await link.sendBlob('orig', { i, sc: sc.id, sr: SR, pk: l._pk }, await Scene.origBytesLong(sc, l));
          if (ok() && m.take && p.takes.has(i)) await this.sendTake(p, i);
        } catch (e) { console.warn('Zeile nachliefern', e); if (ok()) link.send({ t: 'needfail', i }); } finally { q.delete(i); }
      });
    }

    /* Zuschauer bekommen nur, was sie zum Mitschauen brauchen: Szenen-Infos ohne Zeilen, ein Standbild, das Video und
       (sobald es fertig ist) den Ton des Ergebnisses. Startet schon während der Aufnahme, damit das Video rechtzeitig da ist. */
    sendWatch(p) {
      const sc = this.scene;
      if (!sc || p.assign || p.isLocal || !p.connected || p.watchSent === sc.id) return;
      p.watchSent = sc.id; p.assetsSent = false; p.watchLoaded = false; p.hasMix = false;
      p.link.send({ t: 'scene', watch: true, id: sc.id, title: sc.title, author: sc.author, chars: [], lines: [],
        videoMime: Scene.videoMime(sc.pack), videoSize: sc.pack.video.size, videoKey: videoKey(sc.pack) });
    }
    async sendWatchAssets(p, video, cached) {
      const sc = this.scene, link = p.link, ok = () => this.scene === sc && p.link === link && p.connected;
      try {
        const still = sc.lines.find((l) => l.imgBlob);
        if (still) await link.sendBlob('img', { i: still.idx, sc: sc.id, still: true, mime: still.imgBlob.type || 'image/png' }, still._img || (still._img = new Uint8Array(await still.imgBlob.arrayBuffer())));
        const withVideo = !!video && sc.pack.video.size <= CFG.limits.maxBlobBytes;
        if (withVideo && !(await this.preDone(p, sc.pack)) && !cached && ok()) await link.sendBlob('video', { sc: sc.id, mime: sc.pack.video.type || Scene.videoMime(sc.pack) }, await this.videoBytes(sc.pack));
        if (!ok()) return;
        // Ist das Ergebnis schon fertig, kommt der Ton gleich mit; sonst schickt finalPhase ihn später
        if (this.finalCtx && this.finalCtx.scene === sc) await this.sendMix(p);
        p.watchLoaded = true;
        link.send({ t: 'assets_end', video: withVideo });
      } catch (e) { console.warn('Medien für Zuschauer', e); }
    }

    /* ---------- Gemeinsame Pack-Vorschau (nur in der Lobby) ----------
       Eigener Zustand this.pv, unabhängig von Spielzustand, Zuteilung, Aufnahmen und Pack-Auswahl. Die Anzeige beim Host steht in
       js/preview.js, die Anzeige am Handy in js/pvclient.js. ui: { change(), timeout(), abort() } der Host-Anzeige. */
    pvBegin(pack, scene, ui) {
      if (this.pv || this.state !== 'lobby') return null;
      const members = new Map();
      this.list().forEach((p) => { if (p.connected && !p.isLocal && p.link) members.set(p.pid, { p, link: p.link, caps: false, ready: false }); });
      if (!members.size || scene.long) return null;   // ein ganzer Film ist zu groß zum Verschicken
      const bytes = new Uint8Array(VD.f32ToI16(Scene.previewMix(scene)).buffer);
      if (bytes.length > CFG.limits.maxBlobBytes) return null;   // zu lang zum Verschicken: nur auf diesem Bildschirm
      const vsize = pack.video && pack.video.size <= CFG.limits.maxBlobBytes ? pack.video.size : 0;
      const cur = VD.Packs.current();
      const pv = this.pv = { id: VD.uid(), pack, scene, bytes, vsize, members, ui, curId: cur ? cur.id : null, timer: 0 };
      members.forEach((mb) => mb.link.send({
        t: 'pv_start', id: pv.id, title: pack.name, dur: scene.dur, videoMime: Scene.videoMime(pack), videoSize: vsize, videoKey: videoKey(pack),
        lines: scene.lines.map((l) => ({ i: l.idx, caption: l.caption, own: pack.lines[l.idx].own, char: l.char, ts: l.ts, dur: l.dur, hasImg: !!l.imgBlob }))
      }));
      pv.timer = setTimeout(() => { if (this.pv === pv && ui && ui.timeout) ui.timeout(); }, CFG.game.previewWaitMs);
      return pv;
    }
    pvStatus() { const pv = this.pv; if (!pv) return null; let ready = 0; pv.members.forEach((m) => { if (m.ready) ready++; }); return { ready, total: pv.members.size }; }
    pvChanged() { const pv = this.pv; if (pv && pv.ui && pv.ui.change) pv.ui.change(); }
    pvMemberLost(p) { const pv = this.pv; if (pv && pv.members.delete(p.pid)) this.pvChanged(); }
    pvOnCaps(p, m) {
      const pv = this.pv, mb = pv && pv.members.get(p.pid);
      if (!mb || mb.link !== p.link || m.id !== pv.id || mb.caps) return;
      mb.caps = true;
      this.pvSend(pv, mb, m.video === true && pv.vsize > 0, m.cached === true);
    }
    pvOnReady(p, m) {
      const pv = this.pv, mb = pv && pv.members.get(p.pid);
      if (!mb || mb.link !== p.link || m.id !== pv.id || !mb.caps || mb.ready) return;
      mb.ready = true; this.pvChanged();
    }
    /* Bilder, Ton und (falls nötig) das Video an ein Handy. Das Video geht über dieselbe Übertragung und denselben Zwischenspeicher am
       Handy (Schlüssel wie beim Spielstart), so wird es in der echten Runde nicht noch einmal geschickt. */
    async pvSend(pv, mb, video, cached) {
      const p = mb.p, link = mb.link, sc = pv.scene;
      const alive = () => this.pv === pv && pv.members.get(p.pid) === mb && p.connected && p.link === link;
      try {
        for (const l of sc.lines) {
          if (!l.imgBlob) continue;
          if (!alive()) return;
          await link.sendBlob('pvimg', { pv: pv.id, i: l.idx, mime: l.imgBlob.type || 'image/png' }, l._img || (l._img = new Uint8Array(await l.imgBlob.arrayBuffer())));
        }
        if (!alive()) return;
        await link.sendBlob('pvmix', { pv: pv.id, sr: 16000 }, pv.bytes);
        if (video && !(await this.preDone(p, pv.pack)) && !cached) {
          if (!alive()) return;
          await link.sendBlob('pvvideo', { pv: pv.id, mime: pv.pack.video.type || Scene.videoMime(pv.pack), key: videoKey(pv.pack) }, await this.videoBytes(pv.pack));
        }
        if (!alive()) return;
        link.send({ t: 'pv_end', id: pv.id });
      } catch (e) { console.warn('Vorschau senden', e); this.pvMemberLost(p); }
    }
    /* Gemeinsamer Start: jeder bekommt „in X ms“ abzüglich seiner halben Laufzeit (wie bei „Nochmal ansehen“). Liefert den Vorlauf für den Host. */
    pvPlay(pos) {
      const pv = this.pv, ms = CFG.game.replayDelayMs;
      if (!pv) return ms;
      clearTimeout(pv.timer);
      pv.members.forEach((mb) => { if (mb.p.connected && mb.p.link === mb.link) mb.link.send({ t: 'pv_play', id: pv.id, pos, in: Math.max(300, Math.round(ms - (mb.link.rtt || 0) / 2)) }); });
      return ms;
    }
    pvPause(pos) {
      const pv = this.pv; if (!pv) return;
      pv.members.forEach((mb) => { if (mb.p.connected && mb.p.link === mb.link) mb.link.send({ t: 'pv_pause', id: pv.id, pos }); });
    }
    /* Ende der Vorschau (Schließen, „nur für mich“, Abbruch): alle Handys räumen auf, der Zustand ist weg */
    pvClose() {
      const pv = this.pv; if (!pv) return;
      this.pv = null; clearTimeout(pv.timer);
      pv.members.forEach((mb) => { try { if (mb.p.connected && mb.p.link === mb.link) mb.link.send({ t: 'pv_close', id: pv.id }); } catch { /* ignore */ } });
    }
    pvAbort() { const pv = this.pv; if (!pv) return; if (pv.ui && pv.ui.abort) pv.ui.abort(); this.pvClose(); }

    /* Das Video wird nur einmal eingelesen, auch wenn mehrere Handys es brauchen (spart bis zu 80 MB Speicher pro Handy); gemerkt wird nur das letzte */
    videoBytes(pack) {
      if (!this._video || this._video.pack !== pack) this._video = { pack, job: pack.video.arrayBuffer().then((b) => new Uint8Array(b)) };
      return this._video.job;
    }

    /* ---------- Video schon in der Lobby verschicken ----------
       Über eine normale Leitung dauert das Video am längsten. Kurz nachdem ein Pack gewählt ist, geht es deshalb im Hintergrund an alle,
       die es noch nicht haben. p.pre = { link, pack, job }: job liefert true, wenn das Video ganz angekommen ist. */
    preVideo() {
      const pk = this.state === 'lobby' ? VD.Packs.current() : null;
      if (this._prePack !== pk) { this._prePack = pk; clearTimeout(this._preT); this._preT = 0; if (pk) this._preT = setTimeout(() => { this._preT = 0; this.preVideo(); }, 2000); }   // beim Durchklicken nicht jedes Pack verschicken
      if (!pk || this._preT || !pk.video || pk.video.size > CFG.limits.maxBlobBytes || Scene.isLong(pk)) return;
      for (const p of this.connected()) {
        if (p.isLocal || (p.pre && p.pre.link === p.link && p.pre.pack === pk)) continue;
        p.pre = { link: p.link, pack: pk, job: null };
        p.link.send({ t: 'pre', key: videoKey(pk), mime: Scene.videoMime(pk) });
      }
    }
    onPreCaps(p, m) {
      const pre = p.pre; if (!pre || pre.job || m.want !== true || m.key !== videoKey(pre.pack) || this.state !== 'lobby' || (this.pv && this.pv.pack === pre.pack)) return;
      const alive = () => p.link === pre.link && p.pre === pre && (this.scene ? this.scene.pack : VD.Packs.current()) === pre.pack;
      // Kleiner Puffer: Nachrichten der Lobby kommen trotzdem sofort durch
      pre.job = this.videoBytes(pre.pack).then((b) => pre.link.sendBlob('prevideo', { key: m.key, mime: pre.pack.video.type || Scene.videoMime(pre.pack) }, b, { alive, buf: 262144 })).catch((e) => { console.warn('Video im Voraus', e); return false; });
    }
    /* Ist das Video schon in der Lobby an dieses Gerät gegangen (oder noch unterwegs)? Dann darauf warten statt es noch einmal zu schicken. */
    async preDone(p, pack) {
      const pre = p.pre; if (!pre || !pre.job || pre.link !== p.link || pre.pack !== pack) return false;
      const ok = await pre.job; if (p.pre === pre) p.pre = null;   // gilt nur einmal: vor der nächsten Runde wird neu gefragt
      return ok;
    }

    sendProgress() {
      if (!this.scene || this.state !== 'playing') return;
      clearTimeout(this._progT);
      this._progT = setTimeout(() => {
        const list = this.list().filter((p) => p.assign && p.active).map((p) => ({ pid: p.pub, name: p.name, emoji: p.emoji, color: p.color, done: !!p.done, cur: p.prog ? p.prog.cur : 1, total: p.assign.lineIdx.length, chars: p.assign.chars }));
        this.bcast({ t: 'prog_all', list });
      }, 120);
    }

    async playScene(pack, recs, saved) {
      // 1) Szene vorbereiten
      this.showStage('prep', () => VD.h('div', { class: 'boot center' }, VD.h('span', { class: 'spinner big' }), VD.h('p', { class: 'lead', id: 'prep-t', text: VD.t('Szene wird vorbereitet …') })));
      let scene;
      try { scene = await VD.Scene.build(pack, (t) => { const el = VD.$('#prep-t'); if (el) el.textContent = t; }); }
      catch (e) { console.error(e); VD.toast(VD.t('Das Pack lässt sich nicht abspielen: {e}', { e: e && e.message ? e.message : e }), 'warn'); throw END; }
      this.scene = scene;
      await this.setupRound(scene, recs, saved);
      recs.forEach((p) => { if (p.assign && !p.assign.lineIdx.length) p.assign = null; });   // mehr Spieler als Zeilen: Rest schaut zu
      const actives = this.list().filter((p) => p.active);

      // 2) Medien verteilen
      this.setPhase('load', {}, (p) => (p.assign ? {} : WATCH));
      this.viewLoad(scene);
      for (const p of actives) if (p.assign && p.connected) this.sendScene(p);
      for (const p of this.list()) if (!p.assign && p.connected) { this.sendWatch(p); }
      this.sendProgress();
      await this.waitPhase({
        ms: CFG.game.loadTimeoutMs,
        check: () => { if (actives.filter((p) => p.assign && p.connected).every((p) => p.loaded || p.loadFailed)) this.gate && this.gate.open('all'); },
        onTick: () => this.updateLoad && this.updateLoad()
      });
      const ready = actives.filter((p) => p.assign && p.connected && p.loaded);
      if (!ready.length) { VD.toast(VD.t('Kein Gerät konnte die Szene laden.'), 'warn'); throw END; }

      // 3) Jeder nimmt in seinem eigenen Tempo auf
      this.setPhase('play', {}, (p) => (!p.assign ? WATCH : p.loaded ? {} : p.loadFailed ? LOAD_FAILED : { phase: 'load' }));
      this.viewPlay(scene);
      VD.sfx.play('whoosh');
      await this.waitPhase({
        deadline: () => Infinity,
        // Wer kurz weg ist (Funkloch, Bildschirm gesperrt), wird abgewartet; der Host kann ihn überspringen (this.skipAway)
        check: () => { const w = this.list().filter((p) => p.assign && p.loaded && (p.connected || !p.skipped)); if (!w.length || w.every((p) => p.done)) this.gate && this.gate.open('all'); }
      });
      await this.waitPhase({ ms: 1200, allowNext: false });

      // 4) Gemeinsames Ergebnis (so oft ansehen, wie ihr wollt); auch wer später fertig geladen hat, ist dabei
      await this.finalPhase(scene, this.list().filter((p) => p.assign && p.loaded));
    }

    /* Zeilen verteilen (neu oder wie im Stand) und den Spielstand anlegen, in den ab jetzt jede Aufnahme geschrieben wird */
    async setupRound(scene, recs, saved) {
      const done = new Set();
      if (saved) {
        try { (await VD.Saves.takeLines(saved.id)).forEach((i) => { if (i >= 0 && i < scene.lines.length) done.add(i); }); }
        catch (e) { console.warn('Stand lesen', e); VD.toast(VD.t('Der gespeicherte Stand lässt sich nicht lesen.'), 'warn'); throw END; }
        this.reserved = Scene.assignSaved(scene, recs, saved.groups, done, this.give);
        for (const i of done) {
          let take;
          if (scene.long) { const k = await VD.Saves.getTake(saved.id, i); if (!k) { done.delete(i); continue; } take = { n: k.length, load: async () => { const d = await VD.Saves.getTake(saved.id, i); return d ? VD.i16ToF32(d) : null; } }; }
          else { const d = await VD.Saves.getTake(saved.id, i); if (!d) { done.delete(i); continue; } const raw = VD.i16ToF32(d); take = { n: raw.length, raw, saved: true, load: async () => raw }; }
          this.roundTakes.set(i, take); const p = recs.find((x) => x.assign.lineIdx.includes(i)); if (p) p.takes.set(i, take);
        }
        recs.forEach((p) => { if (p.assign.lineIdx.length && p.assign.lineIdx.every((i) => done.has(i))) { p.wantDone = true; p.done = true; } });
      } else Scene.assign(scene, recs, this.settings.assign, this.wishOn());
      const pk = scene.pack, now = Date.now();
      this.save = Object.assign(saved || { id: 's_' + VD.uid(), created: now, keep: false }, { packId: pk.id, sig: VD.Packs.sig(pk), packName: pk.name, long: !!scene.long, updated: now, total: scene.lines.length, n: done.size,
        groups: recs.filter((p) => p.assign && p.assign.lineIdx.length).map((p) => ({ pid: p.pid, name: p.name, emoji: p.emoji, local: !!p.isLocal, lineIdx: p.assign.lineIdx.slice() })).concat(this.reserved) });
      if (saved) this.save.keep = true;
      try { await VD.Saves.put(this.save); } catch (e) { console.warn('Stand anlegen', e); this.save = null; if (scene.long) VD.toast(VD.t('Der Spielstand kann nicht gesichert werden (Speicher voll oder gesperrt?).'), 'warn'); }
      if (this.save && !pk.stored && scene.long) VD.toast(VD.t('Dieses Pack ist nicht dauerhaft gespeichert. Zum Weitermachen nach dem Schließen musst du es noch einmal laden.'), 'warn');
      if (this.save && scene.long) VD.Saves.persist();
    }

    /* Ergebnis einer langen Szene: Ton wird beim Abspielen gerechnet, mit Pause und Springen, nur auf dem Bildschirm des Hosts */
    async finalLong(scene, recs) {
      const src = Scene.finalSource(scene, this.roundTakes);
      this.finalCtx = { scene, recs, src, bytes: null };
      this.setPhase('final', { title: scene.title, noMix: true });
      this.viewFinal(scene); this.finalInfo(recs.concat(this.absentCast()));
      const ctl = this.finalRefs.longCtl, lp = (this.longPlay = new VD.LongPlayer({ video: this.fvideo, src, onChange: () => { ctl.sync(); this.updateBar(); } }));
      ctl.sync(); lp.play(0);
      try {
        for (;;) {
          const r = await this.waitPhase({ deadline: () => Infinity });
          if (r === 'lobby') return;
          if (r === 'next') lp.toggle(); else if (r === 'again') lp.play(0);
        }
      } finally { lp.destroy(); this.longPlay = null; }
    }

    async finalPhase(scene, players) {
      const recs = players.filter((p) => p.assign);
      try { await VD.Video.ready(Scene.videoMime(scene.pack)); } catch { /* ohne Video weiter */ }   // lädt bei Ogg-Videos den Ersatz-Player; nach einem Neuladen fehlte er sonst
      if (scene.long) return this.finalLong(scene, recs);
      const mix = Scene.finalMix(scene, this.roundTakes);      // einmal berechnen: für die Handys, jede Wiederholung und den Export
      const bytes = new Uint8Array(VD.f32ToI16(mix).buffer);
      this.finalCtx = { scene, recs, mix, bytes };
      // Jeder Spieler (auch Zuschauer, deren Video schon da ist) bekommt den fertigen Ton und schaut die Szene selbst an
      for (let k = 0; k < 3; k++) {   // mehrmals: Wer währenddessen neu verbunden oder erst fertig geladen hat, bekommt ihn auch noch
        const to = this.list().filter((p) => p.connected && !p.isLocal && p.link && p.mixLink !== p.link && (p.assign ? p.loaded : p.watchLoaded));
        if (!to.length) break;
        await Promise.all(to.map((p) => this.sendMix(p).catch((e) => console.warn('Mix senden', e))));
      }
      this.setPhase('final', { title: scene.title });
      this.viewFinal(scene); this.finalInfo(recs.concat(this.absentCast()));
      // Abspielen, Pause und Springen gelten für alle Geräte gemeinsam, außer bei „Nur für mich ansehen“
      const ctl = this.finalRefs.longCtl, sp = new VD.ScenePlayer({ video: this.fvideo, buf: VD.audio.fromFloat(mix, SR), onChange: () => { ctl.sync(); this.updateBar(); } });
      let solo = false;
      const start = (from) => {
        const at = from > sp.dur - 0.1 ? 0 : from, ms = at > 0 ? CFG.game.seekDelayMs : CFG.game.replayDelayMs;
        sp.play(at, !solo && this.announceReplay({ t: 'replay', from: at }, ms) ? ms : null);
      };
      const halt = (at) => { sp.pause(at); if (!solo) this.announceReplay({ t: 'replay_pause', at: sp.at }); };
      this.longPlay = { get pos() { return sp.pos; }, get dur() { return sp.dur; }, get playing() { return sp.playing; }, play: start, toggle: () => (sp.playing ? halt() : start(sp.pos)), seek: (t) => (sp.playing ? start(t) : halt(t)) };
      ctl.sync(); start(0);
      try {
        for (;;) {
          const r = await this.waitPhase({ deadline: () => Infinity });
          if (r === 'lobby') return;
          if (r === 'next') this.longPlay.toggle(); else if (r === 'again' || r === 'solo') { solo = r === 'solo'; start(0); }
        }
      } finally { sp.destroy(); this.longPlay = null; }
    }

    /* Nachricht an alle Geräte, die mitschauen. ms: gemeinsamer Start; jeder bekommt „in X ms“, abzüglich seiner halben Laufzeit. Liefert die Zahl der Geräte. */
    announceReplay(msg, ms) {
      let n = 0;
      for (const p of this.list()) {
        if (!p.connected || p.isLocal || !p.link || !(p.assign ? p.loaded : p.hasMix)) continue;
        try { p.link.send(ms ? Object.assign({}, msg, { in: Math.max(200, Math.round(ms - (p.link.rtt || 0) / 2)) }) : msg); n++; } catch { /* ignore */ }
      }
      return n;
    }

    hostLobby() { if (this.gate) this.gate.open('lobby'); else this.pending = 'lobby'; }
    hostAgain() { if (this.gate) this.gate.open('again'); }
    hostSolo() { if (this.gate) this.gate.open('solo'); }

    backToLobby() {
      this.state = 'lobby'; this.phase = 'lobby'; this.scene = null;
      this.list().forEach((p) => { p.ready = false; p.active = true; p.assign = null; p.takes = new Map(); p.done = false; p.wantDone = false; p.prog = null; p.watchSent = null; p.watchLoaded = false; p.hasMix = false; });
      this.lastPhase = { t: 'phase', phase: 'lobby' };
      this.bcast(this.lastPhase);
      this.onRosterChanged();
      this.roundTakes = new Map();
      this.finalCtx = null; this.playCards = null; this.reserved = [];              // Ergebnis-Ton und Szene freigeben
      if (this.fvideo) VD.Video.dispose(this.fvideo);
      if (this.fvideoUrl) { URL.revokeObjectURL(this.fvideoUrl); this.fvideoUrl = null; }
      this.fvideo = null;
      this.gotoLobby();
    }
  };
})();
