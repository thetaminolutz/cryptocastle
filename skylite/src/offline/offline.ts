// Offline installation. The page (inside the installed Home Screen app, which has its
// own storage separate from Safari) downloads every file listed in
// offline-manifest.json, verifies each SHA-256, stores them in a versioned cache, and
// only then reports "Ready for offline flight". Updates are downloaded into a new
// cache in the background (only while in the menus) and promoted on the next launch,
// never during a flight. Saves live in IndexedDB and are never touched.

export interface ManifestFile { url: string; size: number; sha256: string }
export interface OfflineManifest { version: string; built: string; totalBytes: number; files: ManifestFile[] }
export type OfflineStatus = 'dev' | 'unsupported' | 'checking' | 'missing' | 'downloading' | 'verifying' | 'ready' | 'failed';

const META = 'skylite-meta';
const PREFIX = 'skylite-files-';

async function metaGet(key: string): Promise<string | null> {
  const r = await (await caches.open(META)).match(key);
  return r ? r.text() : null;
}
async function metaSet(key: string, v: string | null): Promise<void> {
  const c = await caches.open(META);
  if (v === null) await c.delete(key); else await c.put(key, new Response(v));
}

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class OfflineManager {
  status: OfflineStatus = 'checking';
  progress = 0;
  bytesDone = 0;
  bytesTotal = 0;
  active: string | null = null;
  pending: string | null = null;
  updateReady = false;
  error = '';
  persisted = false;
  listeners = new Set<() => void>();
  private busy = false;

  get standalone(): boolean {
    return (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
  }

  private emit(): void { for (const l of this.listeners) l(); }

  /** Boot: register the SW, promote a verified pending update, check integrity. Returns true if the page must reload. */
  async init(): Promise<boolean> {
    if (import.meta.env.DEV) { this.status = 'dev'; this.emit(); return false; }
    if (!('serviceWorker' in navigator) || !('caches' in window)) { this.status = 'unsupported'; this.emit(); return false; }
    try {
      await navigator.serviceWorker.register('./sw.js', { scope: './' });
    } catch (e) { console.warn('SW registration failed', e); }
    try { this.persisted = (await navigator.storage?.persist?.()) ?? false; } catch { /* not available */ }
    this.active = await metaGet('active');
    this.pending = await metaGet('pending');
    // promote a fully verified update at launch (never mid-flight)
    if (this.pending && this.pending !== this.active && (await this.isComplete(this.pending))) {
      await metaSet('active', this.pending);
      await metaSet('pending', null);
      await this.cleanup(this.pending);
      if (!sessionStorage.getItem('skylite-promoted')) {
        sessionStorage.setItem('skylite-promoted', '1');
        return true; // reload into the new version
      }
    }
    sessionStorage.removeItem('skylite-promoted');
    if (this.active && (await this.isComplete(this.active))) this.status = 'ready';
    else this.status = 'missing';
    this.emit();
    return false;
  }

  private async isComplete(version: string): Promise<boolean> {
    if (!(await caches.has(PREFIX + version))) return false;
    const c = await caches.open(PREFIX + version);
    const marker = await c.match(new URL('__complete__', document.baseURI).href);
    if (!marker) return false;
    const expected = Number(await marker.text());
    const keys = await c.keys();
    return keys.length - 1 >= expected;
  }

  private async cleanup(keep: string): Promise<void> {
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== PREFIX + keep) await caches.delete(k);
  }

  async fetchManifest(): Promise<OfflineManifest> {
    const r = await fetch(`offline-manifest.json?sl-dl=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`manifest HTTP ${r.status}`);
    return r.json();
  }

  /** Full download + verification of a version. */
  async download(asUpdate = false): Promise<void> {
    if (this.busy || this.status === 'dev' || this.status === 'unsupported') return;
    this.busy = true;
    try {
      const man = await this.fetchManifest();
      if (asUpdate && (man.version === this.active || man.version === this.pending)) { this.busy = false; return; }
      if (!asUpdate) { this.status = 'downloading'; this.error = ''; }
      this.bytesTotal = man.totalBytes; this.bytesDone = 0; this.progress = 0; this.emit();
      const name = PREFIX + man.version;
      const cache = await caches.open(name);
      const queue = [...man.files];
      const worker = async () => {
        while (queue.length) {
          const f = queue.shift()!;
          const abs = new URL(f.url, document.baseURI).href;
          const have = await cache.match(abs);
          if (have) {
            const buf = await have.clone().arrayBuffer();
            if (hex(await crypto.subtle.digest('SHA-256', buf)) === f.sha256) { this.bytesDone += f.size; this.progress = this.bytesDone / this.bytesTotal; this.emit(); continue; }
          }
          let ok = false;
          for (let attempt = 0; attempt < 3 && !ok; attempt++) {
            const r = await fetch(`${f.url}?sl-dl=${man.version}`, { cache: 'no-store' });
            if (!r.ok) continue;
            const buf = await r.arrayBuffer();
            const sum = hex(await crypto.subtle.digest('SHA-256', buf));
            if (sum !== f.sha256 || buf.byteLength !== f.size) continue;
            const type = r.headers.get('content-type') ?? 'application/octet-stream';
            await cache.put(abs, new Response(buf, { headers: { 'content-type': type } }));
            ok = true;
          }
          if (!ok) throw new Error(`could not verify ${f.url}`);
          this.bytesDone += f.size;
          this.progress = this.bytesDone / this.bytesTotal;
          this.emit();
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      if (!asUpdate) { this.status = 'verifying'; this.emit(); }
      // second pass: every file present and intact
      for (const f of man.files) {
        const r = await cache.match(new URL(f.url, document.baseURI).href);
        if (!r) throw new Error(`missing ${f.url}`);
        const sum = hex(await crypto.subtle.digest('SHA-256', await r.arrayBuffer()));
        if (sum !== f.sha256) throw new Error(`corrupt ${f.url}`);
      }
      await cache.put(new URL('__complete__', document.baseURI).href, new Response(String(man.files.length)));
      if (!this.active || !(await this.isComplete(this.active))) {
        await metaSet('active', man.version);
        this.active = man.version;
        this.status = 'ready';
      } else {
        await metaSet('pending', man.version);
        this.pending = man.version;
        this.updateReady = true;
      }
      this.emit();
    } catch (e) {
      console.warn('offline download failed', e);
      this.error = String((e as Error).message ?? e);
      if (!asUpdate) this.status = 'failed';
      this.emit();
    } finally {
      this.busy = false;
    }
  }

  /** Called while in the menus: look for a newer version and stage it in the background. */
  async checkForUpdate(): Promise<void> {
    if (this.status !== 'ready' || !navigator.onLine) return;
    try {
      const man = await this.fetchManifest();
      if (man.version !== this.active && man.version !== this.pending) await this.download(true);
    } catch { /* offline: fine */ }
  }
}
