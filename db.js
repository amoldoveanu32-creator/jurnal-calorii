// Datele stau doar pe acest dispozitiv (IndexedDB).
const STORES = ['foods', 'entries', 'kv'];
let db;
export function open() {
  return new Promise((ok, no) => {
    const r = indexedDB.open('jurnal', 1);
    r.onupgradeneeded = () => STORES.forEach(s => r.result.createObjectStore(s, { keyPath: 'id' }));
    r.onsuccess = () => { db = r.result; ok(); };
    r.onerror = () => no(r.error);
  });
}
function tx(stores, mode, fn) {
  return new Promise((ok, no) => {
    const t = db.transaction(stores, mode), out = fn(t);
    t.oncomplete = () => ok(out?.result);
    t.onerror = t.onabort = () => no(t.error);
  });
}
export const all = s => tx(s, 'readonly', t => t.objectStore(s).getAll());
export const put = (s, v) => tx(s, 'readwrite', t => t.objectStore(s).put(v));
export const del = (s, id) => tx(s, 'readwrite', t => t.objectStore(s).delete(id));
export const putAll = (s, list) => tx(s, 'readwrite', t => { list.forEach(v => t.objectStore(s).put(v)); }); // toate sau niciuna
export const delAll = (s, ids) => tx(s, 'readwrite', t => { ids.forEach(id => t.objectStore(s).delete(id)); });
export async function dump() {
  const out = { app: 'jurnal', version: 1, exported: new Date().toISOString() };
  for (const s of STORES) out[s] = await all(s);
  return out;
}
const isNum = n => typeof n === 'number' && isFinite(n) && n >= 0;
const okPer = x => x && ['kcal', 'p', 'c', 'f'].every(k => isNum(x[k]));
export async function restore(d) { // totul sau nimic
  const ok = d?.app === 'jurnal' && STORES.every(s => Array.isArray(d[s]) && d[s].every(x => typeof x?.id === 'string'))
    && d.foods.every(f => okPer(f.per100) && typeof f.name === 'string')
    && d.entries.every(e => okPer(e.per100) && isNum(e.grams) && [0, 1, 2, 3, 4].includes(e.meal) && /^\d{4}-\d\d-\d\d$/.test(e.date));
  if (!ok) throw new Error('Fișierul nu este un backup valid.');
  await tx(STORES, 'readwrite', t => {
    for (const s of STORES) { const o = t.objectStore(s); o.clear(); d[s].forEach(x => o.put(x)); }
  });
}
