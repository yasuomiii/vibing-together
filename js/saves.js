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
    /* Bittet den Browser, Gespeichertes nicht von selbst zu löschen, wenn der Platz knapp wird */
    async persist() { try { if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch { /* ignorieren */ } }
  };
})();
