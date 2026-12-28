/* Gespeicherte Spielstände des Hosts (IndexedDB): Jede Aufnahme wird sofort gesichert, sobald sie beim Host ankommt.
   Ein Stand gehört zu einem Pack und merkt sich, wer welche Zeilen spricht. "Weitermachen" in der Lobby setzt genau dort fort.
   Stand:    { id, packId, sig, packName, long, created, updated, total, n, keep, groups: [{ pid, name, emoji, local, lineIdx }] }
   Aufnahme: { k: id + '|' + Zeile, d: ArrayBuffer (Mono, 16 Bit, VDA.SR) } */
(function () {
  const VD = (window.VD = window.VD || {});
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    try {
      const r = indexedDB.open('vibingtogether-saves', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('saves', { keyPath: 'id' }); r.result.createObjectStore('takes', { keyPath: 'k' }); };
      r.onsuccess = () => { r.result.onclose = () => { dbp = null; }; res(r.result); }; r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blocked'));
    } catch (e) { rej(e); }
  }).catch((e) => { dbp = null; throw e; }));
  const run = async (stores, mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => { const t = db.transaction(stores, mode); const r = fn(t); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('abort')); });
  };
  const range = (id) => IDBKeyRange.bound(id + '|', id + '|\uffff');

  const hash = async (s) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('vibing:' + s)))).map((b) => b.toString(16).padStart(2, '0')).join('');

  VD.Saves = {
    /* Alle Stände, neueste zuerst; [] wenn der Browser nichts speichern darf */
    async list() { try { return ((await run('saves', 'readonly', (t) => t.objectStore('saves').getAll())) || []).filter((s) => s && s.id && Array.isArray(s.groups)).sort((a, b) => b.updated - a.updated); } catch { return []; } },
    async get(id) { return (await run('saves', 'readonly', (t) => t.objectStore('saves').get(id))) || null; },
    async put(save) { await run('saves', 'readwrite', (t) => t.objectStore('saves').put(save)); },
    async remove(id) { await run(['saves', 'takes'], 'readwrite', (t) => { t.objectStore('takes').delete(range(id)); return t.objectStore('saves').delete(id); }); },
    /* i16: Int16Array */
    async putTake(id, i, i16) { await run('takes', 'readwrite', (t) => t.objectStore('takes').put({ k: id + '|' + i, d: i16.buffer.slice(i16.byteOffset, i16.byteOffset + i16.byteLength) })); },
    async getTake(id, i) { const r = await run('takes', 'readonly', (t) => t.objectStore('takes').get(id + '|' + i)); return r && r.d instanceof ArrayBuffer ? new Int16Array(r.d) : null; },
    async removeTake(id, i) { await run('takes', 'readwrite', (t) => t.objectStore('takes').delete(id + '|' + i)); },
    /* Welche Zeilen sind schon aufgenommen? */
    async takeLines(id) { return ((await run('takes', 'readonly', (t) => t.objectStore('takes').getAllKeys(range(id)))) || []).map((k) => Number(String(k).split('|')[1])).filter((n) => Number.isInteger(n)); },
    /* Stand als eine Datei (ZIP mit stand.json und den Aufnahmen), zum Aufheben oder für ein anderes Gerät. Die geheimen Gerätekennungen bleiben
       draußen; nur für das Gerät des Hosts steht eine Prüfsumme darin, damit seine Rolle auf demselben Gerät wieder passt. */
    async toFile(id, onProgress) {
      const s = await this.get(id); if (!s) throw new Error(VD.t('Der gespeicherte Stand lässt sich nicht lesen.'));
      const files = [], lines = await this.takeLines(id); let n = 0;
      for (const i of lines) { const d = await this.getTake(id, i); if (d) files.push({ path: 'takes/' + i + '.pcm', data: new Blob([d]) }); if (onProgress && ++n % 10 === 0) onProgress(Math.round((n / lines.length) * 60)); }
      const groups = []; for (const g of s.groups) groups.push({ name: g.name, emoji: g.emoji, lineIdx: g.lineIdx, host: g.local && g.pid ? await hash(g.pid) : undefined });
      files.unshift({ path: 'stand.json', data: JSON.stringify({ app: 'vibing-together', kind: 'stand', v: 1, sr: window.VDA.SR, packName: s.packName, sig: s.sig, long: !!s.long, total: s.total, created: s.created, updated: s.updated, groups }) });
      return VD.Zip.write(files, (p) => onProgress && onProgress(60 + Math.round(p * 0.4)));
    },
    /* Liest so eine Datei ein. false = kein Spielstand (z. B. ein Dub-Pack) */
    async fromFile(file, onProgress) {
      let es; try { es = await VD.Zip.read(file); } catch { return false; }
      const head = es.find((e) => e.path === 'stand.json'); if (!head || head.size > 8e6) return false;
      const bad = () => new Error(VD.t('Diese Datei ist kein gültiger Spielstand.'));
      let m; try { m = JSON.parse(await (await head.read(8e6)).text()); } catch { throw bad(); }
      const L = window.VD_CONFIG.limits, str = (x, n) => (typeof x === 'string' ? x.slice(0, n) : ''), num = (x) => (Number.isFinite(x) && x > 0 ? x : Date.now());
      if (!m || m.app !== 'vibing-together' || m.kind !== 'stand' || m.v !== 1 || m.sr !== window.VDA.SR || !Array.isArray(m.groups) || !str(m.sig, 400) || !Number.isInteger(m.total) || m.total < 1 || m.total > L.maxClipsPerPack) throw bad();
      const line = (i) => Number.isInteger(i) && i >= 0 && i < m.total, used = new Set(), mine = VD.store.get('hostPid', null), me = mine ? await hash(mine) : null;
      const groups = m.groups.slice(0, 60).filter((g) => g && Array.isArray(g.lineIdx)).map((g) => { const own = !!me && g.host === me; return { pid: own ? mine : '', name: str(g.name, L.maxNameLength) || VD.t('Spieler'), emoji: VD.AVATARS.includes(g.emoji) ? g.emoji : '🎤', local: own, lineIdx: g.lineIdx.filter((i) => line(i) && !used.has(i) && used.add(i)) }; }).filter((g) => g.lineIdx.length);
      const id = 's_' + VD.uid(), takes = es.filter((e) => /^takes\/\d{1,6}\.pcm$/.test(e.path) && line(parseInt(e.path.slice(6), 10)) && e.size > 0 && e.size % 2 === 0 && e.size <= L.maxTakeBytes); let n = 0;
      try {
        for (const e of takes) { await this.putTake(id, parseInt(e.path.slice(6), 10), new Int16Array(await (await e.read(L.maxTakeBytes)).arrayBuffer())); if (onProgress && ++n % 10 === 0) onProgress(Math.round((n / takes.length) * 100)); }
        await this.put({ id, packId: '', sig: str(m.sig, 400), packName: str(m.packName, 120) || 'Dub-Pack', long: !!m.long, created: num(m.created), updated: num(m.updated), total: m.total, n: takes.length, keep: true, groups });
      } catch (e) { console.warn('Stand einlesen', e); await this.remove(id).catch(() => {}); throw new Error(VD.t('Der Spielstand kann nicht gesichert werden (Speicher voll oder gesperrt?).')); }
      return true;
    },
    /* Bittet den Browser, Gespeichertes nicht von selbst zu löschen, wenn der Platz knapp wird */
    async persist() { try { if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch { /* ignorieren */ } }
  };
})();
