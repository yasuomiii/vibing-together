/* Host-Bildschirm: alle Ansichten (Lobby, Laden, Aufnahme, Ergebnis) */
(function () {
  const VD = (window.VD = window.VD || {});
  const h = VD.h;

  function qrSvg(url) {
    try {
      const qr = qrcode(0, 'M');
      qr.addData(url); qr.make();
      return qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
    } catch (e) { console.warn('QR', e); return ''; }
  }

  async function filesFromDrop(dt) {
    const entries = Array.from(dt.items || []).map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null)).filter(Boolean);
    if (!entries.length) return Array.from(dt.files);
    const out = [];
    const walk = async (entry, path) => {
      if (entry.isFile) {
        const f = await new Promise((res, rej) => entry.file(res, rej));
        if (path) Object.defineProperty(f, 'webkitRelativePath', { value: path + f.name });
        out.push(f);
      } else if (entry.isDirectory) {
        const r = entry.createReader(), all = [];
        for (;;) { const b = await new Promise((res, rej) => r.readEntries(res, rej)); if (!b.length) break; all.push(...b); }
        for (const e of all) await walk(e, path + entry.name + '/');
      }
    };
    for (const e of entries) await walk(e, '');
    return out;
  }

  /* Auge (durchgestrichen, wenn die Rollen ausgeblendet sind) */
  const eyeIcon = (off) => { const s = h('span', { class: 'eye-i', 'aria-hidden': 'true' }); s.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>' + (off ? '<path d="M3 3l18 18"/>' : '') + '</svg>'; return s; };

  /* Erst nachfragen: Der Knopf zeigt kurz „Sicher?“, der zweite Tipp führt es aus */
  const sure = (b, go) => {
    if (b.dataset.sure) { go(); return; }
    const old = [...b.childNodes];
    b.dataset.sure = '1'; b.textContent = VD.t('Sicher?');
    setTimeout(() => { delete b.dataset.sure; b.replaceChildren(...old); }, 2500);
  };

  const views = {
    /* ---------- Rahmen ---------- */
    /* Kopfzeile (wird bei Sprachwechsel neu gebaut) */
    buildHeader() {
      const full = h('button', { class: 'icon-btn', title: VD.t('Vollbild'), 'aria-label': VD.t('Vollbild'), onclick: () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); } }, '⛶');
      this.dnBtn = VD.Denoise.iconEl(); this.dnBtn.hidden = true;
      const header = h('header', { class: 'h-top' }, h('div', { class: 'brand', text: window.VD_CONFIG.appName }), this.roomChip, h('div', { class: 'h-tools' }, this.dnBtn, VD.ui.themeBtn(), VD.ui.settingsBtn(() => this.local && this.local.ctrl, { lang: 'host', canLang: () => this.state === 'lobby' }), full));
      return header;
    },
    /* Sprachwechsel im Raum (ohne Neuladen): Kopfzeile, Leisten und die Lobby neu zeichnen. Andere Bildschirme (Aufnahme, Ergebnis) wechseln beim nächsten Schritt. */
    relang() {
      const old = this.root.querySelector('header.h-top');
      if (old) old.replaceWith(this.buildHeader());
      this.stripMap = new Map(); this.strip.replaceChildren(); this.barRefs = null;   // Leisten mit neuen Texten neu aufbauen
      this.updateRoomChip(); this.refreshStrip(); this.updateBar();
      if (this.state === 'lobby') { this.showStage('lobby', () => this.buildLobby()); this.renderLobbyPlayers(); this.renderPacks(); this.renderSaves(); }
    },

    buildFrame() {
      this.stage = h('main', { class: 'h-stage', id: 'stage' });
      this.strip = h('footer', { class: 'h-strip', id: 'strip' });
      this.bar = h('div', { class: 'h-bar', id: 'hbar', hidden: true });
      this.roomChip = h('div', { class: 'room-chip' });
      this.root.replaceChildren(this.buildHeader(), this.stage, this.strip, this.bar);
      if (!this.langOff) this.langOff = VD.onLang(() => this.relang());
      this.stripMap = new Map();
      this.barRefs = null;
      // Echte Höhe der Steuerleiste merken: Auf schmalen Bildschirmen ist sie zweizeilig und damit höher als der feste
      // Standardwert. Der Aufnahme-Bereich des Hosts (local-dock) endete sonst hinter der Leiste, Knöpfe lagen übereinander.
      if (window.ResizeObserver) new ResizeObserver(() => { const hh = this.bar.offsetHeight; if (hh) this.root.style.setProperty('--bar-real', hh + 'px'); }).observe(this.bar);

      // Drag & Drop für Packs (nur in der Lobby). Auch im Spiel wird das Ablegen abgefangen,
      // sonst öffnet der Browser die Datei und das laufende Spiel wäre weg.
      window.addEventListener('dragover', (e) => { e.preventDefault(); if (this.state === 'lobby') document.body.classList.add('dragging'); });
      window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
      window.addEventListener('drop', async (e) => {
        e.preventDefault();
        document.body.classList.remove('dragging');
        if (this.state !== 'lobby') return;
        try { this.importFiles(await filesFromDrop(e.dataTransfer)); } catch (x) { console.warn('Ablegen', x); this.setStatus(VD.t('Import fehlgeschlagen'), 'err'); }
      });
    },

    showStage(key, build) {
      const same = this.stageKey === key && !!this.stage.firstElementChild;   // dieselbe Ansicht wird nur neu gezeichnet
      this.stageKey = key;
      if (VD.music && key !== 'boot') VD.music.where(key === 'lobby' ? 'lobby' : 'game');   // Hintergrundmusik nur in der Lobby; beim Erstellen des Raums läuft sie weiter
      const el = build();
      el.classList.add('stage-view');
      if (same) VD.motion.replace(this.stage, el);   // ohne Aus- und Einblenden: es ändert sich ja nichts Sichtbares
      else { VD.motion.enter(el); VD.motion.swap(this.stage, el); }   // alte Ansicht blendet weich aus
      return el;
    },

    updateRoomChip() {
      if (!this.code) { this.roomChip.replaceChildren(h('span', { class: 'rc-off', text: VD.t('Nur lokal') })); return; }
      this.roomChip.replaceChildren(h('span', { class: 'rc-l', text: VD.t('Raum') }), h('b', { class: 'rc-code', text: this.code }));
    },

    /* ---------- Spieler entfernen (✕, darf wieder beitreten) oder sperren (roter Hammer) ---------- */
    kickBtn(p, ask) {
      const go = () => this.removePlayer(p, p.isLocal && this.state !== 'lobby' ? 'ban' : 'kick');
      return h('button', { class: 'kick', type: 'button', title: VD.t('Entfernen (kann wieder beitreten)'), 'aria-label': VD.t('{name} entfernen', { name: p.name }), onclick: (e) => (ask ? sure(e.currentTarget, go) : go()) }, '✕');
    },
    banBtn(p) {
      const b = h('button', { class: 'kick ban', type: 'button', title: VD.t('Sperren (kann nicht mehr beitreten)'), 'aria-label': VD.t('{name} sperren', { name: p.name }), onclick: () => sure(b, () => this.removePlayer(p, 'ban')) });
      b.append(VD.ui.hammer());
      return b;
    },

    /* ---------- Spielerleiste ---------- */
    refreshStrip() {
      const showing = this.state !== 'lobby';
      this.strip.hidden = !showing;
      this.dnBtn.hidden = !showing || !this.local;
      if (!showing) return;
      const ids = new Set();
      const stateText = (p) => {
        if (!p.connected) return VD.t('offline');
        if (!p.assign) return this.phase === 'load' ? '' : VD.t('schaut zu');
        if (this.phase === 'load') return p.loaded ? VD.t('bereit ✓') : VD.t('lädt …');
        if (this.phase === 'final') return '';
        return p.done ? VD.t('fertig ✓') : p.prog ? VD.t('Zeile {c}/{t}', { c: p.prog.cur, t: p.assign.lineIdx.length }) : VD.t('bereit');
      };
      this.list().forEach((p) => {
        ids.add(p.pid);
        let c = this.stripMap.get(p.pid);
        if (c && (c.p !== p || c.local !== p.isLocal)) { c.el.remove(); c = null; }   // war weg und ist neu beigetreten
        if (!c) {
          const fill = h('i', { class: 'vu-fill' });
          const kick = this.kickBtn(p, true), ban = p.isLocal ? '' : this.banBtn(p);
          c = { p, local: p.isLocal, el: h('div', { class: 'ch' }), fill, name: h('span', { class: 'ch-name' }), st: h('em', { class: 'ch-st' }), av: h('span') };
          c.el.append(c.av, h('div', { class: 'ch-meta' }, c.name, c.st), h('div', { class: 'vu' }, fill), ban, kick);
          this.strip.append(c.el);
          this.stripMap.set(p.pid, c);
        }
        c.el.style.setProperty('--c', p.color);
        c.el.classList.toggle('off', !p.connected || !p.active);
        c.el.classList.toggle('done', !!p.done);
        const avKey = (p.emoji || '') + '|' + (p.color || '');
        if (c.avKey !== avKey) { c.avKey = avKey; const av = VD.ui.avatar(p, 'sm'); c.av.replaceWith(av); c.av = av; }
        if (c.name.textContent !== p.name) c.name.textContent = p.name;
        const st = stateText(p); if (c.st.textContent !== st) c.st.textContent = st;
      });
      for (const [pid, c] of this.stripMap) if (!ids.has(pid)) { c.el.classList.add('out'); setTimeout(() => c.el.remove(), 250); this.stripMap.delete(pid); }
      this.stripLoop();
    },
    /* Pegel in der Spielerleiste. Die Schleife läuft nur, solange jemand aufnimmt oder ein Pegel noch ausklingt;
       sonst schläft sie (kein Dauerlauf mit 60 Bildern pro Sekunde in Lobby, Ladebildschirm und Ergebnis).
       refreshStrip weckt sie wieder, sobald sich bei einem Spieler etwas ändert. */
    stripLoop() {
      if (this._stripRaf) return;
      const loop = () => {
        this._stripRaf = 0;
        // Leiste versteckt (Lobby) oder verdeckt (der Host nimmt gerade selbst bildschirmfüllend auf): nichts zu zeichnen
        if (this.strip.hidden || (this.local && this.local.dock.classList.contains('big'))) return;
        let busy = false;
        for (const [pid, c] of this.stripMap) {
          const p = this.players.get(pid);
          if (!p) continue;
          const rec = !!(p.prog && p.prog.st === 'rec');
          p._vu = (p._vu || 0) * 0.8 + (rec ? p.lvl : 0) * 0.2;
          const sc = p._vu < 0.002 ? 0 : Math.min(1, Math.pow(p._vu * 1.4, 0.7));
          if (c._sc !== sc && !(c._sc === 0 && sc === 0)) { c._sc = sc; c.fill.style.transform = `scaleY(${sc})`; }
          if (rec || sc > 0) busy = true;
        }
        if (busy) this._stripRaf = requestAnimationFrame(loop);
      };
      this._stripRaf = requestAnimationFrame(loop);
    },

    /* ---------- Steuerleiste ---------- */
    updateBar() {
      const on = this.state === 'playing';
      this.bar.hidden = !on;
      document.body.classList.toggle('playing', on);
      if (!on) return;
      if (!this.barRefs) {
        const label = h('span', { class: 'bar-l' });
        const next = h('button', { class: 'btn sm', onclick: () => this.hostNext() }, h('span', { text: VD.t('Weiter') }), h('kbd', { text: 'P' }));
        const end = h('button', { class: 'btn sm ghost', onclick: (e) => {
          const b = e.currentTarget;
          if (b.dataset.sure) { this.hostEnd(); return; }
          b.dataset.sure = '1'; b.firstChild.textContent = VD.t('Wirklich beenden?');
          setTimeout(() => { delete b.dataset.sure; b.firstChild.textContent = VD.t('Spiel beenden'); }, 2500);
        } }, h('span', { text: VD.t('Spiel beenden') }));
        const save = h('button', { class: 'btn sm', onclick: () => this.hostSave() }, h('span', { text: VD.t('Speichern & beenden') }));
        this.bar.replaceChildren(label, h('div', { class: 'bar-btns' }, next, save, end));
        this.barRefs = { label, next: next.firstChild, nextBtn: next, save };
      }
      const w = this.list().filter((p) => p.assign && p.active);
      const fin = w.filter((p) => p.done).length;
      this.barRefs.label.textContent = ({ load: VD.t('Szene wird verteilt'), play: VD.t('Aufnahme · {fin}/{n} fertig', { fin, n: w.length }), final: VD.t('Ergebnis') })[this.phase] || '';
      this.barRefs.save.hidden = !(this.phase === 'play' && this.save);
      this.barRefs.nextBtn.hidden = !!this.longPlay;   // Ergebnis: Pause steht schon direkt unter dem Video
      this.barRefs.next.textContent = this.phase === 'play' ? VD.t('Jetzt ansehen') : VD.t('Weiter');
    },

    /* ---------- Lobby ---------- */
    gotoLobby() {
      this.state = 'lobby'; this.phase = 'lobby';
      this.refreshStrip(); this.updateBar();
      document.body.classList.remove('playing');
      this.showStage('lobby', () => this.buildLobby());
      this.renderLobbyPlayers(); this.renderPacks(); this.renderSaves();
    },

    /* ---------- Gespeicherte Stände ---------- */
    async renderSaves() {
      const box = this.lobbyRefs && this.lobbyRefs.saves; if (!box) return;
      const list = await VD.Saves.list(); if (this.lobbyRefs.saves !== box || this.state !== 'lobby') return;
      box.hidden = !list.length;
      this.saveIds = new Set(list.map((s) => s.packId));
      const when = (t) => { try { return new Date(t).toLocaleString(VD.lang, { dateStyle: 'medium', timeStyle: 'short' }); } catch { return new Date(t).toLocaleString(); } };
      box.lastChild.replaceChildren(...list.map((s) => {
        const pack = this.savePack(s), who = s.groups.map((g) => g.name).join(', ');
        const go = h('button', { class: 'btn sm primary', type: 'button', disabled: !pack, onclick: async () => { go.disabled = true; const fresh = await VD.Saves.get(s.id).catch(() => null); if (fresh) await this.startGame(fresh); if (go.isConnected) go.disabled = false; } }, VD.t('Weitermachen'));
        return h('div', { class: 'pk', 'data-id': s.id }, h('span', { class: 'pk-thumb' }, pack && pack.iconUrl ? h('img', { src: pack.iconUrl, alt: '' }) : '💾'),
          h('div', { class: 'pk-m' }, h('b', { text: s.packName }), h('small', { text: VD.t('{n} von {m} Zeilen aufgenommen', { n: s.n, m: s.total }) + ' · ' + when(s.updated) }), h('small', { text: pack ? who : VD.t('Das Pack fehlt. Lade es noch einmal, dann geht es weiter.') })),
          h('div', { class: 'pk-act' }, go, h('button', { class: 'btn sm', type: 'button', title: VD.t('Den Stand als Datei speichern, zum Aufheben oder für ein anderes Gerät'), onclick: async (e) => {
            const b = e.currentTarget; if (b.disabled) return; b.disabled = true;
            try { VD.Export.save(await VD.Saves.toFile(s.id, (p) => { b.textContent = p + ' %'; }), VD.Export.name(s.packName).replace(/_[^_]*$/, '') + '_' + VD.t('Spielstand') + '.zip'); VD.toast(VD.t('Der Stand liegt als Datei bei deinen Downloads.'), 'ok'); }
            catch (x) { console.warn('Stand als Datei', x); VD.toast(VD.t('Speichern hat nicht geklappt: {e}', { e: (x && x.message) || x }), 'warn'); }
            b.disabled = false; b.textContent = VD.t('Als Datei');
          } }, VD.t('Als Datei')), h('button', { class: 'kick', type: 'button', 'aria-label': VD.t('{name} löschen', { name: s.packName }), title: VD.t('Stand löschen'), onclick: async (e) => {
            const b = e.currentTarget;
            if (VD.Export.active) { VD.toast(VD.t('Warte, bis das Speichern des Videos fertig ist.'), 'warn'); return; }
            if (b.dataset.sure) { try { await VD.Saves.remove(s.id); } catch (x) { console.warn(x); } this.renderSaves(); return; }
            b.dataset.sure = '1'; b.textContent = VD.t('Sicher?'); setTimeout(() => { delete b.dataset.sure; b.textContent = '✕'; }, 2500);
          } }, '✕')));
      }));
    },

    /* Umschalter „Charaktere verteilen“ */
    assignSeg() {
      const wrap = h('div', { class: 'seg', role: 'group', 'aria-label': VD.t('Charaktere verteilen') });
      [{ v: 'random', t: VD.t('Zufällig') }, { v: 'fair', t: VD.t('Fair') }].forEach((o) => {
        const b = h('button', { class: 'seg-b' + (this.settings.assign === o.v ? ' on' : ''), onclick: () => {
          this.setSetting('assign', o.v);
          VD.$$('.seg-b', wrap).forEach((x) => x.classList.remove('on')); b.classList.add('on');
          VD.sfx.play('tap'); this.updateLobbySummary(); this.onSettingsChanged();
        } }, o.t);
        wrap.append(b);
      });
      return h('div', { class: 'field' }, wrap);
    },

    /* Dub-Packs herunterladen: erst erklären, wohin es geht (lässt sich mit "Nicht mehr anzeigen" abschalten) */
    openPackSite() { VD.ui.openPackInfo(null, true); },

    /* Schalter "Wunschrolle" (gleiche Optik wie der Geräusch-Filter) */
    wishSwitch() {
      const b = h('button', { class: 'dn-switch', type: 'button', role: 'switch', onclick: () => {
        this.setSetting('wishes', this.settings.wishes === false);
        VD.sfx.play('tap'); this.onSettingsChanged();
      } }, h('i'), h('span', { text: VD.t('Wunschrollen erlauben') }));
      this._wishBtn = b;
      this.syncWishSwitch();
      return b;
    },
    syncWishSwitch() {
      const b = this._wishBtn;
      if (!b) return;
      const on = this.settings.wishes !== false;
      b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on));
    },
    /* Schalter "Stimmeffekte erlauben" (gleiche Optik wie der Wunschrollen-Schalter) */
    fxSwitch() {
      const b = h('button', { class: 'dn-switch', type: 'button', role: 'switch', onclick: () => {
        this.setSetting('effects', this.settings.effects === false);
        VD.sfx.play('tap'); this.onSettingsChanged();
      } }, h('i'), h('span', { text: VD.t('Stimmeffekte erlauben') }));
      this._fxBtn = b;
      this.syncFxSwitch();
      return b;
    },
    syncFxSwitch() {
      const b = this._fxBtn;
      if (!b) return;
      const on = this.settings.effects !== false;
      b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on));
    },
    onSettingsChanged() { this.syncWishSwitch(); this.syncFxSwitch(); this.onRosterChanged(); },

    buildLobby() {
      const join = h('section', { class: 'panel join' });
      if (this.code) {
        const url = VD.joinUrl(this.code);
        const plate = h('div', { class: 'qr-plate' });
        plate.innerHTML = qrSvg(url);
        join.append(
          h('h2', { text: VD.t('Mitspielen: am Handy oder am PC') }),
          h('div', { class: 'join-row' }, plate, h('div', { class: 'join-info' },
            h('div', { class: 'code-big', 'aria-label': VD.t('Raum-Code {c}', { c: this.code.split('').join(' ') }) }, ...this.code.split('').map((ch, i) => h('span', { style: { '--i': i }, text: ch }))),
            VD.ui.inviteBtn(this.code))));
      } else {
        join.append(h('h2', { text: VD.t('Nur lokal') }), h('p', { class: 'muted', text: VD.t('Der Online-Raum ist nicht verfügbar. Du kannst trotzdem mit dem Mikro dieses Geräts spielen (z. B. reihum).') }));
      }

      this.lobbyRefs = { players: h('div', { class: 'players' }), packs: h('div', { class: 'pack-list' }), status: h('p', { class: 'status', 'aria-live': 'polite' }), summary: h('span', { class: 'sum' }), warn: h('p', { class: 'warn', hidden: true }), start: null };
      const localBtn = h('button', { class: 'btn sm', onclick: async () => { if (this.local) { this._optOut = true; this.removeLocalPlayer(false); } else { this._optOut = false; await this.addLocalPlayer(); } } });
      this.lobbyRefs.localBtn = localBtn;   // Beschriftung: updateLobbySummary
      if (!this._autoLocal) { this._autoLocal = true; setTimeout(() => this.addLocalPlayer(), 400); }
      const players = h('section', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', { text: VD.t('Mitspieler') }), this.lobbyRefs.summary), this.lobbyRefs.warn, this.lobbyRefs.players, h('div', { class: 'dn-row' }, VD.Denoise.switchEl(), localBtn));

      const rules = h('section', { class: 'panel rules' }, h('h2', { text: VD.t('Charaktere verteilen') }),
        this.assignSeg(),
        h('p', { class: 'rules-d' }, h('b', { text: VD.t('Zufällig') + ': ' }), VD.t('Jeder bekommt ganze Rollen, bei jedem Spiel neu gemischt. Manche haben dann mehr Zeilen als andere.'), h('br'),
          h('b', { text: VD.t('Fair') + ': ' }), VD.t('Jeder bekommt etwa gleich viele Zeilen. Dafür teilen sich manchmal 2 Spieler einen Charakter.')),
        h('div', { class: 'rules-sw' }, this.wishSwitch(), this.fxSwitch()), (this.lobbyRefs.hostRoles = h('div', { class: 'roles', hidden: true }, h('span', { class: 'sub-h', text: VD.t('Deine Wunschrollen (mehrere möglich)') }), h('div', { class: 'role-list' }))));

      const file = h('input', { type: 'file', multiple: true, accept: '.zip,.ini,.txt,.ogg,.ogv,.png,.jpg,.jpeg,.mp4,.webm,audio/*,video/*,image/*', hidden: true, onchange: (e) => { this.importFiles(Array.from(e.target.files)); e.target.value = ''; } });
      const folder = h('input', { type: 'file', multiple: true, hidden: true, webkitdirectory: true, onchange: (e) => { this.importFiles(Array.from(e.target.files)); e.target.value = ''; } });
      const packs = h('section', { class: 'panel packs' },
        h('div', { class: 'packs-h' }, h('h2', { text: VD.t('Dub-Packs') }),
          h('button', { class: 'icon-btn info-btn', type: 'button', title: VD.t('Was sind Dub-Packs?'), 'aria-label': VD.t('Was sind Dub-Packs?'), onclick: (e) => VD.ui.openPackInfo(e.currentTarget) }, 'i')),
        // Oben neue laden, darunter die geladenen Packs
        h('div', { class: 'drop', tabindex: 0, role: 'button', onclick: () => file.click(), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } } },
          h('strong', { text: VD.t('Dub-Pack (ZIP oder Ordner) hierher ziehen') }), h('span', { class: 'muted', text: VD.t('oder klicken zum Auswählen. Gesicherte Spielstände gehen auch.') })),
        h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => file.click() }, VD.t('Dateien wählen')), h('button', { class: 'btn sm', onclick: () => folder.click() }, VD.t('Ordner wählen')), h('button', { class: 'btn sm', onclick: () => this.openPackSite() }, VD.t('Dub-Packs herunterladen'))),
        this.lobbyRefs.status,
        (this.lobbyRefs.favBar = h('div', { class: 'fav-bar', hidden: true })), (this.lobbyRefs.live = h('span', { class: 'sr-only', 'aria-live': 'polite' })), this.lobbyRefs.packs, file, folder);

      const saves = (this.lobbyRefs.saves = h('section', { class: 'panel saves', hidden: true }, h('h2', { text: VD.t('Gespeicherte Stände') }), h('div', { class: 'pack-list' })));

      const start = h('button', { class: 'btn primary xl', onclick: () => this.startGame() }, VD.t('Spiel starten'));
      this.lobbyRefs.start = start;
      const homeBtn = h('button', { class: 'btn link home-btn', onclick: (e) => {
        const b = e.currentTarget;
        if (!b._ask) { b._ask = true; b.textContent = VD.t('Raum wirklich schließen?'); b.classList.add('warn'); b._t = setTimeout(() => { b._ask = false; b.textContent = VD.t('Zur Startseite'); b.classList.remove('warn'); }, 4000); return; }
        clearTimeout(b._t); this.closeRoom();
      } }, VD.t('Zur Startseite'));
      const foot = h('div', { class: 'lobby-foot' }, homeBtn, start);
      this.updateLobbySummary();

      return h('div', { class: 'lobby' }, h('div', { class: 'lobby-grid' }, h('div', { class: 'col' }, join, players), h('div', { class: 'col' }, saves, rules, packs)), foot);
    },

    updateLobbySummary() {
      if (!this.lobbyRefs) return;
      const n = this.list().filter((p) => p.connected).length;
      const pack = VD.Packs.current();
      this.lobbyRefs.summary.textContent = VD.t('{n} Spieler · {pack}', { n, pack: pack ? pack.name : VD.t('noch kein Pack') });
      this.lobbyRefs.localBtn.textContent = this.local ? VD.t('Dieses Gerät entfernen') : VD.t('Mit diesem Gerät mitspielen');
      const can = this.list().some((p) => p.connected && p.canRecord) && !!pack;
      const rec = this.list().filter((p) => p.connected && p.canRecord);
      const sum = this.lobbyRefs.warn;
      if (sum) {
        const chars = pack ? pack.chars : [];
        let msg = '';
        if (!this.local) msg = VD.t('Dieser PC spielt nicht mit (Mikrofon nicht freigegeben oder entfernt). Klicke „Mit diesem Gerät mitspielen“ und erlaube das Mikrofon, wenn du selbst sprechen willst.');
        else if (rec.length < chars.length && pack) msg = rec.length === 1 ? VD.t('Nur 1 Spieler mit Mikrofon: Er spricht alle Charaktere ({chars}).', { chars: chars.join(', ') }) : VD.t('{p} Spieler, {c} Charaktere: Manche sprechen mehrere Rollen.', { p: rec.length, c: chars.length });
        else if (rec.length > chars.length && pack) msg = VD.t('{p} Spieler, {c} Charaktere: Manche teilen sich eine Rolle.', { p: rec.length, c: chars.length });
        sum.textContent = msg; sum.hidden = !msg;
      }
      this.lobbyRefs.start.disabled = !can;
      this.lobbyRefs.start.title = can ? '' : pack ? VD.t('Es braucht mindestens einen Spieler mit Mikrofon.') : VD.t('Lade zuerst ein Dub-Pack.');
    },

    renderLobbyPlayers() {
      if (this.stageKey !== 'lobby' || !this.lobbyRefs) return;
      const box = this.lobbyRefs.players;
      const ps = this.list();
      // Karten bleiben stehen und werden nur aktualisiert. Vorher wurden bei jeder Kleinigkeit (jemand ist bereit,
      // wählt eine Wunschrolle …) alle Karten neu gebaut und sprangen mit ihrer Einblend-Animation neu auf.
      const cards = this.lobbyRefs.cards || (this.lobbyRefs.cards = new Map());
      if (!ps.length) {
        cards.clear();
        box.replaceChildren(h('p', { class: 'empty', text: this.code ? VD.t('Noch niemand da. Andere treten mit dem Code bei (Handy oder PC).') : VD.t('Tippe auf „Mit diesem Gerät mitspielen“.') }));
      } else {
        if (!cards.size) box.replaceChildren();   // Hinweis "Noch niemand da" entfernen
        const seen = new Set();
        ps.forEach((p, i) => {
          seen.add(p.pid);
          let c = cards.get(p.pid);
          const key = (p.emoji || '') + '|' + p.color + '|' + p.name + '|' + p.isLocal;
          if (!c || c.key !== key || c.p !== p) {
            const st = h('em', { class: 'pc-s' });
            const el = h('div', { class: 'pcard', 'data-id': p.pid, style: { '--c': p.color } }, VD.ui.avatar(p, 'lg'), h('span', { class: 'pc-n', text: p.name }), st,
              p.isLocal ? null : this.banBtn(p), this.kickBtn(p, false));
            if (c) c.el.replaceWith(el);
            c = { el, st, key, p, sig: null }; cards.set(p.pid, c);
          }
          const text = !p.connected ? VD.t('getrennt') : !p.canRecord ? VD.t('nur zuschauen') : p.ready ? VD.t('bereit ✓') : VD.t('wartet');
          const ws = p.canRecord && this.wishOn() ? p.wishes || [] : [], wish = ws.length > 3 ? ws.slice(0, 2).join(', ') + ' +' + (ws.length - 2) : ws.join(', ');
          const sig = text + '|' + wish + '|' + (p.connected ? 1 : 0);
          if (c.sig !== sig) {
            c.sig = sig;
            c.el.classList.toggle('off', !p.connected);
            c.st.replaceChildren(text, wish ? h('span', { class: 'pc-w', text: ' · ' + wish }) : '');
          }
          if (box.children[i] !== c.el) box.insertBefore(c.el, box.children[i] || null);
        });
        for (const [pid, c] of cards) if (!seen.has(pid)) { c.el.remove(); cards.delete(pid); }
      }
      this.renderHostRoles();
      this.updateLobbySummary();
    },

    /* Wunschrolle für das Gerät des Hosts (Handys wählen selbst auf dem Handy) */
    renderHostRoles() {
      const box = this.lobbyRefs && this.lobbyRefs.hostRoles;
      if (!box) return;
      const me = this.list().find((p) => p.isLocal && p.canRecord);
      const pk = VD.Packs.current();
      box.hidden = !(me && pk && pk.chars.length && this.wishOn());
      if (box.hidden) return;
      const mine = me.wishes || [];
      const count = pk.chars.map((c) => ({ n: c, k: pk.lines.filter((l) => l.char === c).length }));
      VD.motion.keepFocus(box.lastChild, () => box.lastChild.replaceChildren(...count.map(({ n: c, k }) => {
        const who = this.list().filter((p) => p.canRecord && (p.wishes || []).includes(c)), on = mine.includes(c);
        return h('button', { class: 'role' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on), onclick: () => {
          me.wishes = on ? mine.filter((x) => x !== c) : mine.concat(c);
          VD.sfx.play('tap'); this.onRosterChanged();
        } }, h('b', { text: c }), h('small', { text: VD.lines(k) }),
        who.length ? h('span', { class: 'role-who' }, ...who.map((p) => VD.ui.avatar(p, 'xs'))) : null);
      }).concat(h('button', { class: 'role' + (!mine.length ? ' on' : ''), type: 'button', 'aria-pressed': String(!mine.length), onclick: () => {
        me.wishes = []; VD.sfx.play('tap'); this.onRosterChanged();
      } }, h('b', { text: VD.t('Überrasch mich') })), VD.ui.wishSum(count, mine, this.list().filter((p) => p.canRecord)) || [])));
    },

    onPacksChanged() {
      // Anderes Pack gewählt oder das Vorschau-Pack gelöscht: Vorschau endet überall
      if (this.pv) { const c = VD.Packs.current(); if ((c ? c.id : null) !== this.pv.curId || !VD.Packs.list.some((x) => x.id === this.pv.pack.id)) this.pvAbort(); }
      // Wunschrollen, die es im neuen Pack nicht gibt, fallen weg; alle sehen die neuen Charaktere
      const pk = VD.Packs.current();
      this.list().forEach((p) => { p.wishes = (p.wishes || []).filter((c) => pk && pk.chars.includes(c)); });
      if (this.state === 'lobby') this.onRosterChanged();
      if (this.stageKey === 'lobby') { this.renderPacks(); this.updateLobbySummary(); this.renderSaves(); }
    },

    /* Favoriten: { packId: true } in VD.store (pro Gerät, nicht im Pack). Gelöschte Packs räumt VD.Packs.remove auf. */
    packFavs() { const f = VD.store.get('packfav', {}); return f && typeof f === 'object' ? f : {}; },
    toggleFav(id) {
      const f = Object.assign({}, this.packFavs());
      if (f[id]) delete f[id]; else f[id] = true;
      VD.store.set('packfav', f);
      VD.sfx.play('tap'); this.renderPacks();
    },

    /* "Überrasch mich": zufälliges Pack, wie "Auswählen" aktiviert. Nur Favoriten, wenn der Filter an ist; das aktuelle
       und das zuletzt zufällig gewählte Pack bleiben draußen, solange mindestens zwei zur Auswahl stehen. */
    randomPack() {
      const favs = this.packFavs();
      const nFav = VD.Packs.list.filter((p) => favs[p.id]).length;
      const only = VD.store.get('packfavonly', false) === true && nFav > 0;
      const pool = VD.Packs.list.filter((p) => !only || favs[p.id]);
      const say = (t) => { if (this.lobbyRefs.live) { this.lobbyRefs.live.textContent = ''; setTimeout(() => { this.lobbyRefs.live.textContent = t; }, 50); } };
      if (pool.length < 2) { const t = VD.t('Es gibt nur ein Pack zur Auswahl.'); VD.toast(t, 'warn'); say(t); return; }
      const cur = VD.Packs.current(), last = this._lastRandom;
      let c = pool.filter((p) => (!cur || p.id !== cur.id) && p.id !== last);
      if (!c.length) c = pool.filter((p) => !cur || p.id !== cur.id);
      const pick = c[Math.floor(Math.random() * c.length)];
      this._lastRandom = pick.id;
      VD.sfx.play('click');
      VD.Packs.select(pick.id);                               // zeichnet die Liste neu
      const t = VD.t('Zufällig gewählt: {name}', { name: pick.name });
      VD.toast(t); say(t);
      const el = this.lobbyRefs.packs.querySelector('.pk[data-id="' + pick.id + '"]');
      if (el) {
        const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
        el.classList.add('pk-flash'); setTimeout(() => el.classList.remove('pk-flash'), 1400);
      }
    },

    renderPacks() {
      if (!this.lobbyRefs) return;
      const cur = VD.Packs.current();
      const bar = this.lobbyRefs.favBar;
      const fk = bar.contains(document.activeElement) ? document.activeElement.dataset.k : null;   // Fokus soll beim Neuaufbau nicht verloren gehen
      if (!VD.Packs.list.length) { bar.hidden = true; this.lobbyRefs.packs.replaceChildren(h('p', { class: 'empty', text: VD.t('Noch kein Pack. Ziehe ein Dub-Pack hierher.') })); return; }
      const favs = this.packFavs();
      const nFav = VD.Packs.list.filter((p) => favs[p.id]).length;
      const only = VD.store.get('packfavonly', false) === true && nFav > 0;     // ohne Favoriten gibt es nichts zu filtern
      const tab = (isFav, label) => {
        const act = isFav === only;
        return h('button', { type: 'button', role: 'radio', 'aria-checked': String(act), 'data-k': isFav ? 'favs' : 'all', class: 'seg-b' + (act ? ' on' : '') + (isFav && !nFav ? ' na' : ''), disabled: isFav && !nFav,
          title: isFav && !nFav ? VD.t('Markiere ein Pack mit dem Stern, um es hier zu filtern.') : '',
          onclick: () => { if (act) return; VD.store.set('packfavonly', isFav); VD.sfx.play('tap'); this.renderPacks(); } }, label);
      };
      const sw = h('div', { class: 'seg pk-tabs', role: 'radiogroup', 'aria-label': VD.t('Packs anzeigen') }, tab(false, VD.t('Alle Packs')), tab(true, VD.t('Favoriten')));
      const shown = VD.Packs.list.filter((p) => !only || favs[p.id]);
      const hiddenSel = !!cur && !shown.some((p) => p.id === cur.id);
      const rnd = h('button', { class: 'btn sm fav-rand', type: 'button', 'data-k': 'rand', 'aria-label': VD.t('Zufälliges Pack auswählen'), title: VD.t('Zufälliges Pack auswählen'), onclick: () => this.randomPack() }, '🎲 ' + VD.t('Überrasch mich'));
      bar.replaceChildren(...[sw, rnd, nFav ? null : h('small', { class: 'muted', text: VD.t('Markiere ein Pack mit dem Stern, um es hier zu filtern.') }),
        hiddenSel ? h('small', { class: 'fav-hint', role: 'status', text: VD.t('Ausgewähltes Pack ist ausgeblendet') }) : null].filter(Boolean));
      bar.hidden = VD.Packs.list.length < 2;   // bei einem einzigen Pack gibt es nichts zu filtern
      if (fk) { const f = bar.querySelector('[data-k="' + fk + '"]'); if (f && !f.disabled) f.focus({ preventScroll: true }); }
      const ordered = shown.filter((p) => favs[p.id]).concat(shown.filter((p) => !favs[p.id]));   // Favoriten zuerst, sonst alte Reihenfolge
      const box = this.lobbyRefs.packs, top = box.scrollTop;   // lange Liste: beim Neuaufbau nicht nach oben springen
      box.replaceChildren(...ordered.map((p) => {
        const on = cur && cur.id === p.id, fav = !!favs[p.id];
        const thumb = h('span', { class: 'pk-thumb' }, p.iconUrl ? h('img', { src: p.iconUrl, alt: '' }) : '🎬');
        const sw2 = h('button', { class: 'btn sm' + (on ? ' pk-on' : ''), type: 'button', 'aria-pressed': String(!!on), onclick: () => VD.Packs.select(p.id) }, on ? VD.t('✓ Ausgewählt') : VD.t('Auswählen'));
        const pv = h('button', { class: 'btn sm pk-pv', type: 'button', title: VD.t('Vorschau'), 'aria-label': VD.t('Vorschau') + ': ' + p.name, onclick: () => VD.PackPreview.open(p, this) }, h('span', { 'aria-hidden': 'true', text: '▶' }), h('span', { class: 'pk-pv-t', text: VD.t('Vorschau') }));
        const own = p.lines.some((l) => l.own), subs = h('button', { class: 'btn sm pk-pv pk-subs', type: 'button', title: VD.t('Untertitel importieren'), 'aria-label': VD.t('Untertitel importieren') + ': ' + p.name, onclick: (e) => VD.SubImport.open(p, e.currentTarget, () => this.renderPacks()) },
          h('span', { 'aria-hidden': 'true', text: own ? '✓' : '⤓' }), h('span', { class: 'pk-pv-t', text: VD.t('Untertitel') }));
        const lab = fav ? VD.t('{name} aus den Favoriten entfernen', { name: p.name }) : VD.t('{name} zu den Favoriten', { name: p.name });
        return h('div', { class: 'pk' + (on ? '' : ' off'), 'data-id': p.id }, thumb,
          h('div', { class: 'pk-m' }, h('b', { text: p.name }), h('small', { text: `${VD.lines(p.lines.length)} · ${p.chars.join(', ')}${p.author ? ' · ' + p.author : ''}` })),
          h('div', { class: 'pk-act' }, sw2, pv, subs,
          h('button', { class: 'pk-fav' + (fav ? ' on' : ''), type: 'button', 'aria-pressed': String(fav), 'aria-label': lab, title: lab, onclick: () => this.toggleFav(p.id) }, fav ? '★' : '☆'),
          h('button', { class: 'kick', 'aria-label': VD.t('{name} löschen', { name: p.name }), title: VD.t('Pack löschen'), onclick: (e) => {
            const b = e.currentTarget;
            if (this.saveIds && this.saveIds.has(p.id)) { VD.toast(VD.t('Zu diesem Pack gibt es einen gespeicherten Stand. Lösche zuerst den Stand.'), 'warn'); return; }
            if (b.dataset.sure) { VD.Packs.remove(p.id); return; }
            b.dataset.sure = '1'; b.textContent = VD.t('Sicher?');
            setTimeout(() => { delete b.dataset.sure; b.textContent = '✕'; }, 2500);
          } }, '✕')));
      }));
      box.scrollTop = top;
      // Neu ausgewählt oder Lobby frisch geöffnet: das ausgewählte Pack in der Liste zeigen
      const seen = this._packSeen || {}, el = cur && box.isConnected && (seen.box !== box || seen.id !== cur.id) && [...box.children].find((x) => x.dataset.id === String(cur.id));
      if (el) {
        this._packSeen = { box, id: cur.id };
        const e = el.getBoundingClientRect(), b = box.getBoundingClientRect(), pad = parseFloat(getComputedStyle(box).paddingTop) || 0, up = e.top - b.top - pad, down = e.bottom - b.bottom + pad;
        if (up < 0) box.scrollTop += up; else if (down > 0) box.scrollTop += down;
      }
    },

    setStatus(t, kind) { if (this.lobbyRefs) { this.lobbyRefs.status.textContent = t || ''; this.lobbyRefs.status.className = 'status ' + (kind || ''); } },

    async importFiles(files) {
      if (!files || !files.length) return;
      this.setStatus(VD.t('Lese Dateien …'));
      try {
        // Gesicherte Spielstände erkennen und einlesen, alles andere sind Dub-Packs
        const packs = []; let stands = 0;
        for (const f of files) { if (/\.zip$/i.test(f.name) && (await VD.Saves.fromFile(f, (p) => this.setStatus(VD.t('Lese Dateien …') + ' ' + p + ' %')))) stands++; else packs.push(f); }
        if (stands) { await this.renderSaves(); this.setStatus(VD.t('Spielstand geladen. Oben unter „Gespeicherte Stände“ geht es weiter.'), 'ok'); VD.sfx.play('score'); if (!packs.length) return; }
        const added = await VD.Packs.importFiles(packs, (t) => this.setStatus(t));
        this.setStatus(VD.t(added.length === 1 ? '1 Pack geladen: {names}' : '{n} Packs geladen: {names}', { n: added.length, names: added.map((p) => p.name).join(', ') }), 'ok');
        VD.sfx.play('score');
      } catch (e) { console.error(e); this.setStatus(e.message || VD.t('Import fehlgeschlagen'), 'err'); VD.sfx.play('error'); }
    },

    /* ---------- Spiel-Ansichten ---------- */
    viewLoad(scene) {
      this.showStage('load', () => h('div', { class: 'center load' },
        h('span', { class: 'kicker', text: window.VD_CONFIG.appName }),
        h('h1', { class: 'huge title-in', text: scene.title }),
        h('p', { class: 'lead', text: VD.t('Die Szene wird an alle Spieler geschickt …') }),
        h('div', { class: 'cast', id: 'load-cast' })));
      this.updateLoad();
    },
    updateLoad() {
      const box = VD.$('#load-cast'); if (!box || this.stageKey !== 'load') return;
      // Karten bleiben stehen und werden nur aktualisiert: Diese Funktion läuft während des Ladens alle 200 ms,
      // ein kompletter Neuaufbau ließ die Einblend-Animation jedes Mal von vorn beginnen.
      const cards = box._cards || (box._cards = new Map());
      const ps = this.list().filter((p) => p.assign && p.connected);
      const seen = new Set();
      ps.forEach((p, i) => {
        seen.add(p.pid);
        let c = cards.get(p.pid);
        const key = (p.emoji || '') + '|' + p.color + '|' + p.name;
        if (!c || c.key !== key) {
          const st = h('small');
          const el = h('div', { class: 'cast-card', 'data-id': p.pid, style: { '--c': p.color } }, VD.ui.avatar(p, 'lg'), h('b', { text: p.name }), st);
          if (c) c.el.replaceWith(el);
          c = { el, st, key, ok: null }; cards.set(p.pid, c);
        }
        if (c.ok !== !!p.loaded) { c.ok = !!p.loaded; c.el.classList.toggle('ok', c.ok); c.st.textContent = c.ok ? VD.t('bereit ✓') : VD.t('lädt …'); }
        if (box.children[i] !== c.el) box.insertBefore(c.el, box.children[i] || null);
      });
      for (const [pid, c] of cards) if (!seen.has(pid)) { c.el.remove(); cards.delete(pid); }
    },

    /* Übersicht während der Aufnahme: jeder in seinem eigenen Tempo */
    viewPlay(scene) {
      const cards = new Map();
      const players = this.list().filter((p) => p.assign && p.loaded);
      const el = this.showStage('play', () => h('div', { class: 'playview' },
        h('div', { class: 'pv-head' },
          scene.pack.iconUrl ? h('img', { class: 'pv-icon', src: scene.pack.iconUrl, alt: '' }) : null,
          h('div', {}, h('span', { class: 'kicker', text: window.VD_CONFIG.appName }), h('h1', { text: scene.title }),
            h('p', { class: 'lead', text: VD.t('Jeder nimmt auf seinem eigenen Gerät auf, in seinem eigenen Tempo. Wer fertig ist, wartet.') }))),
        h('div', { class: 'pv-cards' }, players.map((p) => {
          const fill = h('i', { class: 'pv-fill' });
          const st = h('em', { class: 'pv-st', text: '' });
          const card = h('div', { class: 'pv-card', 'data-id': p.pid, style: { '--c': p.color } }, VD.ui.avatar(p, 'lg'), h('b', { text: p.name }),
            h('small', { class: 'pv-char', text: p.assign.chars.join(' · ') + ' · ' + VD.lines(p.assign.lineIdx.length) }), h('div', { class: 'pv-bar' }, fill), st);
          cards.set(p.pid, { card, fill, st, p });
          return card;
        })),
        this.reserved && this.reserved.length ? h('p', { class: 'hint pv-kept', text: VD.t('Aufgehoben für: {names}. Wer mit diesem Namen beitritt, macht dort weiter.', { names: this.reserved.map((g) => g.name).join(', ') }) }) : null,
        (this.playAway = h('div', { class: 'pv-away-list', 'aria-live': 'polite' }))));
      this.playCards = cards;
      this.updatePlay();
      return el;
    },
    updatePlay() {
      if (!this.playCards || this.stageKey !== 'play') return;
      for (const { card, fill, st, p } of this.playCards.values()) {
        const total = p.assign.lineIdx.length || 1;
        const cur = p.prog ? p.prog.cur : 1;
        const f = p.done ? 1 : (cur - 1) / total;
        fill.style.transform = `scaleX(${f})`;
        card.classList.toggle('done', !!p.done);
        card.classList.toggle('live', !p.done && p.prog && p.prog.st === 'rec');
        st.textContent = !p.connected ? VD.t('offline') : p.done ? VD.t('Fertig ✓') : VD.t('Zeile {c}/{t}', { c: cur, t: total }) + (p.prog && p.prog.st === 'rec' ? ' · ' + VD.t('nimmt auf') : '');
      }
      // Wer gerade weg ist (Funkloch, Bildschirm gesperrt): Hinweis mit Möglichkeit, nicht zu warten
      if (this.playAway) {
        const away = [...this.playCards.values()].map((c) => c.p).filter((p) => !p.connected && !p.done && !p.skipped);
        const key = away.map((p) => p.pid).join(',');
        if (this.playAway.dataset.k !== key) {
          this.playAway.dataset.k = key;
          this.playAway.replaceChildren(...away.map((p) => h('div', { class: 'pv-away', style: { '--c': p.color } }, VD.ui.avatar(p, 'xs'),
            h('span', { text: VD.t('{name} ist kurz weg …', { name: p.name }) }),
            h('button', { class: 'btn sm', type: 'button', onclick: () => this.skipAway(p) }, VD.t('Überspringen')))));
        }
      }
      this.updateBar();
    },

    /* Ergebnis: das fertig vertonte Video */
    viewFinal(scene) {
      if (this.fvideoUrl) URL.revokeObjectURL(this.fvideoUrl);
      this.fvideoUrl = URL.createObjectURL(scene.pack.video);
      const v = VD.Video.create(this.fvideoUrl, VD.Scene.videoMime(scene.pack), 'sv-video');
      this.fvideo = v;
      this.finalRefs = {
        chips: h('div', { class: 'pr-cast' }),
        // Kurze Szenen: Auswahl, ob alle mitschauen oder nur der Host
        again: h('button', Object.assign({ class: 'btn primary', type: 'button' }, scene.long ? { onclick: () => this.hostAgain() } : { 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: (e) => VD.ui.menu(e.currentTarget, [{ text: VD.t('Für alle'), run: () => this.hostAgain() }, { text: VD.t('Nur für mich'), run: () => this.hostSolo() }]) }), VD.t('Nochmal ansehen'), scene.long ? null : h('i', { class: 'caret', 'aria-hidden': 'true', text: '▾' })),
        lobby: h('button', { class: 'btn', type: 'button', onclick: () => this.hostLobby() }, VD.t('Zurück zur Lobby'))
      };
      this.finalRefs.dl = VD.Export.buttons(() => { const c = this.finalCtx; if (!c) return null; return { videoUrl: this.fvideoUrl, mime: VD.Scene.videoMime(c.scene.pack), src: c.scene.pack.video, dur: c.scene.dur, f32: c.mix, mix: c.src, sr: window.VDA.SR, title: c.scene.title }; }, true);
      const eye = h('button', { class: 'btn cast-eye', type: 'button', onclick: () => { VD.store.set('castoff', !(VD.store.get('castoff', false) === true)); syncEye(); VD.sfx.play('tap'); } });
      const syncEye = () => { const off = VD.store.get('castoff', false) === true, view = eye.closest('.premiere') || this.finalRefs.view; if (view) view.classList.toggle('nocast', off); eye.replaceChildren(eyeIcon(off), h('span', { text: off ? VD.t('Rollen einblenden') : VD.t('Rollen ausblenden') })); };
      this.finalRefs.btns = h('div', { class: 'row center fin-row' }, this.finalRefs.again, eye, this.finalRefs.dl, this.finalRefs.lobby);
      // Rahmen im Seitenverhältnis des Videos, ohne schwarze Balken
      const fit = () => { const box = v.closest('.dub-screen'), w = v.videoWidth, hh = v.videoHeight; if (box && w && hh) box.style.aspectRatio = String(VD.clamp(w / hh, 0.5, 2.6)); return !!(box && w && hh); };
      v.addEventListener('loadedmetadata', fit); let tries = 0; const ft = setInterval(() => { if (fit() || ++tries > 40) clearInterval(ft); }, 150);
      // Auf das Bild tippen: links zurück, rechts vor, in der Mitte Pause
      const hint = h('div', { class: 'sv-hint', 'aria-hidden': 'true' });
      const tap = (e) => {
        const p = this.longPlay; if (!p) return;
        const r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left) / Math.max(1, r.width), s = VD.seekStep(p);
        if (x < 0.3) p.seek(Math.max(0, p.pos - s)); else if (x > 0.7) p.seek(Math.min(p.dur, p.pos + s)); else p.toggle();
        hint.textContent = x < 0.3 ? '−' + s + ' s' : x > 0.7 ? '+' + s + ' s' : p.playing ? '▶' : '❚❚';
        hint.style.left = x < 0.3 ? '15%' : x > 0.7 ? '85%' : '50%'; hint.classList.remove('on'); void hint.offsetWidth; hint.classList.add('on');
      };
      this.finalRefs.longCtl = VD.LongPlayer.controls(() => this.longPlay);
      this.showStage('final', () => (this.finalRefs.view = h('div', { class: 'dub premiere' },
        h('div', { class: 'rec-top' }, h('span', { class: 'kicker', text: VD.t('Ergebnis · {title}', { title: scene.title }) })),
        h('div', { class: 'dub-screen big' }, h('div', { class: 'sv', title: VD.t('Tippen: links zurück, Mitte Pause, rechts vor'), onclick: tap }, v, hint)),
        h('div', { class: 'long-ctl' }, this.finalRefs.longCtl.el),
        this.finalRefs.chips, this.finalRefs.btns)));
      syncEye();
    },
    finalInfo(recs) {
      this.finalRefs.chips.replaceChildren(...recs.map((p) => h('span', { class: 'pr-chip', 'data-id': p.pid, style: { '--c': p.color } }, VD.ui.avatar(p, 'xs'), h('b', { text: p.name }), h('small', { class: 'muted', text: ' ' + VD.t('als {chars}', { chars: p.assign.chars.join(' + ') }) }))));
    },

    /* Beim Weitermachen fehlt jemand, der noch Zeilen offen hat: aufheben (Standard) oder jemandem geben.
       Liefert Map(Rolle -> Spieler), leer wenn niemand fehlt, oder null, wenn der Host abbricht. */
    async askMissing(saved, recs) {
      let done = new Set(); try { done = new Set(await VD.Saves.takeLines(saved.id)); } catch { /* setupRound meldet es */ }
      const { who, rest } = VD.Scene.matchGroups(recs, saved.groups), give = new Map();
      const miss = rest.map((g) => ({ g, open: (g.lineIdx || []).filter((i) => !done.has(i)).length })).filter((m) => m.open);
      if (!miss.length) return give;
      return new Promise((res) => {
        const end = (v) => { document.removeEventListener('keydown', key, true); box.remove(); res(v); };
        const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); end(null); } };
        const warn = h('p', { class: 'warn', hidden: true, role: 'alert' });
        const rows = miss.map((m) => {
          const sel = h('select', { class: 'keep-sel', 'aria-label': VD.t('Rolle von {name}', { name: m.g.name }) }, h('option', { value: '' }, VD.t('Für {name} aufheben', { name: m.g.name })), ...recs.map((p) => h('option', { value: p.pid }, VD.t('{name} spricht sie weiter', { name: p.name }))));
          m.sel = sel;
          return h('div', { class: 'keep-row' }, h('span', { class: 'keep-who' }, h('span', { 'aria-hidden': 'true', text: m.g.emoji || '🎤' }), h('b', { text: m.g.name }), h('small', { class: 'muted', text: VD.t('noch {n} offen', { n: VD.lines(m.open) }) })), sel);
        });
        const ok = h('button', { class: 'btn primary', type: 'button', onclick: () => {
          miss.forEach((m) => { if (m.sel.value) give.set(m.g, m.sel.value); });
          if (!who.size && !give.size) { warn.textContent = VD.t('Mindestens eine Rolle muss heute jemand sprechen.'); warn.hidden = false; return; }
          end(give);
        } }, VD.t('Weitermachen'));
        const box = h('div', { class: 'modal keep-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'keep-t', onclick: (e) => { if (e.target === box) end(null); } },
          h('div', { class: 'modal-card' }, h('h2', { id: 'keep-t', text: VD.t('Es sind nicht alle da') }),
            h('p', { class: 'muted', text: VD.t('Aufgehobene Rollen bleiben offen. Tritt die Person später mit demselben Namen bei, macht sie genau dort weiter.') }),
            ...rows, warn, h('div', { class: 'modal-btns' }, h('button', { class: 'btn', type: 'button', onclick: () => end(null) }, VD.t('Abbrechen')), ok)));
        document.addEventListener('keydown', key, true); document.body.append(box); ok.focus();
      });
    },
  };

  Object.assign(VD.Host.prototype, views);

  /* Listen gleiten beim Neuzeichnen weich an ihre neuen Plätze (js/motion.js, VD.motion.flip) */
  const P = VD.Host.prototype, F = VD.motion.wrapFlip;
  F(P, 'renderPacks', function () { return this.lobbyRefs && this.lobbyRefs.packs; });
  F(P, 'renderLobbyPlayers', function () { return this.stageKey === 'lobby' && this.lobbyRefs && this.lobbyRefs.players; });
  F(P, 'renderHostRoles', function () { const r = this.lobbyRefs && this.lobbyRefs.hostRoles; return r && r.lastChild; }, { pop: true });
  F(P, 'refreshStrip', function () { return this.strip; });
  F(P, 'updateLoad', function () { return VD.$('#load-cast'); });
  // Die Karten der Lobby rutschen weich nach, wenn sich darüber etwas in der Höhe ändert (Wunschrolle, Hinweise, Status)
  const panels = function () { return this.state === 'lobby' && this.stageKey === 'lobby' ? this.stage.querySelectorAll('.lobby .panel') : null; };
  ['renderPacks', 'renderLobbyPlayers', 'renderHostRoles', 'updateLobbySummary', 'setStatus', 'onPacksChanged', 'onSettingsChanged'].forEach((n) => VD.motion.wrapLayout(P, n, panels));
  VD.motion.wrapLayout(P, 'onRosterChanged', panels);
})();
