// Long-run memory test (default 30 minutes, MINUTES=n to change). Builds must exist.
// Flies the autopilot across the world while cycling aircraft, weather, time of day,
// cameras, the tablet and photo mode, and starts a fresh flight every few minutes.
// Samples the JS heap (after a forced GC) and the GPU resource counts; fails if the
// heap or the number of geometries/textures keeps growing.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'test-results');
mkdirSync(out, { recursive: true });
const MINUTES = Number(process.env.MINUTES ?? 30);
const PORT = 4183;
const BASE = `http://localhost:${PORT}/skylite/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--base', '/skylite/'], { cwd: root, stdio: 'pipe', detached: true });
const stopServer = () => { try { process.kill(-server.pid, 'SIGTERM'); } catch { /* gone */ } };
process.on('exit', stopServer);
await new Promise((res) => server.stdout.on('data', (d) => { if (String(d).includes(String(PORT))) res(); }));

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, serviceWorkers: 'block' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(BASE);
await page.waitForSelector('.menu .tile', { timeout: 20000 });

const flights = [
  { aircraft: 'jet', airport: 'SKLI', runway: 0, end: 0, start: 'air', weather: 'scattered', hours: 12, fuel: 1, alt: 3000, hdg: 60 },
  { aircraft: 'airliner', airport: 'SKNE', runway: 0, end: 0, start: 'air', weather: 'storm', hours: 18, fuel: 0.6, alt: 3500, hdg: 220 },
  { aircraft: 'twin', airport: 'SKPM', runway: 0, end: 0, start: 'air', weather: 'rain', hours: 22.5, fuel: 1, alt: 2000, hdg: 10 },
  { aircraft: 'amphibian', airport: 'SKLS', runway: 0, end: 0, start: 'air', weather: 'clear', hours: 9, fuel: 1, alt: 1500, hdg: 150, season: 'winter' },
  { aircraft: 'jet', airport: 'SKEN', runway: 0, end: 0, start: 'air', weather: 'snow', hours: 14, fuel: 1, alt: 4500, hdg: 300 }
];
const cycleMin = Math.max(2, MINUTES / 6);
const samples = [];
const t0 = Date.now();
let k = 0;

async function startFlight(f) {
  await page.evaluate((cfg) => window.skylite.start(cfg), f);
  await page.waitForFunction(() => window.skylite.flight?.ready, null, { timeout: 90000 });
  await page.evaluate(({ alt, hdg }) => {
    const fl = window.skylite.flight;
    fl.closeOverlayPublic(); fl.paused = false;
    fl.engageAp();
    const ap = fl.ap; ap.alt = alt; ap.hdg = hdg * Math.PI / 180; ap.setHdgMode(); ap.setAltMode(); ap.alt = alt;
    ap.spd = fl.sim.tel.ias; ap.spdOn = true;
  }, f);
}

async function sample(tag) {
  const s = await page.evaluate(async () => {
    if (window.gc) { window.gc(); await new Promise((r) => setTimeout(r, 300)); window.gc(); }
    const f = window.skylite.flight, r = window.skylite.rs.renderer.info;
    const m = performance.memory;
    return {
      heapMB: m ? m.usedJSHeapSize / 1048576 : 0, totalMB: m ? m.totalJSHeapSize / 1048576 : 0,
      geo: r.memory.geometries, tex: r.memory.textures, progs: r.programs?.length ?? 0,
      fps: f ? 1000 / f.rs.avgFrameMs : 0, nodes: f?.terrain.nodesRendered ?? 0,
      x: f ? Math.round(f.sim.pos.x) : 0, z: f ? Math.round(f.sim.pos.z) : 0, crashed: f?.crash.crashed ?? false
    };
  });
  const row = { min: ((Date.now() - t0) / 60000).toFixed(2), tag, ...s };
  samples.push(row);
  console.log(JSON.stringify(row));
}

let f = flights[0];
await startFlight(f);
let cycleStart = Date.now();
while (Date.now() - t0 < MINUTES * 60000) {
  await sleep(20000);
  // exercise the UI a little
  const step = k++ % 6;
  await page.evaluate((st) => {
    const fl = window.skylite.flight;
    if (!fl) return;
    if (st === 0) fl.action('camera');
    if (st === 1) { fl.action('tablet'); }
    if (st === 2) { fl.action('tablet'); fl.action('view'); }
    if (st === 3) { fl.togglePhoto(true); }
    if (st === 4) { fl.togglePhoto(false); fl.action('view'); }
    if (st === 5) fl.action('hud');
    if (fl.crash.crashed) fl.restart();
  }, step);
  if (step === 4) await page.evaluate(() => { const fl = window.skylite.flight; if (fl && !fl.ap.on) fl.ap.engage(fl.sim); });
  await sample('fly');
  if (Date.now() - cycleStart > cycleMin * 60000) {
    // a fresh flight: the old one must be released completely
    await page.evaluate(() => window.skylite.flight.exit());
    await sleep(1500);
    f = flights[(flights.indexOf(f) + 1) % flights.length];
    await startFlight(f);
    cycleStart = Date.now();
    await sample('new-flight');
  }
}
await page.evaluate(() => window.skylite.flight?.exit());
await sleep(1500);
await page.evaluate(() => window.skylite.start({ aircraft: 'trainer', airport: 'SKMF', runway: 0, end: 0, start: 'runway', weather: 'clear', hours: 12, fuel: 0.5 }));
await page.waitForFunction(() => window.skylite.flight?.ready, null, { timeout: 90000 });
await sleep(3000);
await sample('end');

// ---- evaluate: compare the "new-flight" samples (same phase of each cycle)
const nf = samples.filter((s) => s.tag === 'new-flight' || s.tag === 'end');
const first = nf[0], last = nf[nf.length - 1];
const peak = Math.max(...samples.map((s) => s.heapMB));
const heapGrowth = last.heapMB - first.heapMB;
const ok = {
  heap: heapGrowth < 40,
  peak: peak < 700,
  geo: last.geo <= first.geo * 1.5 + 50,
  tex: last.tex <= first.tex * 1.5 + 10,
  errors: errors.length === 0
};
const summary = { minutes: MINUTES, samples: samples.length, heapFirstMB: first.heapMB.toFixed(1), heapLastMB: last.heapMB.toFixed(1), heapGrowthMB: heapGrowth.toFixed(1), peakHeapMB: peak.toFixed(1), geo: [first.geo, last.geo], tex: [first.tex, last.tex], ok, errors: errors.slice(0, 5) };
writeFileSync(path.join(out, 'memory.json'), JSON.stringify({ summary, samples }, null, 1));
writeFileSync(path.join(out, 'memory.csv'), ['min,tag,heapMB,geo,tex,fps,nodes,x,z', ...samples.map((s) => [s.min, s.tag, s.heapMB.toFixed(1), s.geo, s.tex, s.fps.toFixed(1), s.nodes, s.x, s.z].join(','))].join('\n'));
console.log('SUMMARY', JSON.stringify(summary));
await browser.close();
stopServer();
process.exit(Object.values(ok).every(Boolean) ? 0 : 1);
