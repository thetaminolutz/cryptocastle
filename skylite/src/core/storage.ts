// IndexedDB key-value store for saves, logbook, liveries and career. A save never
// lives in the Cache API, so app updates can never delete it. Export/import as JSON.
const DB = 'skylite';
const STORE = 'kv';
let dbp: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}

export async function put<T>(key: string, value: T): Promise<void> {
  const d = await db();
  await new Promise<void>((res, rej) => {
    const tx = d.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

export async function get<T>(key: string): Promise<T | undefined> {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction(STORE, 'readonly');
    const r = tx.objectStore(STORE).get(key);
    r.onsuccess = () => res(r.result as T | undefined);
    r.onerror = () => rej(r.error);
  });
}

export async function del(key: string): Promise<void> {
  const d = await db();
  await new Promise<void>((res) => { const tx = d.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(key); tx.oncomplete = () => res(); });
}

export async function all(): Promise<Record<string, unknown>> {
  const d = await db();
  return new Promise((res, rej) => {
    const out: Record<string, unknown> = {};
    const tx = d.transaction(STORE, 'readonly');
    const c = tx.objectStore(STORE).openCursor();
    c.onsuccess = () => { const cur = c.result; if (cur) { out[String(cur.key)] = cur.value; cur.continue(); } else res(out); };
    c.onerror = () => rej(c.error);
  });
}

/** Download the whole save as a JSON file. */
export async function exportSave(): Promise<void> {
  const data = { app: 'skylite', version: 1, exported: new Date().toISOString(), settings: localStorage.getItem('skylite.settings.v1'), data: await all() };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `skylite-save-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/** Import a save file (merges; existing keys are overwritten). */
export async function importSave(file: File): Promise<number> {
  const json = JSON.parse(await file.text());
  if (json.app !== 'skylite' || typeof json.data !== 'object') throw new Error('Not a Skylite save file');
  let n = 0;
  for (const [k, v] of Object.entries(json.data)) { await put(k, v); n++; }
  if (typeof json.settings === 'string') localStorage.setItem('skylite.settings.v1', json.settings);
  return n;
}
