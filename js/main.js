/* Einstieg: Startseite, Beitritt (Handy), Host-Start */
(function () {
  const VD = window.VD;
  const $ = VD.$;
  let syncUpdate = () => {};   // zeigt den großen Hinweis auf eine neue Version, sobald es eine gibt
  const screens = ['home', 'join', 'maker', 'host', 'player'];
  // Fehlt ein Bereich (z. B. der Ersteller wurde aus index.html entfernt), wird er einfach übersprungen
  const show = (name) => {
    const cur = screens.map((s) => $('#v-' + s)).find((el) => el && !el.hidden);
    if (cur && cur.id !== 'v-' + name) VD.motion.leave(cur);   // alte Ansicht blendet weich aus
    screens.forEach((s) => { const el = $('#v-' + s); if (el) el.hidden = s !== name; });
    // Hintergrundmusik: Startseite und Beitritt ja; Ersteller nein; Host und Spieler melden ihre Phase selbst (bis dahin läuft sie einfach weiter)
    if (VD.music && name !== 'host' && name !== 'player') VD.music.where(name === 'maker' ? 'off' : name);
    syncUpdate();
  };

  /* Spieler-ID pro Browser-Tab, damit ein Neuladen wieder in den Raum findet */
  function getPid() {
    try {
      let p = sessionStorage.getItem('vd.pid');
      if (!p) { p = VD.uid(); sessionStorage.setItem('vd.pid', p); }
      return p;
    } catch { return VD.uid(); }
  }

  VD.applyI18n();
  document.querySelectorAll('.lang-slot').forEach((e) => e.append(VD.ui.themeBtn(), VD.ui.settingsBtn(), VD.langPicker()));
  document.querySelectorAll('.priv-slot').forEach((e) => e.append(VD.ui.privacyLink()));
  // Oben links auf der Startseite: Fragezeichen und Tutorial. Skript, Bilder und Musik des Tutorials werden erst beim Antippen geladen (nie vorher)
  const hs = document.querySelector('.home > .lang-slot');
  if (hs) {
    const b = VD.h('button', { class: 'btn tut-btn', type: 'button', title: VD.t('Tutorial ansehen') }, VD.t('Tutorial'));
    b.addEventListener('click', () => {
      if (VD.Tutorial) { VD.Tutorial.open(); return; }
      const s = document.createElement('script');
      s.src = 'js/tutorial.js';
      s.onload = () => { if (VD.Tutorial) VD.Tutorial.open(); };
      s.onerror = () => VD.toast(VD.t('Verbindung fehlgeschlagen.'), 'warn');
      document.head.appendChild(s);
    });
    hs.prepend(VD.ui.helpBtn(), b);
  }

  const params = new URLSearchParams(location.search);
  const cleanCode = (s) => (s || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

  /* ---------- Startseite ---------- */

  const mkBtn = $('#btn-maker');
  if (mkBtn && $('#v-maker') && VD.Maker && VD_CONFIG.maker && VD_CONFIG.maker.enabled) {
    mkBtn.hidden = false;
    const tb = mkBtn.parentNode.querySelector('.theme-btn'); if (tb) tb.before(mkBtn);   // links neben dem Design-Knopf
    const mk = $('#v-maker');
    const slideIn = () => { mk.classList.remove('view-in'); void mk.offsetWidth; mk.classList.add('view-in'); };   // kurze Einblend-Animation
    mkBtn.addEventListener('click', () => { show('maker'); VD.Packs.init && VD.Packs.init(); VD.Maker.open(mk, () => show('home')); document.body.scrollTo(0, 0); slideIn(); });
  }

  $('#btn-host').addEventListener('click', async () => {
    show('host');
    document.body.classList.add('is-host');
    const host = new VD.Host($('#v-host'));
    window.__host = host;   // für den Hinweis beim Schließen und die Fehlersuche in der Browser-Konsole
    try { await host.start(); } catch (e) { console.error(e); show('home'); document.body.classList.remove('is-host'); VD.toast(VD.t('Start fehlgeschlagen: {e}', { e: e.message }), 'warn'); }
  });

  $('#join-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const c = cleanCode($('#code-in').value);
    if (c.length !== 4) { $('#code-in').classList.add('shake'); setTimeout(() => $('#code-in').classList.remove('shake'), 500); return; }
    showJoin(c);
  });
  $('#code-in').addEventListener('input', (e) => { e.target.value = cleanCode(e.target.value); });

  /* ---------- Gemerkter Raum: überlebt ein Neuladen der Seite ("Wieder in Raum ABCD einsteigen?") ---------- */
  const RC = VD_CONFIG.reconnect;
  const SKEY = 'vd.session';
  const sess = {
    get() {
      try {
        const s = JSON.parse(localStorage.getItem(SKEY) || 'null');
        if (!s || typeof s !== 'object' || !/^[A-Z]{4}$/.test(s.code) || !/^[a-z0-9]{6,24}$/.test(s.pid) || !(Date.now() - Number(s.ts) < RC.sessionHours * 3600e3)) return null;
        return s;
      } catch { return null; }
    },
    set(o) { try { localStorage.setItem(SKEY, JSON.stringify(Object.assign({ ts: Date.now() }, o))); } catch { /* ignore */ } },
    clear() { try { localStorage.removeItem(SKEY); } catch { /* ignore */ } }
  };

  /* ---------- Beitritt ---------- */
  let joinCode = '';
  let avatar = VD.store.get('emoji', VD.AVATARS[Math.floor(Math.random() * VD.AVATARS.length)]);

  function showJoin(code) {
    joinCode = code;
    show('join'); joinError('');   // die Meldung vom vorigen Raum gilt hier nicht mehr
    $('#join-code').textContent = code;
    $('#name-in').maxLength = (window.VD_CONFIG.limits && window.VD_CONFIG.limits.maxNameLength) || 14;
    $('#name-in').value = VD.store.get('name', '');
    $('#insecure').hidden = window.isSecureContext;
    $('#btn-join').disabled = !window.isSecureContext;
    const pick = $('#avatar-pick');
    pick.replaceChildren(...VD.AVATARS.map((a) => VD.h('button', { type: 'button', role: 'radio', 'aria-checked': String(a === avatar), class: 'av-opt' + (a === avatar ? ' on' : ''), 'aria-label': VD.t('Symbol {a}', { a }), onclick: (e) => {
      avatar = a; VD.$$('.av-opt', pick).forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-checked', 'false'); });
      e.currentTarget.classList.add('on'); e.currentTarget.setAttribute('aria-checked', 'true'); VD.vibrate(8);
    } }, a)));
    renderResume(code);
    setTimeout(() => $('#name-in').focus(), 50);
  }
  /* Hat dieses Gerät schon in diesem Raum mitgespielt (Seite neu geladen)? Dann Wiedereinstieg mit derselben Spieler-ID anbieten. */
  function renderResume(code) {
    const box = $('#resume-box'); if (!box) return;
    const s = sess.get();
    if (!s || s.code !== code) { box.hidden = true; box.replaceChildren(); return; }
    box.hidden = false;
    box.replaceChildren(
      VD.h('p', { text: VD.t('Wieder in Raum {code} einsteigen?', { code }) }),
      VD.h('button', { class: 'btn primary xl', type: 'button', onclick: () => {
        $('#name-in').value = s.name || $('#name-in').value;
        if (VD.AVATARS.includes(s.emoji)) avatar = s.emoji;
        try { sessionStorage.setItem('vd.pid', s.pid); } catch { /* ignore */ }
        doJoin(true);
      } }, VD.t('Wieder einsteigen')),
      VD.h('button', { class: 'btn link', type: 'button', onclick: () => { sess.clear(); VD.TakeStore.clear(code); renderResume(code); } }, VD.t('Neu beginnen')));
  }
  $('#btn-join-back').addEventListener('click', () => { history.replaceState(null, '', location.pathname); show('home'); });
  $('#profile-form').addEventListener('submit', (e) => { e.preventDefault(); doJoin(); });

  function joinError(msg) { const el = $('#join-err'); el.textContent = msg; el.hidden = !msg; }

  async function doJoin(resuming) {
    const code = joinCode, name = $('#name-in').value.trim();
    if (!name) { $('#name-in').focus(); return; }
    joinError('');
    const btn = $('#btn-join');
    btn.disabled = true;
    btn.classList.add('busy');
    VD.store.set('name', name); VD.store.set('emoji', avatar);
    try {
      await VD.audio.ensure();
      const mic = new VD.Mic();
      try { await mic.start(); }
      catch (err) {
        const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
        const none = err && err.name === 'NotFoundError';
        joinError(denied ? VD.t('Der Zugriff aufs Mikrofon wurde blockiert. Erlaube ihn in den Browser-Einstellungen für diese Seite und versuche es nochmal.')
          : none ? VD.t('Es wurde kein Mikrofon gefunden.') : VD.t('Das Mikrofon lässt sich nicht starten: {e}', { e: err.message || err.name }));
        throw err;
      }
      const profile = { pid: getPid(), name, emoji: avatar, color: VD.COLORS[Math.floor(Math.random() * VD.COLORS.length)] };
      const net = new VD.ClientNet();
      let link;
      try { link = await net.connect(code); }
      catch (err) { joinError(VD.friendlyNetError(err)); mic.stop(); throw err; }
      if (joinCode !== code || $('#v-join').hidden) { net.close(); mic.stop(); return; }   // inzwischen „Zurück“ getippt

      show('player');
      document.body.classList.add('is-player');
      sess.set({ code, pid: profile.pid, name: profile.name, emoji: profile.emoji });
      if (!resuming) VD.TakeStore.clear(code);   // neuer Einstieg: alte Aufnahmen dieses Raums gelten nicht mehr
      let kicked = false;
      const st = { net, link, code };
      const leaveAll = () => { sess.clear(); VD.TakeStore.clear(code); };
      const ctrl = new VD.Controller($('#v-player'), {
        mic, profile, room: code,
        onKicked: (msg) => { kicked = true; leaveAll(); ctrl.destroy(); try { st.net.close(); } catch { /* ignore */ } mic.stop(); showEnded(msg); },
        onLeave: () => { kicked = true; leaveAll(); ctrl.destroy(); if (VD.music) VD.music.leave(); mic.stop(); setTimeout(() => { try { st.net.close(); } catch { /* ignore */ } location.href = location.pathname; }, 250); }
      });
      window.__ctrl = ctrl;   // für die Fehlersuche in der Browser-Konsole
      ctrl.attach(link);
      keepAlive(st, ctrl, () => kicked);
    } catch (err) {
      console.warn('Beitritt fehlgeschlagen', err);
    } finally {
      btn.classList.remove('busy');
      btn.disabled = !window.isSecureContext;
    }
  }

  /* Bei Verbindungsabbruch automatisch neu verbinden (gleiche Spieler-ID und Raum-Code -> Aufnahmen und Zuteilung bleiben).
     Abstände: 1, 2, 4, 8 s, dann alle 10 s (config.js, reconnect); nach 5 Minuten "Erneut versuchen".
     Beim Zurückkehren in den Vordergrund (iPhone: Verbindungen schlafen im Hintergrund ein) wird sofort geprüft. */
  function keepAlive(st, ctrl, isKicked) {
    let busy = false, wake = null, since = 0;
    const wait = (ms) => new Promise((res) => { const t = setTimeout(res, ms); wake = () => { clearTimeout(t); res(); }; });
    const onClose = () => { if (!isKicked()) loop(); };
    async function loop() {
      if (busy || isKicked()) return;
      busy = true; since = Date.now();
      let n = 0;
      ctrl.setOffline('retry', loop);
      while (!isKicked()) {
        if (Date.now() - since > RC.giveUpMs) { ctrl.setOffline('failed', loop); busy = false; return; }
        await wait(n < RC.stepsMs.length ? RC.stepsMs[n] : RC.everyMs); n++;
        if (isKicked()) break;
        try {
          try { st.net.close(); } catch { /* ignore */ }
          const n2 = new VD.ClientNet();
          const l2 = await n2.connect(st.code);   // räumt bei einem Fehler selbst auf
          if (isKicked()) { n2.close(); break; }
          st.net = n2; st.link = l2;
          l2.on('close', onClose);
          ctrl.attach(l2);
          busy = false; return;
        } catch (e) {
          const hostGone = !!(e && (e.type === 'peer-unavailable' || e.hostSilent));   // Raum gibt es (noch) nicht oder niemand antwortet
          ctrl.setOffline(hostGone ? 'host' : 'retry', loop);
        }
      }
      busy = false;
    }
    /* Zurück im Vordergrund / wieder online: sofort prüfen */
    function check() {
      if (isKicked() || document.hidden) return;
      if (busy) { if (wake) wake(); return; }
      const link = st.link;
      if (!link || !link.open) { loop(); return; }
      const t0 = Date.now();
      link.send({ t: 'ping', ts: t0 });
      setTimeout(() => { if (st.link === link && link.open && link.lastSeen < t0) link.close(); }, RC.pongWaitMs);   // keine Antwort: Verbindung ist tot
      ctrl.checkMic();
    }
    st.link.on('close', onClose);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    window.addEventListener('online', check);
    window.addEventListener('offline', () => { if (!isKicked() && !busy && st.link && st.link.open) st.link.close(); });
  }

  function showEnded(msg) {
    sess.clear(); VD.TakeStore.clear();
    if (VD.music) VD.music.where('home');
    const root = $('#v-player');
    root.replaceChildren(VD.h('main', { class: 'pc-body' }, VD.h('section', { class: 'pc-view center view-in' },
      VD.h('h2', { text: VD.t('Raus aus dem Raum') }), VD.h('p', { class: 'lead', text: msg }),
      VD.h('button', { class: 'btn primary big', onclick: () => { location.href = location.pathname; } }, VD.t('Zur Startseite')))));
  }

  /* ---------- App-Installation und Offline-Start (siehe sw.js, manifest.webmanifest) ---------- */
  const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  const installRow = $('#install-row'), installBtn = $('#btn-install'), installIos = $('#install-ios');
  let installEvt = null;
  const syncInstall = () => {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    const showBtn = !!installEvt && !standalone();
    const showIos = !installEvt && ios && !standalone();
    if (installBtn) installBtn.hidden = !showBtn;
    if (installIos) installIos.hidden = !showIos;
    if (installRow) installRow.hidden = !(showBtn || showIos);
  };
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; syncInstall(); });   // Chrome, Edge, Android
  window.addEventListener('appinstalled', () => { installEvt = null; syncInstall(); });
  if (installBtn) installBtn.addEventListener('click', async () => {
    if (!installEvt) return;
    const ev = installEvt; installEvt = null; syncInstall();
    try { ev.prompt(); await ev.userChoice; } catch { /* ignore */ }
  });
  syncInstall();

  /* Hinweis "Neue Version verfügbar": nie automatisch neu laden (mitten in einer Runde wäre das fatal).
     Auf der Startseite groß über dem ganzen Bildschirm, überall sonst und nach "Später" nur klein am unteren Rand. */
  let updSeen = false;
  async function showUpdateBar(reg) {
    if (updSeen) return;
    updSeen = true;
    /* Patch Notes, immer frisch vom Server: Diese noch offene alte Version kennt die Neuerungen nicht. Gezeigt wird nur, was neuer ist als sie.
       Ihre Nummer steht im Namen des App-Speichers (der wartende der neuen Version hat eine höhere). */
    let news = null, own = 0;
    try {
      const r = await fetch('patchnotes.json', { cache: 'no-store', signal: AbortSignal.timeout(4000) }), d = await r.json();
      const vs = (await caches.keys()).map((k) => Number((/^vibing-app-v(\d+)$/.exec(k) || [])[1])).filter(Boolean);
      if (vs.length) own = Math.min(...vs);
      if ([d.v.top, d.v.more, d.v.small].flat().some((v) => v > own)) news = d;
    } catch { /* dann eben ohne */ }
    /* Kasten mit den Patch Notes, von wichtig nach unwichtig: immer gleich groß, längere Listen scrollen darin */
    const notes = (cls) => {
      const n = news[VD.lang] || news.en, [top, more, small] = ['top', 'more', 'small'].map((k) => n[k].filter((_x, i) => news.v[k][i] > own));
      const points = (l) => VD.h('ul', { class: 'pn-more' }, ...l.map((x) => VD.h('li', {}, VD.h('i'), VD.h('span', { text: x }))));
      const list = VD.h('div', { class: 'pn-list', tabindex: '0' });
      if (top.length) list.append(VD.h('ul', {}, ...top.map(([a, b]) => VD.h('li', {}, VD.h('b', { text: a }), VD.h('span', { text: b })))));
      if (top.length && more.length) list.append(VD.h('hr'), VD.h('b', { text: VD.t('Außerdem') }));
      if (more.length) list.append(points(more));
      if (small.length) {
        const only = !list.firstChild, arrow = VD.h('i', { 'aria-hidden': 'true', text: only ? '▴' : '▾' });
        const fold = VD.h('details', { class: 'pn-small', open: only, ontoggle: () => { arrow.textContent = fold.open ? '▴' : '▾'; if (fold.open && !only) fold.scrollIntoView({ block: 'nearest' }); } },
          VD.h('summary', {}, VD.h('b', { text: VD.t('Kleinigkeiten ({n})', { n: small.length }) }), arrow), points(small));
        if (!only) list.append(VD.h('hr'));
        list.append(fold);
      }
      const box = VD.h('section', { class: 'pn-box ' + cls, 'aria-label': VD.t('Patch Notes') }, VD.h('h3', { text: VD.t('Patch Notes') }), list);
      const fade = () => box.classList.toggle('more', list.scrollHeight - list.scrollTop - list.clientHeight > 4);   // unten geht es noch weiter
      list.addEventListener('scroll', fade, { passive: true });
      const ro = new ResizeObserver(fade); [list, ...list.children].forEach((x) => ro.observe(x));   // auch wenn nur der Text umbricht
      return box;
    };
    const update = () => {
      let done = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (!done) { done = true; location.reload(); } });
      if (reg.waiting) reg.waiting.postMessage('SKIP_WAITING'); else location.reload();
    };
    const bar = VD.h('div', { id: 'upd-bar', class: 'toast upd-bar', role: 'status' },
      VD.h('span', { text: VD.t('Neue Version verfügbar') }), VD.h('i', { 'aria-hidden': 'true', text: '–' }),
      news && VD.h('button', { class: 'btn link', type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: (e) => {
        const box = notes('lang-menu fx-menu upd-pop'); box.setAttribute('role', 'dialog');
        VD.ui.popup(e.currentTarget, box);
        // mittig über dem ganzen Hinweis, nicht nur über dem Knopf
        box.style.left = (innerWidth - box.offsetWidth) / 2 + 'px'; box.style.top = Math.max(8, bar.getBoundingClientRect().top - box.offsetHeight - 10) + 'px';
      } }, VD.t('Patch Notes')),
      VD.h('button', { class: 'btn link', type: 'button', onclick: update }, VD.t('Neu laden')));
    document.body.append(bar);
    new ResizeObserver(() => document.body.style.setProperty('--upd-h', bar.offsetHeight ? `calc(${bar.offsetHeight + 12}px + max(1rem, env(safe-area-inset-bottom)))` : '0px')).observe(bar);   // so viel Platz lässt jede Ansicht unten frei

    let later = false, big = null;
    syncUpdate = () => {
      if (later || big || $('#v-home').hidden || VD.$('.modal, dialog[open]')) return;   // offene Fenster (Tutorial, Einstellungen) nicht verdecken
      const leave = () => {
        const el = big;
        if (VD.updateSuck(el, bar)) { el.close(); return; }   // die Farbe zieht sich in den kleinen Hinweis zurück
        el.classList.add('off'); setTimeout(() => el.close(), 280);   // sonst weich ausblenden
      };
      big = VD.h('dialog', { class: 'upd-big' + (news ? ' with-notes' : ''), tabindex: '-1', 'aria-labelledby': 'upd-t', 'aria-describedby': 'upd-p' },
        VD.h('div', { class: 'upd-in' },
          VD.h('h2', { id: 'upd-t', text: VD.t('Neue Version verfügbar') }),
          VD.h('p', { id: 'upd-p', text: VD.t('Du bist nicht auf dem aktuellsten Stand. Aktualisiere die Seite, damit du die neueste Version hast.') }),
          VD.h('button', { class: 'btn primary xl', type: 'button', onclick: update }, VD.t('Jetzt aktualisieren')),
          VD.h('button', { class: 'btn link', type: 'button', onclick: leave }, VD.t('Später'))), news && notes('upd-notes'));
      big.addEventListener('cancel', (e) => { e.preventDefault(); leave(); });
      big.addEventListener('close', () => { later = true; big.remove(); big = null; bar.hidden = false; });   // "Später" oder Esc
      bar.hidden = true;
      document.body.append(big);
      big.showModal();
      big.focus();   // nicht der Knopf: sonst hätte er von Anfang an einen Rahmen
    };
    new MutationObserver(() => syncUpdate()).observe(document.body, { childList: true });   // wird ein offenes Fenster geschlossen, ist der Hinweis dran
    document.addEventListener('close', () => syncUpdate(), true);   // ebenso beim Tutorial
    syncUpdate();
  }
  const swOk = 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1');
  if (swOk) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').then((reg) => {
        const watch = (w) => w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdateBar(reg); });
        if (reg.waiting && navigator.serviceWorker.controller) showUpdateBar(reg);
        reg.addEventListener('updatefound', () => watch(reg.installing));
        document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
      }).catch(() => { /* leise ignorieren */ });
    });
  }

  setTimeout(() => VD.Export.sweep(3600000), 5000);   // liegengebliebene Zwischendateien vom Video-Speichern (z. B. nach einem Absturz)

  /* ---------- Start ---------- */
  window.addEventListener('error', (e) => console.error(e.error || e.message));
  window.addEventListener('beforeunload', (e) => {
    if ((window.__host && window.__host.state === 'playing') || VD.Export.active) { e.preventDefault(); e.returnValue = ''; }
  });

  const room = cleanCode(params.get('room'));
  const saved = sess.get();
  if (room.length === 4) showJoin(room);
  else if (saved) showJoin(saved.code);   // Seite wurde neu geladen: "Wieder in Raum ABCD einsteigen?"
  else show('home');
  // Jetzt ist alles übersetzt: Inhalt zeigen (zwei Bilder später, damit Größenänderungen durch die Übersetzung schon neu gezeichnet sind)
  requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('booting')));
})();
