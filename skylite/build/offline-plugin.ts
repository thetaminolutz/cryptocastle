// Vite plugin: after the build is written, list every output file with its size and
// SHA-256, write offline-manifest.json, and write a service worker stamped with the
// build version. The page (not the SW) downloads and verifies the files, so the full
// download happens inside the installed Home Screen app with a visible progress bar.
import type { Plugin } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const MAX_FILE = 50 * 1024 * 1024;
const MAX_TOTAL = 250 * 1024 * 1024;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

export function offlinePlugin(appVersion: string): Plugin {
  let outDir = 'dist';
  let root = process.cwd();
  return {
    name: 'skylite-offline',
    apply: 'build',
    configResolved(cfg) { outDir = cfg.build.outDir; root = cfg.root; },
    closeBundle() {
      const dir = resolve(root, outDir);
      const files = walk(dir)
        .map((p) => relative(dir, p).split('\\').join('/'))
        .filter((f) => f !== 'sw.js' && f !== 'offline-manifest.json')
        .sort();
      let total = 0;
      const all = createHash('sha256');
      const list = files.map((f) => {
        const buf = readFileSync(join(dir, f));
        if (buf.length > MAX_FILE) throw new Error(`${f} is ${buf.length} bytes; files must stay under 50 MB`);
        total += buf.length;
        const sha256 = createHash('sha256').update(buf).digest('hex');
        all.update(f).update(sha256);
        return { url: f, size: buf.length, sha256 };
      });
      if (total > MAX_TOTAL) throw new Error(`build is ${total} bytes; must stay under 250 MB`);
      const version = `${appVersion}-${all.digest('hex').slice(0, 10)}`;
      writeFileSync(join(dir, 'offline-manifest.json'), JSON.stringify({ version, built: new Date().toISOString(), totalBytes: total, files: list }, null, 1));
      const sw = readFileSync(resolve(root, 'build/sw-template.js'), 'utf8').replace('__SKYLITE_VERSION__', version);
      writeFileSync(join(dir, 'sw.js'), sw);
      console.log(`[skylite-offline] ${list.length} files, ${(total / 1048576).toFixed(1)} MB, version ${version}`);
    }
  };
}
