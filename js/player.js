/* Spieler-Oberfläche (Handy bzw. lokaler Mitspieler am Host-PC).
   Jeder Spieler bekommt seine Zeilen und arbeitet sie in eigenem Tempo ab:
   Standbild -> "Original" (Szene mit Originalton + Text) -> "Aufnahme" (stumm, du sprichst) -> "Mein Take" -> "Weiter". */
(function () {
  const VD = (window.VD = window.VD || {});
  const A = window.VDA;
  const h = VD.h;
  const SR = A.SR;
  const G = window.VD_CONFIG.game;
  const TAIL_MS = G.recTailMs;  // Nachlauf nach dem Ende der Zeile (config.js)
  const DEFAULT_LAT_MS = 60;   // typische Mikrofon-Verzögerung, falls der Browser keine nennt
  const FXL = { none: () => VD.t('Keiner'), low: () => VD.t('Tief'), high: () => VD.t('Hoch'), robot: () => VD.t('Roboter'), echo: () => VD.t('Echo'), phone: () => VD.t('Telefon'), reverb: () => VD.t('Hall'),
    villain: () => VD.t('Bösewicht'), possessed: () => VD.t('Besessen'), possessed2: () => VD.t('Besessen 2'), door: () => VD.t('Hinter der Tür'), thoughts: () => VD.t('Gedanken'), film: () => VD.t('Alter Film'), water: () => VD.t('Unter Wasser'), radio: () => VD.t('Funkgerät'), mega: () => VD.t('Megafon') };
  const FX_ORDER = Object.keys(FXL), PITCH_MAX = 12;   // Regler: Halbtöne nach oben und unten
  const rate = (sr, d) => (Number.isInteger(sr) && sr >= 8000 && sr <= 96000 ? sr : d);   // Abtastrate vom Host prüfen

  /* Liegt die Aufnahme bearbeitbar vor (gesprochen, und die Fassung ohne Effekt ist auf diesem Gerät)? */
  const canEdit = (t) => !!(t && t.base && !t.silent);
  /* Welcher Teil der Aufnahme hat einen Stimmeffekt? null = keiner oder die ganze. mark: gemerkt, wenn die Aufnahme selbst nur noch beim Host liegt */
  const fxMark = (t) => (t && (t.mark || (t.fx !== 'none' && t.range))) || null;
  /* Eine Kurve (Werte 0 bis 1) als gespiegelte Wellenform zeichnen */
  function waveArea(g, arr, cw, ch, fill, stroke) {
    if (!arr || !arr.length) return;
    const n = arr.length, mid = ch / 2;
    g.beginPath(); g.moveTo(0, mid);
    for (let i = 0; i < n; i++) g.lineTo(((i + 0.5) / n) * cw, mid - Math.max(1, arr[i] * (mid - 3)));
    g.lineTo(cw, mid);
    for (let i = n - 1; i >= 0; i--) g.lineTo(((i + 0.5) / n) * cw, mid + Math.max(1, arr[i] * (mid - 3)));
    g.closePath(); g.fillStyle = fill; g.fill(); g.strokeStyle = stroke; g.lineWidth = 1; g.stroke();
  }

  VD.Controller = class {
    constructor(root, opt) {
      this.root = root; this.mic = opt.mic; this.profile = opt.profile; this.local = !!opt.local;
      this.onKicked = opt.onKicked || (() => {}); this.onAttention = opt.onAttention || (() => {}); this.onBig = opt.onBig || (() => {}); this.onLeave = opt.onLeave || (() => {}); this.room = opt.room || null;
      this.canRecord = !!opt.mic; this.phase = 'lobby';
      if (this.mic) this.mic.onLost = () => this.checkMic();
      this.pvc = new VD.PvClient(this);   // gemeinsame Pack-Vorschau vom Host (js/pvclient.js)
      this.ready = false; this.players = [];
      this.resetScene();
      this.top = h('header', { class: 'pc-top' });
      this.body = h('main', { class: 'pc-body' });
      this.offlineTxt = h('p', { role: 'status', 'aria-live': 'polite', text: VD.t('Verbindung verloren – verbinde neu …') });
      this.offlineBtn = h('button', { class: 'btn sm', type: 'button', hidden: true }, VD.t('Erneut versuchen'));
      this.offlineSpin = h('span', { class: 'spinner' });
      this.offline = h('div', { class: 'pc-offline', hidden: true }, this.offlineSpin, this.offlineTxt, this.offlineBtn);
      this.micBar = h('div', { class: 'pc-offline pc-micfix', hidden: true }, h('p', { text: VD.t('Das Mikrofon wurde angehalten. Tippe, um es wieder zu starten.') }),
        h('button', { class: 'btn sm primary', type: 'button', onclick: () => this.checkMic(true) }, VD.t('Mikrofon starten')));
      root.replaceChildren(this.top, this.body, this.offline, this.micBar);
      this.renderTop();
      this.viewKey = '';
      this.setView('wait', () => this.vWait(VD.t('Verbinde …')));
      // Wellenform passt sich sofort an, wenn das Design gewechselt oder das Fenster in der Größe geändert wird
      this.langOff = VD.onLang(() => this.relang());
      this._onRedraw = () => this.waveRender();
      document.addEventListener('vt-theme', this._onRedraw);
      window.addEventListener('resize', this._onRedraw);
    }

    resetScene() {
      this.stopAll();
      (this.imgUrls || []).forEach((u) => URL.revokeObjectURL(u));
      if (this.videoUrl) URL.revokeObjectURL(this.videoUrl);
      this.imgUrls = []; this.stillUrl = null; this.videoUrl = null; this.videoBlob = null; this.vAr = 0; this.mix = null; this.stopPremiere && this.stopPremiere();
      if (this.vEl) { VD.Video.dispose(this.vEl); this.vEl = null; }
      this.scene = null; this.sceneId = null; this.lines = []; this.cur = 0; this.takes = new Map();
      clearInterval(this._trTimer); this._trTimer = 0; this._trWait = null; this._trEl = null;
      this.finished = false; this.loaded = false; this.roster = []; this.ui = null; this.fin = null;
    }

    /* ---------- Verbindung ---------- */
    attach(link) {
      this.pvc.close();   // eine neue Verbindung nimmt nicht an einer laufenden Vorschau teil
      this.link = link;
      link.on('msg', (m) => this.onMsg(m));
      link.on('blob', (k, meta, bytes) => this.onBlob(k, meta, bytes));
      link.send({ t: 'hello', pid: this.profile.pid, name: this.profile.name, emoji: this.profile.emoji, color: this.profile.color, canRecord: this.canRecord, trl: this.trl(), sceneId: this.loaded ? this.sceneId : null, hasMix: !!this.mix, ver: 2 });
      this.setOffline(false);
      if (this.loaded) this.resync();
      this.checkMic();
      // Bildschirm wach halten (auch nach einem Tab-Wechsel, siehe VD.wake)
      if (!this.local) VD.wake.on();
    }
    /* state: false = online | 'retry' = verbinde neu | 'host' = Host nicht erreichbar, es wird weiter versucht | 'failed' = aufgegeben (Knopf) */
    setOffline(state, retry) {
      const was = this.offlineState;
      this.offlineState = state || false;
      this.offline.hidden = !state;
      this.offlineBtn.hidden = state !== 'failed';
      this.offlineSpin.hidden = state === 'failed';
      this.offlineBtn.onclick = retry || null;
      if (state) this.offlineTxt.textContent = state === 'host' ? VD.t('Der Host ist nicht erreichbar – ich versuche es weiter …')
        : state === 'failed' ? VD.t('Keine Verbindung zum Host. Prüfe dein Netz und versuche es erneut.') : VD.t('Verbindung verloren – verbinde neu …');
      if (state && !was) this.onLinkLost();
    }
    /* Verbindung weg: eine laufende Aufnahme wird verworfen (kein halbes Take), alles Fertige bleibt */
    onLinkLost() {
      const u = this.ui;
      if (!u || (this.busy !== 'rec' && this.busy !== 'cd') || this.stopping) return;
      this.stopAll(); this.setBusy(null);
      u.status.textContent = VD.t('Aufnahme verworfen, weil die Verbindung weg war. Bitte nimm sie nochmal auf.');
      this.sendProg('idle');
    }
    /* Mikrofon läuft noch? Sonst neu starten; braucht der Browser dafür eine Berührung, erscheint ein Knopf. fromTap: gleich wird aufgenommen, genauer prüfen. */
    checkMic(fromTap) { return this._micWork || (this._micWork = this.mendMic(fromTap).finally(() => { this._micWork = null; })); }
    async mendMic(fromTap) {
      const m = this.mic;
      if (!m || this.destroyed) return;
      const tr = m.stream && m.stream.getAudioTracks ? m.stream.getAudioTracks()[0] : null;
      let dead = !m.running || !tr || tr.readyState === 'ended' || m.bad || (fromTap && tr.muted);
      if (!dead) {
        this.micBar.hidden = true;
        if (VD.audio.ctx.state !== 'running') await VD.audio.ensure();   // das Handy hatte den Ton angehalten
        if (!fromTap || performance.now() - m.at < 400) return;
        const n = m.mark();
        for (let i = 0; i < 30 && m.mark() === n; i++) await VD.sleep(20);
        dead = m.mark() === n;                          // es kommt gar nichts mehr an
      }
      if (!dead || this.destroyed) return;
      try {
        m.stop();
        await m.start();
        if (this.destroyed) m.stop();
        this.micBar.hidden = true;
      } catch (e) { console.warn('Mikrofon neu starten', e); this.micBar.hidden = false; if (fromTap) VD.toast(VD.t('Mikrofon nicht aktiv'), 'warn'); }
    }
    send(m) { this.link && this.link.send(m); }

    /* Nach einem Verbindungsabbruch: alles Aufgenommene noch einmal schicken (der Host nimmt Doppeltes einfach an) */
    resync() {
      this.send({ t: 'loaded', id: this.sceneId });       // falls die Meldung beim Abbruch verloren ging
      for (const [i, t] of this.takes) if (!t.ack) this.uploadTake(i, t, true);   // Bestätigtes hat der Host schon
      this.lines.forEach((l) => { l.asked = false; }); if (this.ui) this.ensureLines();
      const open = this.lines.filter((l) => l.tr == null); if (open.length && this._caps && !(this.scene && this.scene.watch) && this.viaHost()) this.translateLines(open);   // Antworten gingen beim Abbruch verloren
      this.sendProg('idle');
      if (this.finished) this.send({ t: 'done' });
    }

    onMsg(m) {
      switch (m.t) {
        case 'welcome': this.pub = typeof m.pub === 'string' ? m.pub : this.pub; this.profile.color = m.color || this.profile.color; this.renderTop(); if (m.snap) this.onPhase(m.snap, true); break;
        case 'reject': this.onKicked(VD.t(m.reason || 'Beitritt nicht möglich.')); break;
        case 'kicked': this.onKicked(VD.t('Der Host hat dich aus dem Raum entfernt. Mit dem Raum-Code kannst du wieder beitreten.')); break;
        case 'closed': this.onKicked(VD.t('Der Host hat den Raum geschlossen.')); break;
        case 'lobby': this.players = m.players || []; this.lobbyChars = Array.isArray(m.chars) ? m.chars : []; this.lobbyPack = m.pack && typeof m.pack === 'object' ? m.pack : null; this.wishOn = m.wishOn !== false; this.setFxOn(m.fxOn !== false); if (!this.local && m.src) VD.Translate.prepare(m.src); if (this.phase === 'lobby') { this.updateLobbyList(); this.updatePack(); this.updateRoles(); } break;
        case 'phase': this.onPhase(m); break;
        case 'scene': this.onScene(m); break;
        case 'assets_end': this.onAssetsEnd(m); break;
        case 'pre': this.onPre(m); break;
        case 'pv_start': case 'pv_end': case 'pv_play': case 'pv_pause': case 'pv_close': this.pvc.msg(m); break;
        case 'got': { const t = this.takes.get(m.i); if (t && t.v === m.v) { t.ack = true; this.trim(); this.sentSync(); } break; }
        case 'needfail': { const l = this.lines.find((x) => x.i === m.i); if (l) { l.failed = true; this.lineReady(l); } break; }
        case 'trr': { const l = this.lines.find((x) => x.i === m.i); if (l && typeof m.s === 'string' && m.l === VD.lang) this.gotTr(l.caption, m.s.slice(0, 400)); break; }
        case 'trw': if (this.scene) { this._trSeen = Date.now(); this.setTrWait(Number(m.p)); } break;
        case 'trfail': this.trLocally(); break;
        case 'flush': this.flush(); break;
        case 'replay': this.onReplay(VD.clamp(Number(m.in) || 1500, 200, 10000), VD.clamp(Number(m.from) || 0, 0, 1e5)); break;
        case 'replay_pause': this.onReplayPause(VD.clamp(Number(m.at) || 0, 0, 1e5)); break;
        case 'prog_all': this.roster = m.list || []; if (this.viewKey === 'submitted' || this.viewKey === 'spectate') this.updateRoster(); break;
        default: break;
      }
    }

    /* ---------- Szene laden ---------- */
    async onScene(m) {
      if (!this.local && VD.music) VD.music.where('game');   // auch beim Wiedereinstieg mitten in eine Runde
      this.pvc.close();
      const fresh = m.id !== this.sceneId;
      this.resetScene();
      this.scene = m; this.sceneId = m.id;
      // Jede neue Runde beginnt mit „Keiner“ (sonst bleibt ein Effekt aus Versehen an); eine erneute Übertragung derselben Szene ändert nichts
      if (fresh && !m.watch) { VD.store.set('voicefx', 'none'); VD.store.set('voicepitch', 0); this.fxPillSync(); }
      // Zeilen vom Host: nur erwartete Felder, Texte als Text, Anzahl begrenzt
      this.lines = (Array.isArray(m.lines) ? m.lines : []).slice(0, window.VD_CONFIG.limits.maxClipsPerPack).filter((l) => l && typeof l === 'object' && Number.isInteger(l.i)).map((l) => Object.assign({ img: null, orig: null }, l, { caption: VD.ownText(l) || (typeof l.caption === 'string' ? l.caption.slice(0, 500) : ''), char: typeof l.char === 'string' ? l.char.slice(0, 60) : '', tr: VD.ownText(l) ? '' : undefined }));
      this.videoMime = m.videoMime || '';
      this.lazy = !!m.lazy;                  // lange Szene: Bilder und Ton kommen Zeile für Zeile (ensureLines)
      this._caps = this.lines.filter((l) => l.tr == null).map((l) => l.caption).filter(Boolean); this._trWait = null; this._trLocal = false;
      // Zuschauer bleiben bei der Fortschrittsanzeige; die Medien laden im Hintergrund
      if (!m.watch) this.setView('load', () => this.vWait(VD.t('Szene wird geladen …')), true);
      this.canVideo = !!m.videoSize && (await VD.Video.ready(this.videoMime));
      if (this.scene !== m) return;
      // Video schon von einer früheren Runde auf diesem Gerät? Dann muss es nicht noch einmal übertragen werden
      let hit = null;
      if (this.canVideo && !this.local && m.videoKey) hit = await this.haveVideo(m.videoKey);
      if (this.scene !== m) return;
      this.pre = null;
      if (hit) { this.videoBlob = new Blob([hit.bytes], { type: hit.mime || 'video/ogg' }); this.videoUrl = URL.createObjectURL(this.videoBlob); const ar = VD.Video.aspect(new Uint8Array(hit.bytes)); if (ar > 0.3 && ar < 4) this.vAr = ar; }
      // Aufnahmen, die ein Neuladen überstanden haben (IndexedDB), wieder einsetzen
      if (this.room && !m.watch) {
        const has = new Set(this.lines.filter((l) => l.have).map((l) => l.i));
        const r = await VD.TakeStore.load(this.room, m.id, this.lazy ? (i) => !has.has(i) : null);   // lange Szene: was der Host schon hat, muss nicht in den Speicher
        if (this.scene !== m) return;
        if (r) {
          for (const [i, t] of r.takes) if (this.lines.some((l) => l.i === i)) this.takes.set(i, t);
          this.cur = Math.min(r.cur, Math.max(0, this.lines.length - 1));
          this.finished = !!r.fin && this.lines.every((l) => this.takes.has(l.i) || l.have);
        }
      }
      // Aufnahmen, die beim Host liegen (gespeicherter Stand oder Neuladen): Platzhalter, die Daten kommen bei Bedarf
      let old = 0;
      if (!m.watch) this.lines.forEach((l) => { if (l.have && !this.takes.has(l.i)) { this.takes.set(l.i, { data: null, base: null, remote: true, sent: true, ack: true, fx: 'none', sync: 0 }); old++; } });
      if (old && !this.cur) { const k = this.lines.findIndex((l) => !this.takes.has(l.i)); this.cur = k < 0 ? 0 : k; if (k < 0) this.finished = true; }   // bei der ersten offenen Zeile weitermachen
      if (!m.watch) this.translateLines(this.lines.slice(this.cur).concat(this.lines.slice(0, this.cur)));   // ab der aktuellen Zeile
      this.send({ t: 'caps', video: this.canVideo, cached: !!hit });
    }
    /* Das Video kommt schon in der Lobby (js/host.js, preVideo): Kann dieses Gerät es abspielen, und fehlt es noch? */
    async onPre(m) {
      const key = String(m.key || ''), con = navigator.connection; if (this.local || !key) return;
      const want = !(con && con.saveData) && (await VD.Video.ready(String(m.mime || ''))) && !(await this.haveVideo(key));
      this.send({ t: 'pre_caps', key, want });
    }
    async haveVideo(key) { return this.pre && this.pre.key === key ? this.pre : VD.VideoCache.get(key); }
    onPreVideo(key, mime, bytes) {
      if (!key || !bytes.length) return;
      if (this.scene && this.scene.videoKey === key) { this.setVideo(key, mime, bytes); return; }   // die Runde hat inzwischen begonnen
      this.pre = { key, mime, bytes }; VD.VideoCache.put(key, mime, bytes); this.pvc.useVideo(key, mime, bytes);
    }
    setVideo(key, mime, bytes) {
      if (this.videoUrl) URL.revokeObjectURL(this.videoUrl);
      this.videoBlob = new Blob([bytes], { type: mime || 'video/ogg' }); this.videoUrl = URL.createObjectURL(this.videoBlob);
      const ar = VD.Video.aspect(bytes); if (ar > 0.3 && ar < 4) this.vAr = ar;
      if (!this.local && key) VD.VideoCache.put(key, mime, bytes);
    }

    /* Merken, was schon da ist (überlebt ein Neuladen) */
    saveTake(i, t) { if (t.data && this.room && this.sceneId && !this.local) VD.TakeStore.put(this.room, this.sceneId, i, t); }
    saveState() { if (this.room && this.sceneId && !this.local && !(this.scene && this.scene.watch)) VD.TakeStore.setState(this.room, this.sceneId, this.cur, this.finished); }

    /* Untertitel in der eigenen Sprache (im Hintergrund; die Zeile erscheint, sobald die Übersetzung da ist).
       Handys bitten den Host darum; kann der es nicht oder schweigt er, übersetzt das Gerät selbst. */
    trl() { return VD.Translate.preferHost() ? VD.lang : ''; }   // in diese Sprache soll der Host schon in der Lobby übersetzen
    viaHost() { return !this.local && !!(this.scene && this.scene.tr) && !this._trLocal && VD.Translate.preferHost(); }
    translateLines(lines, first) {
      const sc = this.scene, open = lines.filter((l) => l.caption && l.tr == null); if (!open.length) return;
      if (this.viaHost()) {
        this.send({ t: 'trq', l: VD.lang, i: open.map((l) => l.i), first: !!first });
        if (!this._trTimer) {
          this._trSeen = Date.now();
          this._trTimer = setInterval(() => {
            if (!this.lines.some((l) => l.caption && l.tr == null)) { clearInterval(this._trTimer); this._trTimer = 0; } else if (Date.now() - this._trSeen > 60000) this.trLocally();
          }, 5000);
        }
        return;
      }
      VD.Translate.run([...new Set(open.map((l) => l.caption))], (cap, tr) => this.gotTr(cap, tr), () => this.scene !== sc, { all: this._caps, first, onWait: (p) => this.setTrWait(p), onFail: () => this.setTrWait(-1) });
    }
    trLocally() {
      clearInterval(this._trTimer); this._trTimer = 0; this.setTrWait(-1);
      if (this._trLocal || !this.scene || !VD.Translate.ok()) return;
      this._trLocal = true; this.translateLines(this.lines.slice(this.cur).concat(this.lines.slice(0, this.cur)));
    }
    gotTr(cap, tr) {
      this._trSeen = Date.now(); if (tr) this._trWait = null;
      this.lines.forEach((l) => { if (l.caption === cap && l.tr == null) l.tr = tr; });
      this.drawTr();
    }
    setTrWait(p) { this._trWait = p >= 0 && p <= 100 ? Math.round(p) : null; this.drawTr(); }
    /* Übersetzung unter der Zeile; beim ersten Mal steht dort kurz, wie weit das Sprachmodell geladen ist */
    drawTr() {
      const el = this._trEl; if (!el) return;
      const l = this.lines.find((x) => x.i === Number(el.dataset.i)), wait = l && l.caption && l.tr == null && this._trWait != null;
      el.textContent = (l && l.tr) || (wait ? VD.t('Übersetzung lädt … {p} %', { p: this._trWait }) : ''); el.hidden = !el.textContent; el.classList.toggle('wait', !!wait);
    }

    onBlob(kind, meta, bytes) {
      if (typeof kind === 'string' && kind.startsWith('pv')) { this.pvc.blob(kind, meta, bytes); return; }
      if (kind === 'prevideo') { this.onPreVideo(String(meta.key || ''), String(meta.mime || ''), bytes); return; }
      if (!this.scene || (meta.sc && meta.sc !== this.sceneId)) return;   // Nachzügler aus der vorigen Runde
      if (kind === 'img' && this.scene.watch) {
        if (meta.still && !this.stillUrl) { this.stillUrl = URL.createObjectURL(new Blob([bytes], { type: meta.mime || 'image/png' })); this.imgUrls.push(this.stillUrl); }
      } else if (kind === 'img') {
        const l = this.lines.find((x) => x.i === meta.i); if (!l) return;
        l.img = URL.createObjectURL(new Blob([bytes], { type: meta.mime || 'image/png' })); this.imgUrls.push(l.img);
        const u = this.ui; if (u && u.line === l) { u.still.src = l.img; if (!u.video || u.video.hidden) u.still.hidden = false; }
      } else if (kind === 'orig') {
        const l = this.lines.find((x) => x.i === meta.i); if (!l) return;
        const i16 = new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
        l.orig = VD.audio.fromFloat(VD.i16ToF32(i16), rate(meta.sr, 16000));
        if (Array.isArray(meta.pk)) l.pk = meta.pk.slice(0, 400).map((v) => VD.clamp(Number(v) || 0, 0, 100));
        this.lineReady(l);
      } else if (kind === 'mytake') {
        const t = this.takes.get(meta.i), l = this.lines.find((x) => x.i === meta.i); if (!t || !t.remote || !l || bytes.byteLength % 2) return;   // inzwischen neu aufgenommen: die neue zählt
        t.data = VD.i16ToF32(new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
        Object.assign(t, { base: t.data, lead: 0, gainDb: 0, fixed: true });   // liegt schon richtig: lässt sich weiter ausbessern
        const u = this.ui; if (u && u.line === l) { this.wv.mine = this.peaksOf(t.data, l); this.waveRender(); if (!this.busy) this.setBusy(null); }
      } else if (kind === 'mix') {
        const i16 = new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
        this.mix = VD.audio.fromFloat(VD.i16ToF32(i16), rate(meta.sr, SR));
        // Zuschauer: Ergebnis kam erst nach dem Start an -> Ansicht neu aufbauen, beim nächsten „Nochmal ansehen“ läuft es mit
        if (this.viewKey === 'final' && !this.fin) { this.setView('final', () => this.vFinal(), true); if (this.fin) this.fin.status.textContent = VD.t('Bereit! Beim nächsten „Nochmal ansehen“ bist du dabei.'); }
      } else if (kind === 'video') {
        this.setVideo(this.scene.videoKey, meta.mime, bytes);
      }
    }

    onAssetsEnd(m) {
      if (!this.scene) return;
      if (!m.video && this.videoUrl) { URL.revokeObjectURL(this.videoUrl); this.videoUrl = null; this.videoBlob = null; }
      this.loaded = true;
      this.send({ t: 'loaded', id: this.sceneId });
      if (this.takes.size || this.finished) this.resync();      // nach einem Neuladen: wiederhergestellte Takes noch einmal an den Host
      if (this.phase === 'play' && !this.scene.watch) this.enterPlay();
    }

    /* Host spielt selbst mit: Video direkt aus dem Pack, ohne Kopie im Speicher */
    useVideo(blob, mime) {
      if (!this.scene) return;
      if (this.videoUrl) URL.revokeObjectURL(this.videoUrl);
      this.videoBlob = blob; this.videoMime = mime; this.videoUrl = URL.createObjectURL(blob);
      const sc = this.scene; blob.slice(0, 8192).arrayBuffer().then((b) => { const ar = VD.Video.aspect(new Uint8Array(b)); if (this.scene === sc && !this.vAr && ar > 0.3 && ar < 4) this.vAr = ar; }).catch(() => {});
    }

    /* ---------- Lange Szene: nur die Zeilen rund um die aktuelle im Speicher halten ---------- */
    ensureLines() {
      if (!this.lazy) return;
      const near = this.lines.slice(Math.max(0, this.cur - 1), this.cur + 4), order = near.filter((l) => l === this.lines[this.cur]).concat(near.filter((l) => l !== this.lines[this.cur]));
      order.forEach((l) => { const t = this.takes.get(l.i), want = !!(t && t.remote && !t.data); if (l.asked || (l.orig && !want)) return; l.asked = true; l.failed = false; this.send({ t: 'need', i: l.i, take: want }); });
      const fresh = near.filter((l) => l.tr == null && !l.trAsked); if (fresh.length) { fresh.forEach((l) => { l.trAsked = true; }); this.translateLines(fresh, true); }   // nach einem Sprung zuerst, was gerade gebraucht wird
      this.trim();
    }
    trim() {
      if (!this.lazy) return;
      this.lines.forEach((l, k) => {
        if (Math.abs(k - this.cur) <= 6) return;
        if (l.orig || l.img) { l.orig = null; l.asked = false; if (l.img) { URL.revokeObjectURL(l.img); this.imgUrls = this.imgUrls.filter((u) => u !== l.img); l.img = null; } }
        const t = this.takes.get(l.i); if (t && t.ack && t.data) this.takes.set(l.i, { data: null, base: null, remote: true, sent: true, ack: true, silent: t.silent, fx: 'none', sync: t.sync, mark: fxMark(t) });
      });
    }
    /* Der Originalton der aktuellen Zeile ist da (oder kommt nicht mehr): Knöpfe und Wellenform nachziehen */
    lineReady(l) {
      const u = this.ui; if (!u || u.line !== l || !this.wv) return;
      if (l.pk) { this.wv.orig = l.pk.map((v) => v / 100); this.wv.cacheKey = ''; this.waveRender(); }
      if (!this.busy) this.setBusy(null);
      if (l.failed) u.status.textContent = VD.t('Der Originalton dieser Zeile konnte nicht geladen werden.');
    }

    /* ---------- Rahmen ---------- */
    renderTop() {
      // Im Spiel sitzt der Filter-Knopf oben; der Host hat ihn in seiner eigenen Kopfzeile
      const dn = this.canRecord && !this.local && this.phase !== 'lobby' ? VD.Denoise.iconEl() : null;
      this.roomChip = this.room && this.phase === 'lobby' ? h('button', { class: 'room-chip', type: 'button', hidden: !this.roomSmall, onclick: () => this.showRoom(true) }, h('span', { class: 'rc-l', text: VD.t('Raum') }), this.roomCode()) : null;
      this.top.replaceChildren(VD.ui.avatar(this.profile, 'sm'), h('span', { class: 'pc-name', text: this.profile.name }), ...(this.roomChip ? [this.roomChip] : []), ...(dn ? [dn] : []), ...(this.local ? [] : [VD.ui.themeBtn(), VD.ui.settingsBtn(() => this, { lang: 'player', canLang: () => this.phase === 'lobby' })]));
    }
    /* Sprachwechsel im Raum (ohne Neuladen): Kopfzeile und Lobby neu zeichnen, andere Ansichten (Aufnahme, Ergebnis) wechseln beim nächsten Schritt */
    relang() {
      this.renderTop(); this.send({ t: 'trl', l: this.trl() });
      if (this.viewKey === 'lobby') this.setView('lobby', () => this.vLobby(), true);
    }
    setView(key, build, force) {
      if (this.viewKey === key && !force) return this.body.firstElementChild;
      const same = this.viewKey === key && !!this.body.firstElementChild;   // dieselbe Ansicht wird nur neu gezeichnet
      this.viewKey = key;
      this.onBig(key === 'play' || key === 'submitted' || key === 'load', key);
      const el = build();
      if (same) VD.motion.replace(this.body, el);   // ohne Aus- und Einblenden: es ändert sich ja nichts Sichtbares
      else { VD.motion.enter(el); VD.motion.swap(this.body, el); }   // alte Ansicht blendet weich aus
      return el;
    }
    fx(name) { if (!this.local) { VD.sfx.play(name); } }

    /* ---------- Ansichten ---------- */
    vWait(text) {
      return h('section', { class: 'pc-view center' }, h('div', { class: 'big-ear' }, VD.ui.dots()), h('p', { class: 'lead', text }));
    }

    /* Raum-Code in der Lobby: als Kasten mit "Freunde einladen". Weggeklickt steht er klein in der Kopfzeile, ein Tipp darauf holt den Kasten zurück. Bei jedem Beitritt ist er wieder da. */
    roomCode() { return h('b', { class: 'rc-code', 'aria-label': VD.t('Raum-Code {c}', { c: this.room.split('').join(' ') }), text: this.room }); }
    showRoom(card) {
      this.roomSmall = !card; this.fx('tap');
      this.roomCard.hidden = !card; this.roomChip.hidden = card;
      (card ? this.roomCard.querySelector('.room-x') : this.roomChip).focus({ preventScroll: true });
      if (card) this.body.scrollTo({ top: 0, behavior: 'smooth' });
    }

    vLobby() {
      this.roomCard = this.room ? h('div', { class: 'room-card', hidden: !!this.roomSmall },
        h('div', {}, h('span', { class: 'sub-h', text: VD.t('Raum-Code') }), this.roomCode()), VD.ui.inviteBtn(this.room),
        h('button', { class: 'room-x', type: 'button', title: VD.t('Schließen'), 'aria-label': VD.t('Schließen'), onclick: () => this.showRoom(false) }, '✕')) : null;
      if (!this.local && VD.music) VD.music.where('lobby');
      const meter = h('div', { class: 'meter' }, h('i'));
      const list = h('ul', { class: 'mini-players' });
      const roles = h('div', { class: 'roles', hidden: true }, h('span', { class: 'sub-h', text: VD.t('Wunschrollen (mehrere möglich)') }), h('div', { class: 'role-list' }));
      const pack = h('div', { class: 'roles' }, h('span', { class: 'sub-h', text: VD.t('Ausgewähltes Dub-Pack') }), h('div', { 'aria-live': 'polite' }));
      const readyBtn = h('button', { class: 'btn big ready-btn ' + (this.ready ? 'ghost' : 'primary'), onclick: () => { this.ready = !this.ready; this.send({ t: 'ready', on: this.ready }); this.fx('click'); readyBtn.classList.toggle('ghost', this.ready); readyBtn.classList.toggle('primary', !this.ready); readyBtn.textContent = this.ready ? VD.t('Bereit ✓') : VD.t('Ich bin bereit'); } }, this.ready ? VD.t('Bereit ✓') : VD.t('Ich bin bereit'));
      const el = h('section', { class: 'pc-view' },
        h('h2', { text: VD.t('Du bist dabei') }),
        this.roomCard,
        h('p', { class: 'lead', text: this.canRecord ? VD.t('Sprich kurz ins Mikro: Der Balken muss ausschlagen.') : VD.t('Ohne Mikrofon beigetreten – du kannst zuschauen, aber nicht aufnehmen.') }),
        // Reihenfolge wie beim Mitmachen: Mikro prüfen, Pack ansehen, Rollen wünschen, dann bereit
        this.canRecord ? meter : null,
        this.canRecord ? VD.Denoise.switchEl() : null,
        pack,
        this.canRecord ? roles : null,
        readyBtn,
        h('div', { class: 'sub' }, h('span', { class: 'sub-h', text: VD.t('Im Raum') }), list),
        this.local ? null : h('button', { class: 'btn link home-btn', onclick: () => { this.send({ t: 'leave' }); this.onLeave(); } }, VD.t('Zur Startseite'))
      );
      this._meterEl = meter;
      this._list = list;
      this._roles = roles;
      this._pack = pack;
      this.updateLobbyList();
      this.updatePack();
      this.updateRoles();
      this.startMeter();
      return el;
    }
    updateLobbyList() {
      if (!this._list) return;
      this._list.replaceChildren(...this.players.map((p) => h('li', { 'data-id': p.pid, class: p.connected ? '' : 'off' }, VD.ui.avatar(p, 'xs'), h('span', { text: p.name }), p.ready ? h('em', { text: '✓' }) : null)));
    }
    /* Welches Pack der Host gerade ausgewählt hat */
    updatePack() {
      if (!this._pack) return;
      const p = this.lobbyPack, key = JSON.stringify(p), box = this._pack.lastChild, str = (v) => (typeof v === 'string' ? v.slice(0, 200) : '');
      if (box.dataset.key === key) return;
      box.dataset.key = key;
      const img = p && typeof p.img === 'string' && p.img.startsWith('data:image/png') ? p.img : '';
      box.replaceChildren(!p ? h('p', { class: 'muted', text: VD.t('Der Host hat noch kein Dub-Pack ausgewählt.') })
        : h('div', { class: 'pk' }, h('span', { class: 'pk-thumb' }, img ? h('img', { src: img, alt: '' }) : '🎬'),
          h('div', { class: 'pk-m' }, h('b', { text: str(p.name) }), h('small', { text: VD.lines(Number(p.n) || 0) + (p.author ? ' · ' + str(p.author) : '') }))));
    }
    /* Wunschrollen: antippen wählt (auch mehrere), nochmal antippen hebt auf. Wer welchen Charakter will, sieht man an den kleinen Symbolen. */
    updateRoles() {
      const box = this._roles;
      if (!box) return;
      const chars = this.lobbyChars || [];
      box.hidden = !chars.length || this.wishOn === false;
      const me = this.players.find((p) => p.pid === this.pub);
      const mine = (me && me.wishes) || [];
      const pick = (next) => { if (me) me.wishes = next; this.send({ t: 'wish', c: next }); this.fx('tap'); this.updateRoles(); };
      VD.motion.keepFocus(box.lastChild, () => box.lastChild.replaceChildren(...chars.map((c) => {
        const who = this.players.filter((p) => (p.wishes || []).includes(c.n)), on = mine.includes(c.n);
        return h('button', { class: 'role' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on), onclick: () => pick(on ? mine.filter((x) => x !== c.n) : mine.concat(c.n)) }, h('b', { text: c.n }), h('small', { text: VD.lines(c.k) }),
        who.length ? h('span', { class: 'role-who' }, ...who.map((p) => VD.ui.avatar(p, 'xs'))) : null);
      }).concat(h('button', { class: 'role' + (!mine.length ? ' on' : ''), type: 'button', 'aria-pressed': String(!mine.length), onclick: () => pick([]) }, h('b', { text: VD.t('Überrasch mich') })), VD.ui.wishSum(chars, mine, this.players) || [])));
    }
    /* Pegelbalken in der Lobby. Das Mikro liefert nur etwa alle 20 ms einen neuen Wert und der Balken gleitet per CSS,
       deshalb reichen 30 Schritte pro Sekunde über einen Zeitgeber (kein Dauerlauf mit jedem Bild). */
    startMeter() {
      clearTimeout(this._mtimer);
      const el = this._meterEl;
      let seen = false, last = -1;
      const loop = () => {
        if (!el || el !== this._meterEl) return;
        if (!el.isConnected) { if (seen) return; this._mtimer = setTimeout(loop, 33); return; }   // beim Aufbau ist das Element noch nicht eingebaut: kurz warten
        seen = true;
        const v = this.mic ? Math.round(Math.min(1, Math.pow(this.mic.peak * 2.2, 0.6)) * 200) / 200 : 0;
        if (v !== last) { last = v; el.firstChild.style.transform = `scaleX(${v})`; }
        this._mtimer = setTimeout(loop, 33);
      };
      loop();
    }

    /* ---------- Phasen ---------- */
    onPhase(m) {
      const was = this.phase;
      this.phase = m.phase;
      document.body.classList.toggle('in-round', m.phase !== 'lobby');
      if (m.phase !== 'lobby') this.pvc.close();   // Runde beginnt: die Vorschau endet
      if ((was === 'lobby') !== (m.phase === 'lobby')) this.renderTop();
      if (m.phase !== 'lobby') clearTimeout(this._mtimer);
      if (!this.local && VD.music) VD.music.where(m.phase === 'lobby' ? 'lobby' : 'game');
      if (m.phase === 'lobby') { if (this.room) VD.TakeStore.clear(this.room);   // Runde beendet: gemerkte Aufnahmen löschen
         this.resetScene(); this.setView('lobby', () => this.vLobby(), true); return; }
      if (m.spectate) { this.stopAll(); this.setView('spectate', () => this.vSpectate(m), true); return; }
      if (m.phase === 'load') {
        if (m.text) this.setView('wait', () => this.vWait(VD.t(m.text)), true);
        else if (!this.loaded) this.setView('load', () => this.vWait(VD.t('Szene wird geladen …')), true);
        return;
      }
      if (m.phase === 'play') {
        if (!this.scene || !this.lines.length || m.text) { this.setView('wait', () => this.vWait(VD.t(m.text || 'Diesmal schaust du zu')), true); return; }
        this.onAttention();
        if (this.loaded) this.enterPlay();
        return;
      }
      if (m.phase === 'final') { this.stopAll(); this.onAttention(); this.setView('final', () => this.vFinal(m), true); return; }
      this.setView('wait', () => this.vWait(VD.t(m.text || 'Einen Moment …')), true);
    }

    enterPlay() {
      if (this.viewKey === 'play' || this.viewKey === 'submitted') return;
      this.cur = Math.min(this.cur, Math.max(0, this.lines.length - 1));
      if (this.finished) { this.setView('submitted', () => this.vSubmitted(), true); return; }   // war schon abgegeben (Neuladen)
      this.showLine();
    }

    /* ---------- Eine Zeile bearbeiten ---------- */
    /* Rahmen passt sich dem echten Seitenverhältnis des Videos an */
    fitScreen(screen, video) {
      const apply = () => {
        const w = video && video.videoWidth, hh = video && video.videoHeight;
        if (w && hh) { this.vAr = w / hh; }
        if (this.vAr) screen.style.aspectRatio = String(this.vAr);
        return !!(w && hh);
      };
      if (apply() || !video) return;
      video.addEventListener('loadedmetadata', apply);
      let n = 0; const t = setInterval(() => { if (apply() || ++n > 20 || !screen.isConnected) clearInterval(t); }, 250);
    }
    showLine() {
      this.stopAll();
      this.finished = false;
      const idx = this.cur, line = this.lines[idx], total = this.lines.length;
      const take = this.takes.get(line.i);
      const still = h('img', { class: 'dp-still', alt: '', src: line.img || '' });
      if (!line.img) still.hidden = true;
      let video = null;
      if (this.videoUrl) {
        video = this.vEl || (this.vEl = VD.Video.create(this.videoUrl, this.videoMime, 'dp-video'));
        video.hidden = true;
      }
      const sub = h('div', { class: 'dp-sub' });
      const bar = h('i', { class: 'dp-barfill' });
      const live = h('canvas', { class: 'dp-live', 'aria-label': VD.t('Wellenform: Original und deine Aufnahme') });
      const pos = h('i', { class: 'dp-pos', hidden: true, 'aria-hidden': 'true' });   // Positionsstrich über der Wellenform
      const status = h('p', { class: 'hint dp-status', text: this.syncInfo(take) });
      const mk = (cls, label, fn) => h('button', { class: 'btn ' + cls, onclick: fn }, label);
      const bBack = mk('dp-back', '◀', () => this.go(-1)); bBack.setAttribute('aria-label', VD.t('Vorherige Zeile')); bBack.disabled = idx === 0;
      const bOrig = mk('', VD.t('Original'), () => this.doOriginal());
      const bRec = mk('dp-rec', VD.t('Aufnahme'), () => this.doRecord());
      const bTake = mk('', VD.t('Mein Take'), () => {
        const f = this.busy !== 'take' && this.ui.fix;
        if (f) this.doTake(Math.max(0, f.sel[0] - 1.5), Math.min(line.s1 - line.s0, f.sel[1] + 1.5)); else this.doTake();
      });
      const bNext = mk('primary', idx === total - 1 ? VD.t('Fertig ▶') : VD.t('Weiter ▶'), () => { if (!(performance.now() - this._fixEnd < 500)) this.go(1); });   // ein Doppeltipp auf „Fertig“ (Stelle ausbessern) blättert nicht weiter
      bTake.disabled = !take || !take.data; bNext.disabled = !take; bOrig.disabled = this.lazy && !line.orig;
      this.ui = { still, video, sub, bar, live, pos, status, bBack, bOrig, bRec, bTake, bNext, line, screen: null, count: null, fxp: null, fixp: null, fix: null, fxSel: h('i', { class: 'fx-sel', hidden: true, 'aria-hidden': 'true' }), part: null, last: null, range: (take && take.range) || null };
      this.wv = { orig: (line.pk || []).map((v) => v / 100), mine: take && take.data ? this.peaksOf(take.data, line) : [], run: false };
      requestAnimationFrame(() => this.waveRender());
      const screen = h('div', { class: 'dp-screen' }, still, video, sub, h('div', { class: 'dp-bar' }, bar));
      this.ui.screen = screen;
      this.fitScreen(screen, video);
      // Bei sehr vielen Zeilen nur den Ausschnitt rund um die aktuelle zeigen
      const d0 = total > 60 ? Math.max(0, Math.min(total - 40, idx - 20)) : 0;
      const dots = h('div', { class: 'dp-dots' }, this.lines.slice(d0, total > 60 ? d0 + 40 : total).map((l, k) => h('i', { class: ((!this.lazy && k + d0 < idx) || this.takes.has(l.i) ? 'ok ' : '') + (k + d0 === idx ? 'cur' : '') })));
      const trEl = h('p', { class: 'dp-tr', 'data-i': line.i });
      this._trEl = trEl; this.drawTr();
      const el = h('section', { class: 'pc-view dub-play' },
        h('div', { class: 'dp-head' }, h('b', { class: 'dp-title', text: this.scene.title }), h('span', { class: 'dp-n', text: VD.t('Zeile {c}/{t}', { c: idx + 1, t: total }).toUpperCase() })),
        dots,
        screen,
        h('p', { class: 'dp-who' }, h('b', { style: { '--c': this.profile.color }, text: line.char.toUpperCase() }), ' · ' + VD.t('Du bist dran')),
        h('p', { class: 'dp-cap', text: line.caption || '' }),
        trEl,
        h('div', { class: 'dp-livewrap', title: VD.t('Tippen: ab hier abspielen'), onclick: (e) => this.seekTo(e, live) }, live, this.ui.fxSel, pos), status,
        h('div', { class: 'dp-btns' }, bBack, bOrig, bRec, bTake, bNext),
        h('div', { class: 'dp-tools' }, (this.ui.fxp = this.fxPill()), (this.ui.fixp = this.fixPill())));
      this.fixPillSync(this.ui); this.markFx(this.ui);
      const wasPlay = this.viewKey === 'play', prevIdx = this._shownIdx;
      this.setView('play', () => el, true);
      this._shownIdx = idx;
      this.ensureLines();
      // Nächste oder vorige Zeile: die Ansicht wird ohne Einblenden ersetzt, nur Zähler, Rolle und Text gleiten kurz in Laufrichtung herein
      if (wasPlay && prevIdx != null && prevIdx !== idx) VD.motion.soft(el.querySelectorAll('.dp-n, .dp-who, .dp-cap, .dp-tr:not([hidden])'), idx > prevIdx ? 1 : -1);
      this.sendProg('idle');
      this.saveState();
      return el;
    }

    setBusy(kind) {
      const u = this.ui; if (!u) return;
      this.busy = kind;
      if (this.mic) { this.mic.busy = kind === 'rec'; }
      u.bOrig.classList.toggle('on', kind === 'orig'); u.bRec.classList.toggle('on', kind === 'rec'); u.bTake.classList.toggle('on', kind === 'take');
      u.bOrig.textContent = kind === 'orig' ? VD.t('Stopp') : VD.t('Original');
      u.bRec.textContent = kind === 'rec' ? VD.t('Stopp') : kind === 'cd' ? VD.t('Abbrechen') : VD.t('Aufnahme');
      u.bTake.textContent = kind === 'take' ? VD.t('Stopp') : VD.t('Mein Take');
      this.recRing(u, kind === 'rec');
      const t = this.takes.get(u.line.i);
      if (u.fxp) u.fxp.disabled = kind != null || !!this._fxWork;
      if (u.fixp) this.fixPillSync(u);
      if (u.part) u.part.sync();
      u.bBack.disabled = kind != null || !!u.fix || this.cur === 0;
      u.bNext.disabled = kind != null || !!u.fix || !t;
      u.bOrig.disabled = kind === 'rec' || kind === 'take' || kind === 'cd' || (this.lazy && !u.line.orig);
      u.bTake.disabled = kind === 'rec' || kind === 'orig' || kind === 'cd' || (!(t && t.data) && kind !== 'take');
      u.bRec.disabled = kind === 'orig' || kind === 'take';
    }

    /* Pulsierender Ring um den Aufnahme-Knopf. Er ist ein eigenes Element hinter dem Knopf und wird nur skaliert und
       ausgeblendet. Das erledigt die Grafikkarte, die Seite muss dafür nicht bei jedem Bild neu gezeichnet werden. */
    recRing(u, on) {
      if (!on) { if (u.ring) { u.ringObs && u.ringObs.disconnect(); u.ring.remove(); u.ring = u.ringObs = null; } return; }
      if (u.ring) return;
      const b = u.bRec, box = b.parentNode;
      if (!box) return;
      const ring = (u.ring = h('i', { class: 'rec-ring', 'aria-hidden': 'true' }));
      const place = () => {
        const w = b.offsetWidth, hh = b.offsetHeight;
        if (!w || !hh) return;
        ring.style.left = b.offsetLeft + 'px'; ring.style.top = b.offsetTop + 'px'; ring.style.width = w + 'px'; ring.style.height = hh + 'px';
        ring.style.setProperty('--sx', String((w + 24) / w)); ring.style.setProperty('--sy', String((hh + 24) / hh));
      };
      box.append(ring); place();
      if (window.ResizeObserver) { u.ringObs = new ResizeObserver(place); u.ringObs.observe(b); u.ringObs.observe(box); }
    }

    /* Tipp auf die Wellenform: ab dieser Stelle abspielen, und zwar das, was gerade läuft oder zuletzt lief (sonst den eigenen Take, falls es einen gibt) */
    seekTo(e, live) {
      const u = this.ui; if (!u || u.live !== live || this.stopping || this._fxWork || (this.busy && this.busy !== 'orig' && this.busy !== 'take')) return;
      const r = live.getBoundingClientRect(), t = this.takes.get(u.line.i), take = !!(t && t.data), orig = !this.lazy || !!u.line.orig;
      const from = VD.clamp((e.clientX - r.left) / r.width, 0, 1) * (u.line.s1 - u.line.s0), last = this.busy || u.last || 'take';
      if (take && (last === 'take' || !orig)) this.doTake(from); else if (orig) this.doOriginal(from);
    }

    /* Szene abspielen: Video (falls möglich) ab dem Anfang der Zeile oder opt.from Sekunden später (bis opt.to, sonst bis zum Ende), dazu optional Ton */
    async playSeg(line, opt) {
      const u = this.ui;
      const dur = line.s1 - line.s0, from = Math.min(opt.from || 0, Math.max(0, dur - 0.2)), start = line.s0 + from;
      if (opt.audio) VD.audio.ensure();   // hat das Handy den Ton angehalten, läuft er mit diesem Tippen wieder an
      const token = (this.playToken = (this.playToken || 0) + 1);
      u.sub.classList.toggle('on', !!opt.subtitle);
      u.subLine = opt.subtitle ? line : null;
      if (opt.subtitle && VD.subsOn()) u.sub.textContent = line.caption;
      if (!u.subOff) u.subOff = VD.subsWatch((on) => { if (!u.sub.isConnected) { u.subOff(); u.subOff = null; return; } if (on && u.subLine && u.sub.classList.contains('on')) u.sub.textContent = u.subLine.caption; });
      let vt0 = start, sync;
      if (u.video) {
        const v = u.video;
        try {
          sync = await VD.Video.syncPlay(v, start, opt.audio ? (off, delay) => (this.audioHandle = VD.audio.play(opt.audio, { gain: opt.gain || 0.95, delay, offset: Math.min(from + off, opt.audio.duration - 0.01) })) : null);
          if (token !== this.playToken) { sync.stop(); return null; }
          this.syncStop = sync.stop; vt0 = sync.vt0;
          // Video erst zeigen, wenn ein frisches Bild läuft; der Ablauf (und die Aufnahme) wartet nicht darauf
          VD.Video.frameReady(u.video, sync.vt0).then(() => { if (token === this.playToken) { u.video.hidden = false; u.still.hidden = true; } });
        } catch (e) { console.warn('Video startet nicht', e); }
      }
      if (token !== this.playToken) return null;
      const t0 = performance.now();
      if (opt.audio && !this.audioHandle) this.audioHandle = VD.audio.play(opt.audio, { gain: opt.gain || 0.95, delay: 0.005, offset: Math.min(from, opt.audio.duration - 0.01) });
      const lead = Math.max(0, vt0 - line.s0);
      const rest = Math.max(0.2, dur - lead);
      u.bar.style.transition = 'none'; u.bar.style.transform = `scaleX(${lead / dur})`;
      void u.bar.offsetWidth;
      u.bar.style.transition = `transform ${rest}s linear`; u.bar.style.transform = 'scaleX(1)';
      this.segTimer = setTimeout(() => { if (token === this.playToken) opt.onEnd && opt.onEnd(); }, opt.to != null ? Math.max(0.05, opt.to - lead) * 1000 : rest * 1000 + (opt.extraMs || 0));
      return { t0, dur, vt0 };
    }

    stopPlayback() {
      this.playToken = (this.playToken || 0) + 1;
      if (this.syncStop) { this.syncStop(); this.syncStop = null; }
      this.waveStop();
      clearTimeout(this.segTimer);
      if (this.audioHandle) { this.audioHandle.stop(); this.audioHandle = null; }
      const u = this.ui;
      if (u) {
        if (u.video) { try { u.video.pause(); } catch { /* ignore */ } u.video.hidden = true; }
        if (u.still && u.line.img) u.still.hidden = false;
        u.sub.classList.remove('on'); u.subLine = null;
        u.bar.style.transition = 'none'; u.bar.style.transform = 'scaleX(0)';
      }
    }
    stopAll() {
      if (this._cdCancel) this._cdCancel();
      this.stopPlayback();
      if (this.ui) this.recRing(this.ui, false);
      clearInterval(this._lvl);
      this.endFix(this.ui);
      if (this.mic) { this.mic.hold = null; this.mic.busy = false; }
      this.busy = null; this.stopping = false;
    }

    async doOriginal(from) {
      if (this.busy === 'orig' && from == null) { this.stopPlayback(); this.setBusy(null); return; }
      this.stopPlayback();
      const line = this.ui.line;
      this.ui.last = 'orig'; this.setBusy('orig');
      this.ui.status.textContent = '';
      const st = await this.playSeg(line, { from, audio: line.orig, subtitle: true, onEnd: () => { this.stopPlayback(); this.setBusy(null); this.ui.status.textContent = ''; } });
      if (st) this.waveStart('orig', st, line);
    }

    async doRecord() {
      const u = this.ui;
      if (this.busy === 'cd') { if (this._cdCancel) this._cdCancel(); return; }   // Countdown läuft: Abbrechen, es passiert nichts
      if (this.busy === 'rec') { this.finishRecord(true); return; }
      await this.checkMic(true);
      if (this.ui !== u || this.busy != null || !this.mic || !this.mic.running) return;   // inzwischen woanders, doppelt getippt oder kein Mikrofon
      if (u.fix) return this.doFix();
      this.stopPlayback();
      const line = u.line;
      const secs = Number(VD.store.get('countdown', 0)) || 0;
      if (secs > 0 && !(await this.countdown(u, secs))) return;
      if (this.ui !== u || this.busy != null || !this.mic || !this.mic.running) return;
      this.setBusy('rec'); this.recMark = null;   // erst gesetzt, wenn die Aufnahme wirklich läuft
      u.status.textContent = '';
      const started = await this.playSeg(line, { subtitle: false, extraMs: TAIL_MS, onEnd: () => this.finishRecord(false) });
      if (!started) return;
      this.recMark = this.mic.mark(); this.recT = performance.now(); this.mic.hold = this.recMark;
      this.waveStart('rec', started, line);
      this.recShift = Math.max(0, (started.vt0 || line.s0) - line.s0);   // Video lief schon ein Stück, als die Aufnahme begann
      this.recDur = line.s1 - line.s0;
      this.sendRec();
    }
    /* Dem Host zeigen, dass aufgenommen wird, samt Pegel */
    sendRec() {
      this.sendProg('rec');
      clearInterval(this._lvl);
      this._lvl = setInterval(() => this.send({ t: 'lvl', v: Math.round(Math.min(1, this.mic.peak * 2) * 100) / 100 }), 120);
    }

    /* ---------- Auto-Sync: Sprachanfang des Takes an den der Originalzeile anpassen (pro Gerät, Standard: an) ---------- */
    autoSyncOn() { return VD.store.get('autosync', true) !== false; }

    /* Sprachanfang der Originalzeile auf der Zeitachse des Takes (Sekunden ab line.s0): line.ts - line.s0, plus eine
       eventuelle Stille am Anfang der Originaldatei (os, vom Host gemessen). */
    origStart(line) {
      if (line._os == null) {
        line._os = Math.max(0, line.ts - line.s0) + VD.clamp(Number(line.os) || 0, 0, 0.4);
      }
      return line._os;
    }

    /* Baut das Take-Objekt. base ist die unverschobene Fassung (nach der Lautstärke, vor Auto-Sync); lead ist die Stille,
       die vorne dran hängt, weil das Video schon lief. Die Verschiebung passiert vor jedem Stimmeffekt.
       fixed: Eine Stelle wurde ausgebessert, base liegt schon richtig und wird nicht mehr verschoben. */
    makeTake(line, base, lead, gainDb, silent, fixed) {
      let data = base, shift = 0, parts = 0;
      if (!silent && !fixed && this.autoSyncOn()) {
        // Erst Satz für Satz; passt das nicht sicher zum Original, wird wie immer die ganze Aufnahme verschoben
        const at = line.ts - line.s0, ref = Array.isArray(line.ph) ? line.ph.slice(0, 200).map(([a, b]) => ({ start: at + a, end: at + b })) : [];
        try { const r = A.syncParts(base, SR, { lead, ref }) || A.autoSync(base, SR, { lead, target: this.origStart(line) }); data = r.data; shift = r.shift; parts = r.parts || 0; } catch (e) { console.warn('Auto-Sync', e); }
      }
      return { data, base, lead, gainDb, silent, sent: false, sync: shift, parts, fixed: !!fixed };
    }

    syncInfo(t) {
      if (t && t.parts) return VD.t(t.parts === 1 ? 'Auto-Sync: 1 Stelle einzeln angepasst' : 'Auto-Sync: {n} Stellen einzeln angepasst', { n: t.parts });
      if (!t || !t.sync) return '';
      const ms = Math.round(Math.abs(t.sync) * 1000);
      return t.sync < 0 ? VD.t('Auto-Sync: {ms} ms früher gesetzt', { ms }) : VD.t('Auto-Sync: {ms} ms später gesetzt', { ms });
    }

    /* ---------- Stimmeffekt (pro Gerät gewählt, vom Host erlaubt; siehe js/fx.js) ---------- */
    setFxOn(on) {
      if (this.fxOn === on) return;
      this.fxOn = on;
      this.fxPillSync();
    }
    fxAllowed() { return this.canRecord && this.fxOn !== false && !!window.VDFX; }
    /* In den Einstellungen nur an/aus (Standard: an, mit der Wahl „Keiner“); welcher Effekt, wählt man auf dem Aufnahme-Bildschirm */
    fxEnabled() { return this.fxAllowed() && VD.store.get('fxshow', true) !== false; }
    fxName() {
      if (!this.fxEnabled()) return 'none';
      const n = VD.store.get('voicefx', 'none');
      return FX_ORDER.includes(n) ? n : 'none';
    }
    /* Tonhöhe vom Regler in Halbtönen, 0 = unverändert */
    fxPitch() { return this.fxEnabled() ? VD.clamp(Math.round(Number(VD.store.get('voicepitch', 0))) || 0, -PITCH_MAX, PITCH_MAX) : 0; }
    /* Effekt und Tonhöhe zusammen, z. B. "robot@3": daran erkennt man, ob ein Take neu gerechnet werden muss */
    fxKey() { const p = this.fxPitch(); return this.fxName() + (p ? '@' + p : ''); }
    /* Take-Objekt mit Effekt. base bleibt die effektfreie Fassung. Der Effekt braucht unter einer Sekunde, der Aufrufer
       zeigt solange „Verarbeite …“ bzw. den Lade-Kringel. */
    async buildTake(line, base, lead, gainDb, silent, key, range, fixed) {
      const t = this.makeTake(line, base, lead, gainDb, silent, fixed);
      t.fx = 'none'; t.range = range;
      if (!silent && key !== 'none' && window.VDFX) {
        await VD.sleep(20);                       // erst malen lassen, dann rechnen
        const [name, pitch] = key.split('@');
        const opt = { targetDb: G.voiceTargetDb, pitch: Number(pitch) || 0 };
        try { t.data = range ? window.VDFX.applyPart(name, t.data, SR, opt, range) : window.VDFX.apply(name, t.data, SR, opt); t.fx = key; } catch (e) { console.warn('Effekt', e); }
      }
      return t;
    }
    /* Schalter in den Einstellungen */
    fxToggle(on) {
      VD.store.set('fxshow', !!on);
      this.fxPillSync();
      return this.applyFx();
    }
    /* Effekt und Tonhöhe wählen (Knopf auf dem Aufnahme-Bildschirm): speichert die Wahl und rechnet das Take der Zeile neu */
    setFx(name, pitch) {
      VD.store.set('voicefx', name); VD.store.set('voicepitch', pitch);
      this.stopTake(); this.fxPillSync();
      return this.applyFx();
    }
    /* Nur ein Teil der Aufnahme bekommt den Effekt: [Anfang, Ende] in Sekunden, null = die ganze Aufnahme */
    setRange(range) {
      this.ui.range = range;
      this.stopTake(); this.fxPillSync();
      return this.applyFx();
    }
    stopTake() { if (this.busy === 'take') { this.stopPlayback(); this.setBusy(null); } }
    /* Ein vorhandenes Take der aktuellen Zeile wird aus der effektfreien Fassung (take.base) neu gerechnet: neues Objekt,
       sent: false -> geht neu zum Host, falls das alte schon dort war. */
    async applyFx() {
      const key = this.fxKey();
      const u = this.ui, line = u && u.line, old = line && this.takes.get(line.i);
      if (this._fxWork || !canEdit(old) || this.busy) return;
      const range = u.range;
      if (old.fx === key && (old.range === range || key === 'none')) { if (old.range !== range) { old.range = range; this.saveTake(line.i, old); } return; }
      this._fxWork = true;
      this.workSync(u);
      const prevStatus = u.status.textContent;
      u.status.textContent = VD.t('Verarbeite …');
      try {
        const nt = await this.buildTake(line, old.base, old.lead, old.gainDb, old.silent, key, range, old.fixed);
        if (this.takes.get(line.i) === old) { nt.prev = old.prev; this.setTake(u, line, nt); }
      } catch (e) { console.error(e); VD.toast(VD.t('Aufnahme konnte nicht verarbeitet werden'), 'warn'); }
      this._fxWork = false;
      if (this.ui !== u) return;
      this.workSync(u);
      const t = this.takes.get(line.i);
      u.status.textContent = t && !t.silent ? this.syncInfo(t) : prevStatus;
      if (this.fxKey() !== key || u.range !== range) return this.applyFx();   // inzwischen etwas anderes gewählt
    }
    /* Kleiner Knopf auf dem Aufnahme-Bildschirm (nur sichtbar, wenn Stimmeffekte in den Einstellungen an sind) */
    fxPill() {
      const b = h('button', { class: 'fx-pill glass', type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => this.fxPanel(b) });
      this._fxPill = b;
      this.fxPillSync();
      return b;
    }
    fxPillSync() {
      const b = this._fxPill; if (!b) return;
      b.hidden = !this.fxEnabled();
      b.replaceChildren(h('span', { class: 'fx-pill-l', text: VD.t('Stimmeffekt') }), h('b', { text: this.fxLabel() + (this.ui && this.ui.range && this.fxKey() !== 'none' ? ' · ' + VD.t('Teil') : '') }), h('i', { 'aria-hidden': 'true', text: '▾' }));
      if (b.hidden) { const m = document.querySelector('.fx-menu'); if (m) m.remove(); }
    }
    fxLabel() {
      const n = this.fxName(), p = this.fxPitch(), s = (p > 0 ? '+' : '−') + Math.abs(p);
      return !p ? FXL[n]() : n === 'none' ? VD.t('Tonhöhe') + ' ' + s : FXL[n]() + ' ' + s;
    }
    /* Kleines Fenster über dem Knopf: Regler für die Tonhöhe und alle Effekte. Bleibt offen, damit man ausprobieren kann. */
    fxPanel(anchor) {
      const rng = h('input', { type: 'range', class: 'set-range', min: String(-PITCH_MAX), max: String(PITCH_MAX), step: '1', value: String(this.fxPitch()), 'aria-label': VD.t('Tonhöhe') });
      const val = h('b'), sync = () => { const p = Number(rng.value); val.textContent = p ? (p > 0 ? '+' : '−') + Math.abs(p) : VD.t('Normal'); rng.setAttribute('aria-valuetext', val.textContent); };
      rng.addEventListener('input', sync); rng.addEventListener('change', () => this.setFx(this.fxName(), Number(rng.value))); sync();
      const reset = h('button', { type: 'button', class: 'fx-reset', title: VD.t('Tonhöhe zurücksetzen'), 'aria-label': VD.t('Tonhöhe zurücksetzen'), onclick: () => { if (Number(rng.value)) { rng.value = '0'; sync(); this.fx('tap'); this.setFx(this.fxName(), 0); } } });
      reset.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.5-5.8"/><path d="M20.5 2.5v5h-5"/></svg>';
      const chips = h('div', { class: 'fx-chips', role: 'radiogroup', 'aria-label': VD.t('Stimmeffekt') }, ...FX_ORDER.map((n) => h('button', { type: 'button', role: 'radio', class: 'fx-chip' + (n === this.fxName() ? ' on' : ''), 'aria-checked': String(n === this.fxName()), onclick: (e) => {
        for (const c of chips.children) { c.classList.toggle('on', c === e.currentTarget); c.setAttribute('aria-checked', String(c === e.currentTarget)); }
        this.fx('tap'); this.setFx(n, Number(rng.value));
      } }, FXL[n]())));
      const u = this.ui, part = this.fxPart(u), menu = h('div', { class: 'lang-menu fx-menu fx-panel', role: 'dialog', 'aria-label': VD.t('Stimmeffekt') }, part.head, part.box,
        h('div', { class: 'fx-pitch' }, h('span', { text: VD.t('Tonhöhe') }), val), rng, h('div', { class: 'fx-pitch-l' }, h('span', { text: VD.t('Tiefer') }), reset, h('span', { text: VD.t('Höher') })), chips);
      part.onSize = () => menu._place();
      u.part = part;
      part.sync();                  // erst die Größe festlegen, dann platzieren, dann zeichnen
      VD.ui.popup(anchor, menu);
      part.sync();
    }
    /* Auswahl einer Stelle über einer Wellenform: Die Mitte verschiebt sie, die Kanten ändern die Größe (auch mit den Pfeiltasten), daneben
       zieht man eine neue auf. onPick(sel) meldet jede fertige Änderung, sel = [Anfang, Ende] in Sekunden. */
    rangeSelect(line, onPick, ...under) {
      const dur = line.s1 - line.s0, MIN = Math.min(0.2, dur / 2);
      let sel = [0, dur], drag = null;
      const mark = h('i', { class: 'fxw-sel', 'aria-hidden': 'true' });
      const edge = (k, label) => h('button', { type: 'button', class: 'fxw-edge', role: 'slider', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': dur.toFixed(2), onkeydown: (e) => {
        const d = { ArrowLeft: -0.05, ArrowRight: 0.05 }[e.key]; if (!d) return;
        e.preventDefault(); move(k, sel[k] + d); onPick(sel);
      } });
      const edges = [edge(0, VD.t('Anfang des Teils')), edge(1, VD.t('Ende des Teils'))];
      const el = h('div', { class: 'fxw' }, ...under, mark, ...edges);
      const move = (k, t) => { sel = sel.slice(); sel[k] = k ? VD.clamp(t, sel[0] + MIN, dur) : VD.clamp(t, 0, sel[1] - MIN); place(); };
      const place = () => {
        this.placeSel(mark, line, sel);
        edges.forEach((b, k) => { b.style.left = (sel[k] / dur) * 100 + '%'; b.setAttribute('aria-valuenow', sel[k].toFixed(2)); b.setAttribute('aria-valuetext', sel[k].toFixed(1) + ' s'); });
      };
      const at = (e) => { const r = el.getBoundingClientRect(); return VD.clamp((e.clientX - r.left) / r.width, 0, 1) * dur; };
      /* Was der Finger greift: 'all' = die ganze Auswahl, 0 oder 1 = ihr Anfang oder Ende, null = daneben (neu aufziehen) */
      const grip = (t, px) => {
        const w = sel[1] - sel[0], near = Math.min(14 * px, w / 4), k = Math.abs(t - sel[0]) < Math.abs(t - sel[1]) ? 0 : 1;
        if (t > sel[0] + near && t < sel[1] - near) return w < dur ? 'all' : null;
        return Math.abs(t - sel[k]) <= 18 * px ? k : null;
      };
      el.addEventListener('pointerdown', (e) => {
        if (e.button || drag) return;
        const t = at(e), px = dur / el.clientWidth;
        drag = { id: e.pointerId, k: grip(t, px), t, px, from: sel, on: false };
        el.setPointerCapture(e.pointerId);
      });
      el.addEventListener('pointermove', (e) => {
        if (!drag || drag.id !== e.pointerId) return;
        const { k, t: t0, from } = drag, t = at(e);
        if (!drag.on && Math.abs(t - t0) < 3 * drag.px) return;   // ein bloßer Tipp ändert nichts
        drag.on = true;
        if (k === 'all') { const d = VD.clamp(t - t0, -from[0], dur - from[1]); el.classList.add('moving'); sel = [from[0] + d, from[1] + d]; place(); }
        else if (k != null) move(k, from[k] + t - t0);
        else if (Math.abs(t - t0) >= MIN) { sel = [Math.min(t, t0), Math.max(t, t0)]; place(); }
      });
      const drop = (e) => { if (!drag || drag.id !== e.pointerId) return; const was = drag.from; drag = null; el.classList.remove('moving'); if (sel !== was) onPick(sel); };
      el.addEventListener('pointerup', drop); el.addEventListener('pointercancel', drop);
      return {
        el,
        set: (v) => { sel = v; place(); },
        /* Vorschlag zum Anfangen: die Mitte des Gesprochenen */
        guess: (take) => { const s = A.speechSpan(take.base, SR) || { start: 0, end: dur }, q = (s.end - s.start) / 4, v = [Math.max(0, s.start + q), Math.min(dur, s.end - q)]; return v[1] - v[0] < MIN ? [0, dur] : v; }
      };
    }
    /* Auswahl auf einer eigenen kleinen Wellenform der Aufnahme (Effekt-Fenster) */
    waveSelect(line, onPick) {
      const dur = line.s1 - line.s0, cv = h('canvas', { 'aria-hidden': 'true' }), pos = h('i', { class: 'fxw-pos', hidden: true, 'aria-hidden': 'true' });
      return Object.assign(this.rangeSelect(line, onPick, cv, pos), {
        draw: () => {
          if (!cv.clientWidth) return;
          const dpr = window.devicePixelRatio || 1, cw = cv.clientWidth, ch = cv.clientHeight, wc = VD.waveColors(), g = cv.getContext('2d');
          cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0);
          g.fillStyle = wc.bg; g.fillRect(0, 0, cw, ch);
          waveArea(g, this.wv.mine, cw, ch, wc.b, wc.bLine);
        },
        /* Positionsstrich ab p0 (0 bis 1), null = weg */
        run: (p0) => { if (p0 == null) { pos.hidden = true; pos.getAnimations().forEach((a) => a.cancel()); return; } pos.hidden = false; pos.animate([{ left: p0 * 100 + '%' }, { left: '100%' }], { duration: dur * (1 - p0) * 1000, fill: 'forwards' }); }
      });
    }
    /* Oberer Bereich im Effekt-Fenster: „Nur ein Teil“ zeigt die Aufnahme zum Auswählen. Danach ist derselbe Knopf „Ganze Aufnahme“ und hebt die Auswahl auf. */
    fxPart(u) {
      const line = u.line, take = () => this.takes.get(line.i), wave = this.waveSelect(line, (v) => this.setRange(v));
      const btn = h('button', { type: 'button', class: 'btn sm', onclick: () => {
        this.fx('tap');
        this.setRange(u.range ? null : wave.guess(take()));
        part.sync(); part.onSize();
      } });
      const listen = h('button', { type: 'button', class: 'btn sm', onclick: () => { if (this.busy === 'take') this.stopTake(); else this.doTake(Math.max(0, u.range[0] - 0.4)); } });
      const box = h('div', { class: 'fx-part' }, h('p', { class: 'hint', text: VD.t('Ziehe über die Stelle, die den Effekt bekommen soll.') }), wave.el, listen);
      const part = {
        head: h('div', { class: 'fx-head' }, h('b', { text: VD.t('Stimmeffekt') }), btn), box, run: wave.run, onSize: () => {},
        /* Knöpfe und Wellenform an den Stand anpassen (Auswahl, Rechnen, Abspielen) */
        sync: () => {
          const ok = canEdit(take()), sel = u.range;
          box.hidden = !sel; btn.textContent = sel ? VD.t('Ganze Aufnahme') : VD.t('Nur ein Teil'); btn.disabled = !ok;
          btn.title = ok ? '' : VD.t('Nimm zuerst etwas auf.');
          listen.disabled = !!this._fxWork; listen.textContent = this.busy === 'take' ? VD.t('Stopp') : VD.t('▶ Anhören');
          if (sel) { wave.set(sel); wave.draw(); }
        }
      };
      return part;
    }

    /* ---------- Stelle ausbessern: einen Versprecher wegschneiden oder nur diese Stelle neu einsprechen ---------- */
    fixPill() {
      return h('button', { class: 'fx-pill glass', type: 'button', onclick: () => this.startFix() }, h('b', { text: VD.t('Stelle ausbessern') }));
    }
    fixPillSync(u) {
      const t = this.takes.get(u.line.i), ok = canEdit(t), work = !!this._fxWork;
      u.fixp.disabled = !!this.busy || work || !ok;
      u.fixp.title = ok ? '' : VD.t('Nimm zuerst etwas auf.');
      if (!u.fix) return;
      const lock = work || this.busy === 'rec' || this.busy === 'cd', { cut, undo, done, area } = u.fix;
      [cut, undo, done].forEach((b) => { b.disabled = lock; });
      undo.style.display = t.prev ? '' : 'none'; area.el.inert = lock;
    }
    /* Die rote Auswahl liegt auf der großen Wellenform. Bis „Fertig“ gilt: „Aufnahme“ nimmt nur diese Stelle auf, beliebig oft, und „Mein Take“ spielt sie mit etwas davor und danach. */
    startFix() {
      const u = this.ui, line = u.line, area = this.rangeSelect(line, (v) => { u.fix.sel = v; this.stopTake(); });
      const btn = (cls, label, fn) => h('button', { type: 'button', class: 'btn ' + cls, onclick: () => { this.stopPlayback(); this.setBusy(null); this.fx('tap'); fn(); } }, label);
      const cut = btn('sm', VD.t('Nur wegschneiden'), () => this.applyFix((x) => A.cutPart(x, SR, u.fix.sel), VD.t('Stelle weggeschnitten.')));
      const undo = btn('sm ghost', VD.t('Rückgängig'), () => this.undoFix()), done = btn('primary fix-done', VD.t('Fertig ✓'), () => this.stopFix());
      u.fix = { sel: area.guess(this.takes.get(line.i)), area, cut, undo, done, bar: h('div', { class: 'fix-bar' }, cut, undo) };
      area.set(u.fix.sel); area.el.classList.add('fix-area'); area.el.title = ''; area.el.onclick = (e) => e.stopPropagation();
      u.live.after(area.el); u.fixp.after(u.fix.bar); u.bNext.after(done);   // „Fertig“ steht so lange an der Stelle von „Weiter“
      this.fx('tap'); this.setBusy(null);
      u.status.textContent = VD.t('Schieb die rote Auswahl über das falsche Wort und tippe auf „Aufnahme“.');
    }
    stopFix() {
      const u = this.ui; u.fix.area.el.remove(); u.fix.bar.remove(); u.fix.done.remove(); u.fix = null; this._fixEnd = performance.now();
      u.status.textContent = ''; this.setBusy(null); u.fixp.focus({ preventScroll: true });
    }
    /* Aufnahme der Zeile durch ein geändertes Take ersetzen */
    setTake(u, line, t) {
      this.takes.set(line.i, t); this.saveTake(line.i, t);
      this.uploadTake(line.i, t);                       // sofort zum Host: So ist sie auch nach einem Absturz nicht verloren
      if (this.ui === u) { this.wv.mine = this.peaksOf(t.data, line); this.waveRender(); this.markFx(u); }
    }
    /* Lila Markierung in der Wellenform: der Teil der Aufnahme, der einen Stimmeffekt hat */
    markFx(u) {
      const m = fxMark(this.takes.get(u.line.i)); u.fxSel.hidden = !m;
      if (m) this.placeSel(u.fxSel, u.line, m);
    }
    placeSel(el, line, [a, b]) { const dur = line.s1 - line.s0; el.style.left = (a / dur) * 100 + '%'; el.style.width = ((b - a) / dur) * 100 + '%'; }
    /* Aufnahme, in die die Stelle eingesetzt wird: Bei gleicher Auswahl ersetzt jeder Versuch den vorigen, statt sich auf ihn zu setzen */
    fixSource(u) { const t = this.takes.get(u.line.i); return t.src && t.src.sel === u.fix.sel ? t.src.take : t; }
    /* Ändert die Aufnahme ohne Effekt (change bekommt sie nach Auto-Sync) und rechnet den Effekt neu. Auto-Sync bleibt danach, wie es war. */
    async applyFix(change, done) {
      const u = this.ui, line = u.line, old = this.takes.get(line.i), sel = u.fix.sel, src = this.fixSource(u);
      if (this._fxWork || !canEdit(old)) return;
      this._fxWork = true; this.workSync(u);
      let ok = false;
      try {
        const base = change(this.makeTake(line, src.base, src.lead, src.gainDb, false, src.fixed).data);
        const nt = await this.buildTake(line, base, 0, old.gainDb, false, this.fxKey(), old.range, true);
        if (this.takes.get(line.i) === old) {
          nt.prev = old; nt.src = { sel, take: src }; this.setTake(u, line, nt); ok = true;
          let t = nt; for (let i = 0; i < 10 && t; i++) t = t.prev;
          if (t) t.prev = t.src = null;                 // höchstens 10 Schritte zurück, sonst füllt sich der Speicher
        }
      } catch (e) { console.error(e); VD.toast(VD.t('Aufnahme konnte nicht verarbeitet werden'), 'warn'); }
      this._fxWork = false;
      if (this.ui !== u) return;
      this.workSync(u);
      if (ok) u.status.textContent = done;
    }
    undoFix() {
      const u = this.ui, prev = (this.takes.get(u.line.i) || {}).prev; if (!prev || this._fxWork) return;
      this.setTake(u, u.line, Object.assign({}, prev, { sent: false, ack: false }));
      u.range = prev.range; u.status.textContent = '';
      this.fxPillSync(); this.workSync(u);
      return this.applyFx();                            // inzwischen anderer Effekt gewählt
    }
    /* Knöpfe sperren, solange gerechnet wird, und danach wieder freigeben */
    workSync(u) {
      const on = !!this._fxWork;
      u.bTake.classList.toggle('busy', on); u.bNext.disabled = on || !!this.busy || !!u.fix || !this.takes.get(u.line.i);
      u.fxp.classList.toggle('busy', on); u.fxp.disabled = on || !!this.busy;
      this.fixPillSync(u);
      if (u.part) u.part.sync();
    }
    /* Nur die Stelle sel neu aufnehmen: Bild und eigene Aufnahme laufen ab etwa 2 Sekunden davor, an der Stelle ist es still und man spricht.
       Die Aufnahme reicht etwas über die Stelle hinaus, damit ein zu spät gesprochenes Wort nicht abgeschnitten wird. */
    async doFix() {
      const u = this.ui, line = u.line, old = this.takes.get(line.i), sel = u.fix.sel;
      if (this._fxWork || !canEdit(old)) return;
      const secs = Number(VD.store.get('countdown', 0)) || (sel[0] < 1 ? 3 : 0);   // ganz vorne gibt es keinen Vorlauf: dafür herunterzählen
      if (secs && !(await this.countdown(u, secs))) return;
      if (this.ui !== u || this.busy != null || !this.mic || !this.mic.running) return;
      const fix = this._fix = { sel, old, end: sel[1] + 0.7 };
      this.setBusy('rec'); this.recMark = null;
      u.status.textContent = VD.t('Gleich bist du dran …');
      // Die eigene Aufnahme endet 0,25 s vor der Stelle, sonst käme ihr letztes Wort über den Lautsprecher mit in die neue
      const pre = old.data.slice(0, Math.max(1, Math.round((sel[0] - 0.25) * SR))), n = Math.min(pre.length, Math.round(SR * 0.02));
      for (let i = 0; i < n; i++) pre[pre.length - 1 - i] *= i / n;
      const started = await this.playSeg(line, { from: Math.max(0, sel[0] - 2), to: fix.end, audio: VD.audio.fromFloat(pre, SR), subtitle: false, onEnd: () => this.finishRecord(false) });
      if (!started) return;
      this.recMark = this.mic.mark(); this.recT = performance.now(); this.mic.hold = this.recMark;
      this.recShift = Math.max(0, started.vt0 - line.s0);
      this.recDur = fix.end - this.recShift;
      this.waveStart('fix', started, line);
      this.sendRec();
      this._cue = setTimeout(() => { if (this._fix === fix && this.ui === u) { u.status.textContent = VD.t('Jetzt sprechen!'); u.fix.area.el.classList.add('on'); } }, Math.max(0, sel[0] - this.recShift) * 1000);
    }
    endFix(u) {
      const fix = this._fix; this._fix = null; clearTimeout(this._cue);
      if (u && u.fix) u.fix.area.el.classList.remove('on');
      return fix;
    }
    async finishFix(u, line, scId) {
      const fix = this.endFix(u), quiet = VD.t('Ich habe fast nichts gehört. Sprich näher ans Mikro und nimm nochmal auf.');
      let msg = quiet, ok = false;
      if (this.recMark != null) try {
        const { raw, gap } = await this.grab(), from = Math.max(0, fix.sel[0] - 0.1 - this.recShift), sr = this.mic.sr;
        u.status.textContent = VD.t('Verarbeite …');
        const x = raw.length < Math.round((from + 0.08) * sr) ? null : (await this.cleanUp(raw)).slice(Math.round(from * SR));
        const n = x && A.normalize(x, SR, { targetDb: this.fixLevel(line, fix) });
        if (this.sceneId !== scId) return;              // die Runde wurde inzwischen beendet
        if (n && !n.silent && this.takes.get(line.i) === fix.old && this.ui === u) {
          msg = gap ? VD.t('Dein Gerät war kurz überlastet, die Aufnahme kann Lücken haben. Schließe andere Programme und nimm nochmal auf.') : VD.t('Eingesetzt! Nochmal aufnehmen oder auf „Fertig“ tippen.');
          await this.applyFix((b) => A.patchPart(b, SR, fix.sel, n.data, this.recShift + from), msg); ok = true;
        }
      } catch (e) { console.error(e); VD.toast(VD.t('Aufnahme konnte nicht verarbeitet werden'), 'warn'); msg = ''; }
      this.stopping = false;
      if (this.ui !== u) return;
      this.setBusy(null); u.last = 'take'; u.status.textContent = msg;
      this.sendProg('idle');
      if (ok) this.fx('submit');
    }
    /* Das neue Wort soll so laut werden wie die Stelle, die es ersetzt (höchstens 6 dB neben der normalen Lautstärke) */
    fixLevel(line, fix) {
      const o = fix.old, x = this.makeTake(line, o.base, o.lead, o.gainDb, false, o.fixed).data.slice(Math.round(fix.sel[0] * SR), Math.round(fix.sel[1] * SR)), n = A.normalize(x, SR);
      return n.silent ? G.voiceTargetDb : VD.clamp(n.levelDb, G.voiceTargetDb - 6, G.voiceTargetDb + 6);
    }

    /* ---------- Countdown vor der Aufnahme: Einstellung auf der Startseite (pro Gerät, Standard: aus) ---------- */
    showCount(u, n) {
      if (!u.screen) return;
      let el = u.count;
      if (n == null) { if (el) { el.remove(); u.count = null; } return; }
      if (!el) { el = u.count = h('div', { class: 'dp-count', 'aria-live': 'polite' }); u.screen.append(el); }
      el.replaceChildren(h('b', { text: String(n) }));   // neues Element, damit die kleine Einblend-Animation jedes Mal neu startet
    }

    /* Zählt von secs bis 1 herunter (ein Ton und ein kurzes Vibrieren pro Sekunde), dann der höhere Start-Ton. Liefert
       true, wenn die Aufnahme jetzt beginnen darf, false bei Abbruch (Knopf, Seite im Hintergrund, anderer Bildschirm).
       true kommt erst, wenn der Start-Ton verklungen ist: Erst danach setzt doRecord() die Aufnahme-Marke, so landet
       nichts vom Countdown in der Aufnahme (auch nicht über den Lautsprecher). */
    countdown(u, secs) {
      return new Promise((resolve) => {
        let n = secs, timer = null, done = false;
        const onVis = () => { if (document.hidden) cancel(); };
        const end = (ok) => {
          if (done) return; done = true;
          clearTimeout(timer); document.removeEventListener('visibilitychange', onVis);
          if (this._cdCancel === cancel) this._cdCancel = null;
          this.showCount(u, null);
          resolve(ok);
        };
        const cancel = () => { end(false); if (this.ui === u && this.busy === 'cd') this.setBusy(null); };
        this._cdCancel = cancel;
        document.addEventListener('visibilitychange', onVis);
        this.setBusy('cd'); u.status.textContent = '';
        const step = () => {
          if (done) return;
          if (n > 0) {
            this.showCount(u, n); this.fx('tick'); VD.vibrate(15);
            n--; timer = setTimeout(step, 1000);
          } else {
            this.showCount(u, null); this.fx('go'); VD.vibrate(30);
            const outMs = Math.min(600, Math.round(VD.audio.latency() * 1000));
            timer = setTimeout(() => { if (this.busy === 'cd') { this.setBusy(null); end(true); } else end(false); }, 420 + outMs);   // Ton + Ausgabeverzögerung abwarten
          }
        };
        step();
      });
    }

    /* Ton der eben beendeten Aufnahme holen (Rohton ab recMark, höchstens recDur Sekunden). gap: Das Gerät war überlastet, es fehlt etwas. */
    async grab() {
      const sr = this.mic.sr;
      const latMs = this.micLatencyMs();
      const lat = Math.round((latMs / 1000) * sr);
      // Warten, bis der verzögerte Ton wirklich da ist (feste Wartezeit schnitt auf langsamen Geräten das Ende ab)
      const need = this.recMark + Math.round(Math.min(this.recDur, (performance.now() - this.recT) / 1000) * sr) + lat;
      await VD.sleep(latMs + 30);
      for (let i = 0; i < 40 && this.mic.running && this.mic.mark() < need; i++) await VD.sleep(15);
      const gap = Math.max(0, (need - this.mic.mark()) / sr) > 0.12;      // Ton fehlt: Das Gerät war überlastet
      const end = Math.min(this.mic.mark(), this.recMark + Math.round(this.recDur * sr) + lat);
      const raw = this.mic.slice(this.recMark + lat, end); this.mic.hold = null;
      if (raw.length > sr * 0.3 && !raw.some((v) => v)) this.mic.bad = true;   // vollkommene Stille: So klingt kein Mikrofon, das noch läuft
      return { raw, gap };
    }
    /* Hintergrundgeräusche filtern (falls an) und auf die Rate des Spiels bringen */
    async cleanUp(raw) {
      const sr = this.mic.sr, clean = VD.Denoise.enabled ? await VD.Denoise.clean(await VD.audio.resample(raw, sr, 48000)) : null;
      return VD.audio.resample(clean || raw, clean ? 48000 : sr, SR);
    }

    async finishRecord(manual) {
      if (this.busy !== 'rec' || this.stopping) return;
      this.stopping = true;
      clearInterval(this._lvl);
      this.stopPlayback();
      const u = this.ui, line = u.line, scId = this.sceneId;
      if (this._fix) return this.finishFix(u, line, scId);
      if (this.recMark == null) {   // gestoppt, bevor die Aufnahme lief: nichts zu verarbeiten
        this.stopping = false; this.setBusy(null); this.sendProg('idle');
        u.status.textContent = VD.t('Ich habe fast nichts gehört. Sprich näher ans Mikro und nimm nochmal auf.'); return;
      }
      const { raw, gap } = await this.grab(), sr = this.mic.sr;
      u.status.textContent = VD.t('Verarbeite …');
      // Sofort wieder gestoppt (z. B. schnell zweimal getippt): kaum Ton da. Kein Fehler, nur der Hinweis wie bei einer stillen Aufnahme.
      const tooShort = raw.length < Math.round(sr * 0.08);
      if (!tooShort) try {
        const n = A.normalize(await this.cleanUp(raw), SR, { targetDb: G.voiceTargetDb });
        const pad = Math.round((this.recShift || 0) * SR);
        if (pad > 0) { const d = new Float32Array(pad + n.data.length); d.set(n.data, pad); n.data = d; }
        const take = await this.buildTake(line, n.data, this.recShift || 0, n.gainDb, n.silent, this.fxKey(), null);
        u.range = null;                                 // neue Aufnahme: ein Teil muss neu gewählt werden
        this.fxPillSync();
        if (this.sceneId !== scId) return;              // die Runde wurde inzwischen beendet
        u.last = 'take'; this.setTake(u, line, take);
      } catch (e) {
        console.error(e); VD.toast(VD.t('Aufnahme konnte nicht verarbeitet werden'), 'warn');
      }
      this.stopping = false;
      if (this.ui !== u) return;                        // inzwischen woanders
      this.setBusy(null);
      const t = this.takes.get(line.i);
      u.status.textContent = tooShort ? VD.t('Ich habe fast nichts gehört. Sprich näher ans Mikro und nimm nochmal auf.')
        : !t ? VD.t('Die Aufnahme hat nicht geklappt. Versuche es nochmal.')
        : t.silent ? VD.t('Ich habe fast nichts gehört. Sprich näher ans Mikro und nimm nochmal auf.')
        : gap ? VD.t('Dein Gerät war kurz überlastet, die Aufnahme kann Lücken haben. Schließe andere Programme und nimm nochmal auf.')
        : this.syncInfo(t);
      this.sendProg('idle');
      this.fx('submit');
      if (manual) VD.vibrate(10);
    }

    /* ---------- Wellenform: Original (lila) und eigene Aufnahme (grün) ---------- */
    peaksOf(data, line) {
      const N = 160, total = line.s1 - line.s0, out = new Array(N).fill(0), per = (total * SR) / N;
      let mx = 0;
      for (let b = 0; b < N; b++) {
        const i0 = Math.floor(b * per), i1 = Math.min(data.length, Math.floor((b + 1) * per));
        let m = 0; for (let i = i0; i < i1; i++) { const v = Math.abs(data[i]); if (v > m) m = v; }
        out[b] = m; if (m > mx) mx = m;
      }
      return out.map((v) => (mx > 0.002 ? v / mx : 0));
    }
    /* Der Positionsstrich ist ein eigenes Element und gleitet per CSS (das erledigt die Grafikkarte, so wie beim Balken
       unter dem Bild). Beim Anhören des eigenen Takes muss deshalb gar nichts mehr pro Bild gezeichnet werden; während
       der Aufnahme wird nur die wachsende eigene Kurve nachgezeichnet, etwa 30 Mal pro Sekunde. */
    waveStart(mode, started, line) {
      const w = this.wv, u = this.ui; if (!w || !u) return;
      const dur = line.s1 - line.s0, lead = Math.max(0, (started.vt0 || line.s0) - line.s0);
      w.mode = mode; w.run = true; w.dur = dur; w.t0 = started.t0 - lead * 1000;
      const p0 = Math.min(1, Math.max(0, (performance.now() - w.t0) / 1000 / dur));
      if (u.part) u.part.run(p0);
      const el = u.pos;
      el.style.transition = 'none'; el.style.transform = `translateX(${p0 * 100}%)`; el.hidden = false;
      void el.offsetWidth;
      el.style.transition = `transform ${Math.max(0, dur * (1 - p0))}s linear`; el.style.transform = 'translateX(100%)';
      if (mode !== 'rec') { this.waveRender(); return; }
      w.lat = (this.micLatencyMs() + 10) / 1000; w.mine = new Array(160).fill(0); w.raw = new Array(160).fill(0); w.rmax = 0; w.lastB = -1;
      if (this.mic && this.mic.takePeak) this.mic.takePeak();   // alten Höchstwert verwerfen
      // Zeitgeber statt „jedes Bild“: So entsteht nur dann ein neues Bild, wenn auch wirklich neu gezeichnet wird
      const tick = () => {
        if (!w.run || this.wv !== w) return;
        if (this.mic) {
          // Wie nach der Aufnahme: auf den lautesten Moment normiert, frühere Balken passen sich mit an
          // Das Mikrofon meldet mit Verzögerung: Der Pegel gehört zu einem früheren Zeitpunkt (so wie bei der fertigen Aufnahme)
          const tPos = Math.max(0, ((performance.now() - w.t0) / 1000 - w.lat) / dur);
          const b = Math.min(159, Math.floor(tPos * 160)); const pk = (this.mic.takePeak ? this.mic.takePeak() : this.mic.peak) || 0;
          // alle Balken seit dem letzten Schritt füllen (bei kurzen Zeilen liegen mehrere dazwischen), sonst entstünden Lücken
          for (let k = w.lastB < 0 ? b : Math.min(b, w.lastB + 1); k <= b; k++) if (pk > w.raw[k]) w.raw[k] = pk;
          w.lastB = b;
          if (pk > w.rmax) w.rmax = pk;
          const ref = Math.max(w.rmax, 0.01);
          for (let k = 0; k < 160; k++) w.mine[k] = Math.min(1, w.raw[k] / ref);
        }
        this.waveRender();
        w.timer = setTimeout(tick, 33);
      };
      w.timer = setTimeout(tick, 33);
    }
    waveStop() {
      const w = this.wv; if (!w) return;
      w.run = false; clearTimeout(w.timer);
      const el = this.ui && this.ui.pos;
      if (this.ui && this.ui.part) this.ui.part.run(null);
      if (el) { el.style.transition = 'none'; el.hidden = true; }
      this.waveRender();
    }
    /* Zeichnet die Wellenform. Was sich nicht bewegt (Hintergrund, Original und – außer während der Aufnahme – die eigene
       Aufnahme), wird einmal auf eine zweite Zeichenfläche gemalt und danach nur noch kopiert. Neu gezeichnet wird nur
       während der Aufnahme die wachsende eigene Kurve. Der Positionsstrich liegt als eigenes Element darüber. */
    waveRender() {
      const w = this.wv, c = this.ui && this.ui.live;
      if (!w || !c || !c.isConnected) return;
      const dpr = window.devicePixelRatio || 1, cw = c.clientWidth, ch = c.clientHeight;
      if (!cw || !ch) return;
      const W = Math.round(cw * dpr), H = Math.round(ch * dpr);
      let redraw = false;
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; redraw = true; }
      const wc = VD.waveColors();
      const live = !!w.run && w.mode === 'rec';   // eigene Kurve ändert sich gerade laufend
      const key = W + 'x' + H + (live ? 'L' : 'S') + VD.theme.get();
      if (w.cacheKey !== key || (!live && w.cacheMine !== w.mine)) {
        const off = w.cache || (w.cache = document.createElement('canvas'));
        off.width = W; off.height = H;
        const og = off.getContext('2d'); og.setTransform(dpr, 0, 0, dpr, 0, 0);
        og.fillStyle = wc.bg; og.fillRect(0, 0, cw, ch);
        waveArea(og, w.orig, cw, ch, wc.a, wc.aLine);
        if (!live) waveArea(og, w.mine, cw, ch, wc.b, wc.bLine);
        w.cacheKey = key; w.cacheMine = w.mine; redraw = true;
      }
      if (!live && !redraw) return;   // nichts hat sich geändert
      const g = c.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.drawImage(w.cache, 0, 0);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (live) waveArea(g, w.mine, cw, ch, wc.b, wc.bLine);
    }

    micLatencyMs() {
      try {
        const t = this.mic.stream.getAudioTracks()[0];
        const l = t && t.getSettings && t.getSettings().latency;
        if (typeof l === 'number' && l > 0 && l < 0.5) return Math.round(l * 1000);
      } catch { /* ignore */ }
      return DEFAULT_LAT_MS;
    }

    async doTake(from, to) {
      if (this.busy === 'take' && from == null) { this.stopPlayback(); this.setBusy(null); return; }
      const u = this.ui, line = u.line, t = this.takes.get(line.i);
      if (!t || !t.data) return;
      this.stopPlayback();
      u.last = 'take'; this.setBusy('take');
      u.status.textContent = '';
      const st = await this.playSeg(line, { from, to, audio: VD.audio.fromFloat(t.data, SR), subtitle: false, onEnd: () => { this.stopPlayback(); this.setBusy(null); } });
      if (st) this.waveStart('take', st, line);
    }

    /* ---------- Weiter / Zurück / Fertig ---------- */
    go(d) {
      if (this.busy) return;
      const u = this.ui;
      const t = this.takes.get(u.line.i);
      if (d > 0) {
        if (!t) return;
        this.uploadTake(u.line.i, t);
        if (this.cur >= this.lines.length - 1) { this.finish(); return; }
        this.cur++; this.fx('click'); this.showLine();
      } else if (this.cur > 0) {
        if (t) this.uploadTake(u.line.i, t);
        this.cur--; this.fx('click'); this.showLine();
      }
    }

    /* Jeder Take wird nur einmal geschickt; eine neue Aufnahme ist ein neues Objekt mit sent: false.
       force: nach einem Verbindungsabbruch alles noch einmal schicken. */
    uploadTake(i, t, force) {
      if (!this.link || !t.data || (t.sent && !force)) return;
      t.sent = true; t.v = this._upv = (this._upv || 0) + 1;
      // Schön der Reihe nach: Der Host nimmt nur wenige Übertragungen gleichzeitig an und trennt Geräte, die ihn überschütten
      const link = this.link, sc = this.sceneId;
      this._ups = (this._ups || Promise.resolve()).then(async () => {
        if (this.link !== link || this.takes.get(i) !== t || !t.data) return;
        await link.sendBlob('take', { i, sr: SR, v: t.v, sc }, new Uint8Array(VD.f32ToI16(t.data).buffer));
        if (!this.local) await VD.sleep(40);
      }).catch(() => {});
    }
    /* Der Host speichert den Stand: alles Fertige abliefern und Bescheid geben. Eine laufende Aufnahme wird verworfen. */
    async flush() {
      const u = this.ui, link = this.link;
      if (u && (this.busy === 'rec' || this.busy === 'cd') && !this.stopping) { this.stopAll(); this.setBusy(null); }
      for (let k = 0; k < 60 && (this.stopping || this._fxWork); k++) await VD.sleep(50);   // gerade beendete Aufnahme wird noch verarbeitet
      for (const [i, t] of this.takes) this.uploadTake(i, t);
      await this._ups;
      if (link) link.send({ t: 'flushed' });
    }

    finish() {
      this.stopAll();
      this.finished = true;
      this.send({ t: 'done' });
      this.sendProg('done');
      this.saveState();
      this.setView('submitted', () => this.vSubmitted(), true);
      this.fx('fanfare'); VD.vibrate(30);
    }

    vSubmitted() {
      this._roster = h('div', { class: 'roster' });
      const edit = h('button', { class: 'btn ghost', onclick: () => { this.send({ t: 'undone' }); if (!this.lazy) this.cur = 0; this.showLine(); } }, VD.t('Nochmal bearbeiten'));
      const el = h('section', { class: 'pc-view center' }, this._sent = h('div', { class: 'sent', role: 'status' }),
        h('p', { class: 'lead', id: 'wait-n', text: VD.t('Warte auf die anderen …') }), this._roster, edit);
      this._sent._all = null; this.sentSync();
      requestAnimationFrame(() => this.updateRoster());
      return el;
    }
    /* „Abgegeben!“ erscheint erst, wenn der Host jede Aufnahme bestätigt hat. Vorher darf man die Seite nicht schließen. */
    sentSync() {
      const box = this._sent, all = [...this.takes.values()].every((t) => t.ack); if (!box || box._all === all) return;
      box._all = all;
      box.replaceChildren(...(all ? [h('div', { class: 'check-pop' }, '✓'), h('h2', { text: VD.t('Abgegeben!') }), this.local ? '' : h('p', { class: 'hint', text: VD.t('Alles ist angekommen. Du kannst auf das Ergebnis warten oder die Seite schließen.') })]
        : [h('span', { class: 'spinner' }), h('h2', { text: VD.t('Wird gesendet …') }), h('p', { class: 'hint', text: VD.t('Lass die Seite noch offen.') })]));
    }
    /* Zuschauen: Fortschritt der anderen, wie nach dem Abgeben */
    vSpectate(m) {
      this._roster = h('div', { class: 'roster' });
      const el = h('section', { class: 'pc-view center' }, h('h2', { text: VD.t(m.title || 'Gleich bist du dabei') }),
        h('p', { class: 'lead', text: m.text ? VD.t(m.text) : '' }), h('p', { class: 'hint', id: 'wait-n', text: '' }), this._roster);
      requestAnimationFrame(() => this.updateRoster());
      return el;
    }
    updateRoster() {
      if (!this._roster || !this._roster.isConnected) return;
      const open = this.roster.filter((p) => !p.done).length;
      const w = VD.$('#wait-n', this.body); if (w) w.textContent = this.roster.length ? (open ? VD.t('Warte noch auf {n} Spieler …', { n: open }) : VD.t('Alle sind fertig!')) : VD.t('Warte auf die anderen …');
      this._roster.replaceChildren(...this.roster.map((p) => h('div', { class: 'ro-card' + (p.done ? ' done' : ''), 'data-id': p.pid, style: { '--c': p.color } },
        VD.ui.avatar(p, 'lg'), h('b', { text: p.pid === this.pub ? VD.t('{name} (du)', { name: p.name }) : p.name }),
        h('small', { text: p.done ? VD.t('✓ Fertig') : VD.t('Zeile {c}/{t}', { c: p.cur, t: p.total }) }))));
    }

    sendProg(st) {
      if (!this.lines.length) return;
      this.send({ t: 'prog', cur: this.cur + 1, st: st || 'idle' });
    }

    vFinal(m) {
      this.stopPremiere(); this.fin = null;
      if (!(m && m.noMix) && !this.local && this.scene && this.scene.watch && !this.mix) {
        return h('section', { class: 'pc-view center' }, h('div', { class: 'medal', text: '🎬' }), h('h1', { text: VD.t('Premiere!') }),
          h('p', { class: 'lead', text: VD.t('Das Ergebnis wird gerade auf dein Gerät geladen …') }), h('p', { class: 'hint', text: VD.t('Bis dahin läuft es beim Host auf dem Bildschirm.') }));
      }
      if (this.local || !this.mix || !this.scene) {
        return h('section', { class: 'pc-view center' }, h('div', { class: 'medal', text: '🎬' }), h('h1', { text: VD.t('Premiere!') }),
          h('p', { class: 'lead', text: this.local ? VD.t('Die Szene läuft auf diesem Bildschirm.') : VD.t('Die Szene läuft beim Host auf dem Bildschirm.') }),
          h('p', { class: 'hint', text: VD.t('Der Host führt euch danach zurück in die Lobby.') }));
      }
      const first = this.lines.find((l) => l.img), stillSrc = first ? first.img : this.stillUrl;
      const still = h('img', { class: 'dp-still', alt: '', src: stillSrc || '' }); if (!stillSrc) still.hidden = true;
      let video = null;
      if (this.videoUrl) { video = this.vEl || (this.vEl = VD.Video.create(this.videoUrl, this.videoMime, 'dp-video')); video.hidden = true; }
      const bar = h('i', { class: 'dp-barfill' });
      const status = h('p', { class: 'hint dp-status', text: '' });
      this.fin = { still, video, bar, status };
      const screen = h('div', { class: 'dp-screen' }, still, video, h('div', { class: 'dp-bar' }, bar));
      this.fitScreen(screen, video);
      return h('section', { class: 'pc-view dub-play' },
        h('div', { class: 'dp-head' }, h('b', { class: 'dp-title', text: this.scene.title }), h('span', { class: 'dp-n', text: VD.t('Premiere').toUpperCase() })),
        screen,
        status,
        VD.Export.buttons(() => this.mix ? { videoUrl: this.videoUrl, src: this.videoBlob, dur: this.mix.duration, mime: this.videoMime, f32: this.mix.getChannelData(0), sr: this.mix.sampleRate, title: this.scene.title } : null),
        h('p', { class: 'hint', text: VD.t('Der Host startet gemeinsame Wiederholungen und führt euch danach zurück in die Lobby.') }));
    }
    /* Gemeinsamer Start vom Host, von Anfang an oder ab einer Stelle (Springen, Fortsetzen) */
    onReplay(inMs, from) {
      const f = this.fin; if (!f || this.viewKey !== 'final' || !this.mix) return;
      clearTimeout(this.replayTimer);
      f.status.textContent = from ? '' : VD.t('Gleich geht es los …');
      this.replayTimer = setTimeout(() => { if (this.fin === f) f.status.textContent = ''; }, inMs);
      const p = this.finPlayer || (this.finPlayer = new VD.ScenePlayer({ video: f.video, buf: this.mix, onEnd: () => { f.bar.style.transition = 'none'; f.bar.style.transform = 'scaleX(1)'; } }));
      this.finBar(from, false);
      const my = p.play(from, inMs), token = p.token;
      my.then(() => {
        if (p.token !== token || this.fin !== f) return;
        this.finBar(p.pos, true);
        if (f.video) VD.Video.frameReady(f.video, from).then(() => { if (p.token === token) { f.video.hidden = false; f.still.hidden = true; } });
      });
    }
    onReplayPause(at) {
      const f = this.fin, p = this.finPlayer; if (!f || !p) return;
      clearTimeout(this.replayTimer); p.pause(at); this.finBar(at, false);
      f.status.textContent = at >= p.dur - 0.05 ? '' : VD.t('Der Host hat angehalten.');
    }
    finBar(at, run) {
      const b = this.fin && this.fin.bar, d = this.mix ? this.mix.duration : 1; if (!b) return;
      b.style.transition = 'none'; b.style.transform = `scaleX(${Math.min(1, at / d)})`;
      if (run) { void b.offsetWidth; b.style.transition = `transform ${Math.max(0, d - at)}s linear`; b.style.transform = 'scaleX(1)'; }
    }
    stopPremiere() {
      clearTimeout(this.replayTimer);
      if (this.finPlayer) { this.finPlayer.destroy(); this.finPlayer = null; }
    }

    destroy() {
      this.destroyed = true;
      document.body.classList.remove('in-round');
      if (this.langOff) { this.langOff(); this.langOff = null; }   // sonst zeichnet ein entfernter Mitspieler bei jedem Sprachwechsel weiter
      this.pvc.close();
      this.stopPremiere();
      this.resetScene();   // stoppt alles und gibt Bilder, Video und Ton der Szene frei
      clearInterval(this._lvl); clearTimeout(this._mtimer);
      document.removeEventListener('vt-theme', this._onRedraw);
      window.removeEventListener('resize', this._onRedraw);
      if (!this.local) VD.wake.off();
    }
  };

  /* Listen gleiten beim Neuzeichnen weich an ihre neuen Plätze (js/motion.js, VD.motion.flip) */
  const P = VD.Controller.prototype, F = VD.motion.wrapFlip;
  F(P, 'updateRoles', function () { return this._roles && this._roles.lastChild; }, { pop: true });
  F(P, 'updateLobbyList', function () { return this._list; });
  F(P, 'updateRoster', function () { return this._roster; });
  // Handy-Lobby: Teile darunter rutschen weich nach, wenn die Wunschrollen oder die Spielerliste die Höhe ändern
  const parts = function () { const v = this.viewKey === 'lobby' && this.body && this.body.firstElementChild; return v ? v.children : null; };
  ['updateRoles', 'updateLobbyList'].forEach((n) => VD.motion.wrapLayout(P, n, parts));
})();
