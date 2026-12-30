// Browser-side cache for the blueprint library: a short summary of each blueprint (analyze.js summary()) and its
// picture, kept in IndexedDB so the list opens straight away on the next visit instead of downloading and reading
// every .sbp again. Keyed by "<name>|<file date>|<size>", so a new upload (new date/size) is read fresh and old
// entries simply stop being asked for. Nothing here ever leaves the browser.
const DB = "ace-blueprints", STORE = "cards", VERSION = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      const r = indexedDB.open(DB, VERSION);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);          // private mode / blocked: work without a cache
    } catch (e) { resolve(null); }
  });
  return dbp;
}
function tx(mode, fn) {
  return open().then((db) => new Promise((resolve) => {
    if (!db) return resolve(null);
    try {
      const t = db.transaction(STORE, mode), req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req && req.result);
      t.onerror = t.onabort = () => resolve(null);
    } catch (e) { resolve(null); }
  }));
}

// what a server blueprint's cache entry is called (local files dropped on the page aren't cached)
export const cacheKey = (b) => `${b.name}|${b.modified || 0}|${b.size || 0}`;
export const getCard = (key) => tx("readonly", (s) => s.get(key));
// value: { summary, thumb (JPEG data URL or "") }; merged with what's there so a summary and a picture can arrive apart
export async function putCard(key, value) {
  const old = (await getCard(key)) || {};
  return tx("readwrite", (s) => s.put({ ...old, ...value, at: Date.now() }, key));
}
// drop entries for blueprints that are gone or changed (called once the server list is known)
export function prune(keep) {
  return tx("readwrite", (s) => {
    const r = s.openCursor();
    r.onsuccess = () => { const c = r.result; if (!c) return; if (!keep.has(c.key)) c.delete(); c.continue(); };
    return r;
  });
}
