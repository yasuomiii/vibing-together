/* Gemeinsame UI-Bausteine für Host-Bildschirm und Handy */
(function () {
  const VD = (window.VD = window.VD || {});
  const h = VD.h;

  /* Design: dunkel (Standard) oder hell. Die Wahl bleibt im Browser gespeichert. */
  VD.theme = {
    get() { return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'; },
    set(t) {
      t = t === 'light' ? 'light' : 'dark';
      const root = document.documentElement;
      const apply = () => { root.dataset.theme = t; VD._wave = null; document.dispatchEvent(new CustomEvent('vt-theme')); };
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!calm && document.startViewTransition) document.startViewTransition(apply);   // ganze Seite blendet weich über
      else if (!calm) { root.classList.add('theme-fade'); apply(); setTimeout(() => root.classList.remove('theme-fade'), 600); }
      else apply();
      try { localStorage.setItem('vt-theme', t); } catch { /* ignore */ }
      const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = t === 'light' ? '#f3efff' : '#15122e';
    },
    toggle() { this.set(this.get() === 'light' ? 'dark' : 'light'); }
  };
  /* Farben der Wellenform (Zeichenfläche) aus dem aktuellen Design */
  VD.waveColors = () => {
    if (VD._wave) return VD._wave;
    const cs = getComputedStyle(document.documentElement), g = (n) => cs.getPropertyValue(n).trim();
    return (VD._wave = { bg: g('--wave-bg'), a: g('--wave-a'), aLine: g('--wave-a-line'), b: g('--wave-b'), bLine: g('--wave-b-line') });
  };

  /* Ein Listener für alle Design-Knöpfe (statt einem pro Knopf, der nie wieder entfernt wurde) */
  const themeIcon = () => (VD.theme.get() === 'light' ? '☾' : '☀');
  document.addEventListener('vt-theme', () => { const ic = themeIcon(); document.querySelectorAll('.theme-btn').forEach((b) => { b.textContent = ic; }); });

  VD.ui = {
    /* Kleines Auswahlmenü über (oder unter) einem Knopf. items: [{ text, on, run }]; radio: Auswahl mit Haken */
    menu(anchor, items, radio) {
      const menu = VD.h('div', { class: 'lang-menu fx-menu', role: 'menu' }, ...items.map((o) => VD.h('button', Object.assign({ type: 'button', role: radio ? 'menuitemradio' : 'menuitem', class: 'lang-opt' + (o.on ? ' on' : ''), onclick: () => { menu._close(); o.run(); } }, radio ? { 'aria-checked': String(!!o.on) } : {}),
        VD.h('span', { text: o.text }), radio ? VD.h('span', { class: 'lang-opt-ck', text: o.on ? '✓' : '' }) : null)));
      this.popup(anchor, menu);
    },
    /* Kleines Fenster (Element mit der Klasse fx-menu) an einem Knopf zeigen; noch ein Tipp auf den Knopf, ein Tipp daneben oder Esc schließt es */
    popup(anchor, menu) {
      const old = document.querySelector('.fx-menu');
      if (old) { old._close(); if (old._for === anchor) return; }
      const close = () => { menu.remove(); anchor.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', key, true); window.removeEventListener('resize', close); };
      const away = (e) => { if (!menu.contains(e.target) && !anchor.contains(e.target)) close(); };
      const key = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); close(); anchor.focus(); return; }
        const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!d || menu.getAttribute('role') !== 'menu') return;
        e.preventDefault(); e.stopPropagation(); const l = [...menu.children]; l[(l.indexOf(document.activeElement) + d + l.length) % l.length].focus();
      };
      menu._for = anchor; menu._close = close;
      document.body.append(menu);
      anchor.setAttribute('aria-expanded', 'true');
      menu._place = () => {
        const r = anchor.getBoundingClientRect(), mw = menu.offsetWidth, mh = menu.offsetHeight;
        const left = Math.max(8, Math.min(innerWidth - mw - 8, r.left + r.width / 2 - mw / 2));
        const top = Math.min(innerHeight - mh - 8, r.top - mh - 6 >= 8 ? r.top - mh - 6 : r.bottom + 6);
        menu.style.left = left + 'px'; menu.style.top = Math.max(8, top) + 'px';
      };
      menu._place();
      document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', key, true); window.addEventListener('resize', close);
      const on = menu.querySelector('.on') || menu.firstChild; if (on) on.focus({ preventScroll: true });
    },
    /* Unter den Wunschrollen: wie viele Zeilen man mit der eigenen Auswahl ungefähr spricht. Wollen mehrere dieselbe Rolle, teilen sie die Zeilen.
       chars: [{ n: Name, k: Zeilen }], mine: eigene Wunschrollen, players: alle mit ihren Wunschrollen. null = nichts zu sagen */
    wishSum(chars, mine, players) {
      const want = (c) => players.filter((p) => p.connected !== false && (p.wishes || []).includes(c)).length;
      const picked = chars.filter((c) => mine.includes(c.n)), shared = picked.filter((c) => want(c.n) > 1);
      if (!picked.length) return null;
      const n = Math.max(1, Math.round(picked.reduce((s, c) => s + c.k / Math.max(1, want(c.n)), 0)));
      return h('p', { class: 'role-sum', role: 'status' }, VD.t(picked.length === 1 ? '1 Rolle ausgewählt: etwa {z}' : '{r} Rollen ausgewählt: etwa {z}', { r: picked.length, z: VD.lines(n) }),
        shared.length ? h('small', { text: VD.t('Geteilt mit anderen: {names}', { names: shared.map((c) => c.n).join(', ') }) }) : null);
    },
    /* Kopiert den Link zum Raum */
    inviteBtn(code) {
      return h('button', { class: 'btn sm', type: 'button', onclick: async (e) => { const b = e.currentTarget, url = VD.joinUrl(code); try { await navigator.clipboard.writeText(url); b.textContent = VD.t('Link kopiert ✓'); setTimeout(() => (b.textContent = VD.t('Freunde einladen')), 2000); } catch { VD.toast(url); } } }, VD.t('Freunde einladen'));
    },
    themeBtn() {
      const b = h('button', { class: 'icon-btn theme-btn', type: 'button', title: VD.t('Helles oder dunkles Design'), 'aria-label': VD.t('Helles oder dunkles Design'), onclick: () => VD.theme.toggle() });
      b.textContent = themeIcon();
      return b;
    },

    /* Roter Hammer: Mitspieler für diesen Raum sperren */
    hammer() { const s = h('span', { class: 'hammer', 'aria-hidden': 'true' }); s.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><g transform="rotate(45 12 12)"><rect x="4" y="1.5" width="16" height="8.5" rx="2"/><rect x="10.4" y="10" width="3.2" height="13" rx="1.6"/></g></svg>'; return s; },

    /* Fragezeichen-Knopf (Startseite): öffnet die Hilfe */
    helpBtn() {
      const b = h('button', { class: 'icon-btn glass help-btn', type: 'button', title: VD.t('Hilfe'), 'aria-label': VD.t('Hilfe'), 'aria-haspopup': 'dialog', onclick: () => VD.ui.openHelp(b) }, '?');
      return b;
    },
    /* Hilfe: kurze Erklärung des Spiels und der Knöpfe */
    openHelp(from) {
      if (document.querySelector('.modal.help-modal:not(.mo-ghost)')) return;
      const t = VD.t;
      const close = () => { box.remove(); document.removeEventListener('keydown', onKey); if (from && from.isConnected) from.focus(); };
      const onKey = (e) => { if (e.key === 'Escape') close(); };
      const ico = (c, content) => h('span', { class: 'icon-btn help-ico' + (c ? ' ' + c : ''), 'aria-hidden': 'true' }, content);
      const gear = h('span'); gear.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/></svg>';
      const sec = (title, ...rows) => h('section', { class: 'help-sec' }, h('h3', { text: title }), ...rows);
      const p = (text) => h('p', { class: 'help-p', text });
      const row = (lead, name, text) => h('div', { class: 'help-row' }, lead, h('div', {}, h('b', { text: name }), h('span', { text })));
      const pill = (content) => h('span', { class: 'help-pill', 'aria-hidden': 'true' }, content);
      const box = h('div', { class: 'modal help-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'help-t', onclick: (e) => { if (e.target === box) close(); } },
        h('div', { class: 'modal-card' },
          h('h2', { id: 'help-t', text: t('So funktioniert Vibing Together') }),
          sec(t('Worum geht es?'), p(t('Ihr seht eine kurze Filmszene ohne Originalton und sprecht die Rollen selbst. Am Ende hört ihr die Szene gemeinsam mit euren Stimmen.'))),
          sec(t('So kommt ihr ins Spiel'), p(t('Ein Gerät ist der Host: „Raum erstellen“ zeigt die Szene auf seinem Bildschirm. Alle anderen geben den 4-stelligen Raum-Code ein oder scannen den QR-Code und tippen auf „Beitreten“.'))),
          sec(t('In der Lobby'), p(t('Der Host wählt ein Dub-Pack (mit ★ merkst du dir Favoriten, „Überrasch mich“ wählt eins zufällig). Jeder kann sich eine oder mehrere Wunschrollen aussuchen und auf „Ich bin bereit“ tippen. Dann startet der Host das Spiel.'))),
          sec(t('Mitspieler entfernen (Host)'),
            row(pill('✕'), t('Entfernen'), t('Wirft jemanden raus. Mit dem Raum-Code kann er jederzeit wieder beitreten.')),
            row(pill(VD.ui.hammer()), t('Sperren'), t('Der rote Hammer wirft jemanden endgültig raus. In diesen Raum kommt er nicht mehr rein.'))),
          sec(t('Aufnehmen'),
            row(pill(t('Original')), t('Original'), t('Spielt die Originalzeile ab, damit du Ton und Tempo hörst.')),
            row(pill(t('Aufnahme')), t('Aufnahme'), t('Startet die Aufnahme. Tippe noch einmal, um sie zu beenden.')),
            row(pill(t('Mein Take')), t('Mein Take'), t('Spielt deine eigene Aufnahme ab. Nicht zufrieden? Nimm die Zeile einfach noch einmal auf.')),
            row(pill('◀ ▶'), t('Weiter / Fertig'), t('Geht zur nächsten Zeile, bei der letzten heißt der Knopf „Fertig“. Mit ◀ gehst du eine Zeile zurück.')),
            row(pill('✦'), t('Stimmeffekt'), t('Optional: Mit dem Regler wird deine Stimme höher oder tiefer, dazu gibt es Effekte wie Bösewicht oder Alter Film. Mit „Nur ein Teil“ gilt das nur für eine Stelle. Jede neue Runde beginnt ohne Effekt. In den Einstellungen kannst du den Knopf ausblenden.')),
            row(pill('✂'), t('Stelle ausbessern'), t('Versprochen? Schieb die rote Auswahl über das falsche Wort und nimm nur diese Stelle neu auf, so oft du willst. Wenn alles passt, tippe auf „Fertig“.'))),
          sec(t('Die Symbole oben'),
            row(ico('', '☀'), t('Helles oder dunkles Design'), t('Wechselt zwischen hellem und dunklem Design.')),
            row(ico('', gear), t('Einstellungen'), t('Auto-Sync, Countdown, Untertitel, Stimmeffekte, Musik und – in der Lobby – die Sprache.')),
            row(ico('dn-icon', '≋'), t('Hintergrundgeräusche filtern'), t('Filtert Hintergrundgeräusche aus deinem Mikrofon, zum Beispiel Lüfter oder Straße. Ist der Knopf abgeblendet, ist der Filter aus. Während einer Aufnahme lässt er sich nicht umschalten.')),
            row(ico('', '⛶'), t('Vollbild'), t('Vollbild an und aus.')),
            row(ico('', VD.lang.toUpperCase()), t('Sprache'), t('Sprache. Auf der Startseite und in der Lobby jederzeit, während des Spiels nicht.'))),
          sec(t('Das Ergebnis'), p(t('Danach läuft die Szene mit allen Stimmen. Der Host kann anhalten (Taste P) und vor- oder zurückspringen, „Als Video speichern“ lädt sie herunter.'))),
          h('div', { class: 'modal-btns' }, h('button', { class: 'btn primary', type: 'button', onclick: close }, t('Schließen')))));
      document.addEventListener('keydown', onKey);
      document.body.append(box);
      box.querySelector('.btn.primary').focus({ preventScroll: true });
    },

    /* Was sind Dub-Packs? Für das i neben „Dub-Packs“ nur die Erklärung; mit link auch die Weiterleitung zur Pack-Seite und "Nicht mehr anzeigen" */
    openPackInfo(from, link) {
      if (document.querySelector('.modal.pack-modal:not(.mo-ghost)')) return;
      const t = VD.t, url = String((window.VD_CONFIG || {}).packSiteUrl || '');
      const ok = !!link && /^https:\/\//.test(url);
      const go = () => { if (ok) window.open(url, '_blank', 'noopener,noreferrer'); };
      if (ok) { let sk = false; try { sk = localStorage.getItem('vt-skipPackInfo') === '1'; } catch { /* ignore */ } if (sk) { go(); return; } }   // "Nicht mehr anzeigen" gewählt: gleich zur Pack-Seite
      const close = () => { box.remove(); document.removeEventListener('keydown', onKey); if (from && from.isConnected) from.focus(); };
      const onKey = (e) => { if (e.key === 'Escape') close(); };
      const box = h('div', { class: 'modal pack-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'pk-t', onclick: (e) => { if (e.target === box) close(); } },
        h('div', { class: 'modal-card' },
          h('h2', { id: 'pk-t', text: t('Was sind Dub-Packs?') }),
          h('p', { text: t('Ein Dub-Pack ist ein Paket mit einer kurzen Filmszene, den Originalzeilen als Ton und den passenden Texten. Das Spiel schaltet den Originalton aus, und ihr sprecht die Rollen selbst. Ohne Dub-Pack gibt es nichts zu sprechen.') }),
          h('p', { text: t('Fertige Dub-Packs laden andere Leute auf GameBanana hoch. Lade eins als ZIP-Datei herunter und ziehe es danach in der Lobby in den Bereich „Dub-Packs“. Du kannst auch selbst eins bauen (Knopf „Dub-Pack erstellen“ auf der Startseite).') }),
          ok ? h('p', { class: 'muted', text: t('Die Seite öffnet sich in einem neuen Tab. Das Spiel bleibt hier geöffnet.') }) : null,
          h('div', { class: 'modal-btns' },
            ok ? h('button', { class: 'btn primary', type: 'button', onclick: () => { close(); go(); } }, t('Weiter zu GameBanana')) : null,
            h('button', { class: ok ? 'btn' : 'btn primary', type: 'button', onclick: close }, t('Schließen'))),
          ok ? h('button', { class: 'btn link', type: 'button', onclick: () => { try { localStorage.setItem('vt-skipPackInfo', '1'); } catch { /* ignore */ } close(); go(); } }, t('Nicht mehr anzeigen')) : null));
      document.addEventListener('keydown', onKey);
      document.body.append(box);
      box.querySelector('.btn').focus({ preventScroll: true });
    },

    /* Datenschutz: kurze Erklärung, welche Daten wo bleiben und an welche Dienste etwas geht (Texte in allen Sprachdateien) */
    openPrivacy(from) {
      if (document.querySelector('.modal.help-modal.priv-modal:not(.mo-ghost)')) return;
      const t = VD.t;
      const close = () => { box.remove(); document.removeEventListener('keydown', onKey); if (from && from.isConnected) from.focus(); };
      const onKey = (e) => { if (e.key === 'Escape') close(); };
      const sec = (title, ...rows) => h('section', { class: 'help-sec' }, h('h3', { text: title }), ...rows);
      const p = (text) => h('p', { class: 'help-p', text });
      // Namen externer Dienste im Text werden (je einmal) zu Links auf deren Datenschutzseite bzw. Startseite
      const LINKS = { PeerJS: 'https://peerjs.com/', Google: 'https://policies.google.com/privacy', Twilio: 'https://www.twilio.com/en-us/legal/privacy', 'Hugging Face': 'https://huggingface.co/privacy', GitHub: 'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement' };
      const seen = new Set();
      const rich = (text) => String(text).split(/(PeerJS|Google|Twilio|Hugging Face|GitHub)/).map((part) => (LINKS[part] && !seen.has(part) && seen.add(part)
        ? h('a', { class: 'priv-a', href: LINKS[part], target: '_blank', rel: 'noopener noreferrer', text: part }) : part));
      const li = (name, text) => h('li', {}, h('b', { text: name + ': ' }), ...rich(text));
      const box = h('div', { class: 'modal help-modal priv-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'priv-t', onclick: (e) => { if (e.target === box) close(); } },
        h('div', { class: 'modal-card' },
          h('h2', { id: 'priv-t', text: t('Datenschutz') }),
          p(t('Vibing Together läuft komplett in deinem Browser. Es gibt kein Benutzerkonto, keine Werbung und keine Analyse- oder Tracking-Dienste. Der Betreiber speichert keine Daten von dir.')),
          sec(t('Was auf deinem Gerät bleibt'), p(t('Name, Symbol, Einstellungen, geladene Packs, Aufnahmen und gespeicherte Spielstände liegen nur im Speicher deines Browsers und werden nie an den Betreiber geschickt. Du kannst sie löschen, indem du die Website-Daten im Browser entfernst.'))),
          sec(t('Mikrofon und Aufnahmen'), p(t('Das Mikrofon wird nur mit deiner Erlaubnis und nur zum Aufnehmen deiner Zeilen benutzt. Aufnahmen gehen direkt von deinem Gerät an das Gerät des Hosts. Speichert der Host den Stand oder das Video, bleiben sie auf seinem Gerät, bis er sie löscht.'))),
          sec(t('Was andere sehen'), p(t('Dein Name und dein Symbol sind für die anderen im selben Raum sichtbar. Nimm am besten keinen echten vollen Namen.'))),
          sec(t('Verbindungen zu anderen Diensten'),
            h('ul', { class: 'priv-list' },
              li(t('Verbindungsaufbau'), t('Die Server von PeerJS sowie die STUN-Server von Google und Twilio sehen dabei deine IP-Adresse und den Raum-Code. Das ist nötig, damit sich die Geräte finden.')),
              li(t('Übersetzung'), t('Die Übersetzung läuft auf deinem Gerät oder beim Host. Kein Text geht an einen fremden Dienst. Die Sprachdateien dafür (etwa 30 MB je Sprache) kommen von dieser Website. Am Computer werden sie geladen, sobald im Raum ein Pack gewählt ist, damit du beim Spielstart nicht warten musst. Sie und die Übersetzungen bleiben im Speicher deines Browsers, bis du die Website-Daten entfernst.')),
              li(t('Untertitel erstellen'), t('Beim ersten Benutzen wird ein Sprachmodell von Hugging Face geladen. Dein Ton und dein Text bleiben auf deinem Gerät.')),
              li(t('Hosting'), t('Beim Aufrufen der Seite kann GitHub (GitHub Pages) technische Daten wie deine IP-Adresse verarbeiten.')))),
          p(t('Da der Betreiber keine Daten von dir speichert, gibt es dort nichts zu löschen oder herauszugeben. Für die genannten Dienste gelten deren eigene Datenschutzerklärungen.')),
          h('div', { class: 'modal-btns' }, h('button', { class: 'btn primary', type: 'button', onclick: close }, t('Schließen')))));
      document.addEventListener('keydown', onKey);
      document.body.append(box);
      box.querySelector('.btn.primary').focus({ preventScroll: true });
    },
    /* Kleiner Textknopf "Datenschutz" (Startseite und Beitritt) */
    privacyLink() {
      const b = h('button', { class: 'priv-link', type: 'button', onclick: () => VD.ui.openPrivacy(b) }, VD.t('Datenschutz'));
      return b;
    },

    /* Knopf für das Fenster „Einstellungen“ (pro Gerät, Werte in VD.store) */
    settingsBtn(getCtrl, opts) {
      const b = h('button', { class: 'icon-btn glass settings-btn', type: 'button', title: VD.t('Einstellungen'), 'aria-label': VD.t('Einstellungen'), 'aria-haspopup': 'dialog', onclick: () => VD.ui.openSettings(b, getCtrl, opts) });
      b.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/></svg>';
      return b;
    },
    /* Kleiner "CC"-Knopf für die Vorschau: schaltet VD.subsOn() um und folgt Änderungen von anderswo (Einstellungen, anderer Tab). */
    subsBtn() {
      const b = h('button', { class: 'btn sm pv-cc', type: 'button', title: VD.t('Untertitel'), 'aria-label': VD.t('Untertitel'), 'aria-pressed': String(VD.subsOn()), onclick: () => { VD.subsToggle(); VD.sfx.play('tap'); } },
        h('b', { class: 'pv-cc-i', 'aria-hidden': 'true', text: 'CC' }), h('span', { class: 'pv-cc-t', text: VD.t('Untertitel') }));
      const off = VD.subsWatch((on) => { if (!b.isConnected) { off(); return; } b.setAttribute('aria-pressed', String(on)); });
      return b;
    },
    /* getCtrl: liefert (falls vorhanden) den Spieler-Controller; dann erscheint auch die Wahl des Stimmeffekts. */
    /* opts.lang: 'host' | 'player' = im Raum (Lobby/Spiel): zusätzlich Sprachwahl; auf der Startseite gibt es dafür den Knopf oben. */
    openSettings(from, getCtrl, opts) {
      if (document.querySelector('.modal.set-modal:not(.mo-ghost)')) return;
      const ctrl = getCtrl && getCtrl();
      const close = () => { box.remove(); document.removeEventListener('keydown', onKey); if (from && from.isConnected) from.focus(); };
      const onKey = (e) => { if (e.key === 'Escape') close(); };
      const click = () => VD.sfx.play('tap');
      const mkSwitch = (label, get, set) => {
        const b = h('button', { class: 'dn-switch' + (get() ? ' on' : ''), type: 'button', role: 'switch', 'aria-checked': String(get()), onclick: () => {
          const v = !get(); set(v); b.classList.toggle('on', v); b.setAttribute('aria-checked', String(v)); click();
        } }, h('i'), h('span', { text: label }));
        return b;
      };
      const mkSeg = (label, opts, cur, pick, cls) => {
        const wrap = h('div', { class: cls || 'seg', role: 'radiogroup', 'aria-label': label });
        opts.forEach((o) => {
          const bt = h('button', { type: 'button', role: 'radio', 'aria-checked': String(cur === o.v), class: (cls ? 'fx-chip' : 'seg-b') + (cur === o.v ? ' on' : ''), onclick: () => {
            pick(o.v);
            wrap.querySelectorAll('button').forEach((x) => { x.classList.remove('on'); x.setAttribute('aria-checked', 'false'); });
            bt.classList.add('on'); bt.setAttribute('aria-checked', 'true'); click();
          } }, o.t);
          wrap.append(bt);
        });
        return h('div', { class: 'set-item' }, h('span', { class: 'field-l', text: label }), wrap);
      };
      const sync = mkSwitch(VD.t('Auto-Sync'), () => VD.store.get('autosync', true) !== false, (v) => VD.store.set('autosync', v));
      const subs = mkSwitch(VD.t('Untertitel'), () => VD.subsOn(), (v) => VD.subsSet(v));
      const offSubs = VD.subsWatch((on) => { if (!subs.isConnected) { offSubs(); return; } subs.classList.toggle('on', on); subs.setAttribute('aria-checked', String(on)); });
      const items = [
        h('div', { class: 'set-item' }, sync, h('p', { class: 'muted', text: VD.t('Auto-Sync: Jeder Satz wird an die passende Stelle der Originalzeile geschoben.') })),
        mkSeg(VD.t('Countdown'), [{ v: 0, t: VD.t('Aus') }, { v: 3, t: VD.t('3 Sekunden') }, { v: 5, t: VD.t('5 Sekunden') }], Number(VD.store.get('countdown', 0)) || 0, (v) => VD.store.set('countdown', v)),
        h('div', { class: 'set-item' }, subs, h('p', { class: 'muted', text: VD.t('Untertitel: Die Filmzeile wird unten im Bild eingeblendet.') }))
      ];
      if (ctrl && ctrl.fxAllowed && ctrl.fxAllowed()) items.push(h('div', { class: 'set-item' }, mkSwitch(VD.t('Stimmeffekte'), () => ctrl.fxEnabled(), (v) => ctrl.fxToggle(v))));
      const pct = h('b', { class: 'set-pct', text: Math.round(VD.music.volume() * 100) + ' %' });
      const rng = h('input', { type: 'range', class: 'set-range', min: '0', max: '100', step: '1', value: String(Math.round(VD.music.volume() * 100)), 'aria-label': VD.t('Musik-Lautstärke'), oninput: () => { VD.music.setVolume(Number(rng.value) / 100); pct.textContent = rng.value + ' %'; } });
      items.push(h('div', { class: 'set-item' }, mkSwitch(VD.t('Musik'), () => VD.music.isOn(), (v) => { if (v !== VD.music.isOn()) VD.music.toggle(); }),
        h('span', { class: 'field-l' }, VD.t('Musik-Lautstärke') + ' ', pct), rng));
      const langOpen = () => !opts || !opts.canLang || opts.canLang();   // nur in der Lobby; während einer Runde bleibt die Sprache fest
      if (opts && opts.lang && !langOpen()) {
        items.push(h('div', { class: 'set-item' }, h('span', { class: 'field-l', text: VD.t('Sprache') }), h('p', { class: 'muted', text: VD.t('Die Sprache kannst du nur auf der Startseite und in der Lobby ändern, nicht während des Spiels.') })));
      } else if (opts && opts.lang) {   // im Raum: Sprache hier statt außen. Wechsel gilt sofort, ohne Neuladen (man bleibt im Raum).
        const wrap = h('div', { class: 'fx-chips', role: 'radiogroup', 'aria-label': VD.t('Sprache') }, ...VD.LANGS.map((l) => h('button', {
          type: 'button', role: 'radio', lang: l.c, 'aria-checked': String(l.c === VD.lang), class: 'fx-chip' + (l.c === VD.lang ? ' on' : ''),
          onclick: () => {
            if (l.c === VD.lang || !langOpen()) return;
            click();
            close();                 // Menü schließen und gleich in der neuen Sprache wieder öffnen
            VD.setLangLive(l.c);
            setTimeout(() => VD.ui.openSettings(null, getCtrl, opts), 0);
          } }, l.n)));
        items.push(h('div', { class: 'set-item' }, h('span', { class: 'field-l', text: VD.t('Sprache') }), wrap, h('p', { class: 'muted', text: VD.t('Gilt sofort. Schon offene Spielbildschirme wechseln beim nächsten Schritt.') })));
      }
      const box = h('div', { class: 'modal set-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'set-t', onclick: (e) => { if (e.target === box) close(); } },
        h('div', { class: 'modal-card' },
          h('h2', { id: 'set-t', text: VD.t('Einstellungen') }),
          ...items,
          h('p', { class: 'muted set-note', text: VD.t('Gilt nur für dieses Gerät.') }),
          h('div', { class: 'modal-btns' }, h('button', { class: 'btn primary', type: 'button', onclick: close }, VD.t('Schließen')))));
      document.addEventListener('keydown', onKey);
      document.body.append(box);
      sync.focus();
    },

    avatar(p, cls = '') {
      return h('span', { class: 'avatar ' + cls, style: { '--c': p.color || '#888' }, 'aria-hidden': 'true' }, p.emoji || '🎤');
    },

    dots() { return h('span', { class: 'dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')); }

  };
})();
