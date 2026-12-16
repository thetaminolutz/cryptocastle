// Browser test at iPad Air landscape size (1180×820, touch). Builds must exist (npm run build).
// Checks: menus, offline download + verification, airplane-mode reload from the cache,
// a takeoff with the touch controls, every flight button, cockpit view, pause menu,
// and that the console stays free of errors.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'test-results');
mkdirSync(out, { recursive: true });
const PORT = 4179;
const BASE = `http://localhost:${PORT}/skylite/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok, info }); console.log(`${ok ? '✓' : '✗'} ${name}${info ? ' — ' + info : ''}`); };

// serve dist under /skylite/ like GitHub Pages does
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--base', '/skylite/'], { cwd: root, stdio: 'pipe', detached: true });
const stopServer = () => { try { process.kill(-server.pid, 'SIGTERM'); } catch { /* gone */ } };
process.on('exit', stopServer);
await new Promise((res, rej) => {
  const to = setTimeout(() => rej(new Error('preview did not start')), 20000);
  server.stdout.on('data', (d) => { if (String(d).includes(String(PORT))) { clearTimeout(to); res(); } });
});

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, deviceScaleFactor: 1, serviceWorkers: 'allow' });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));

try {
  await page.goto(BASE);
  await page.waitForSelector('.menu .tile', { timeout: 20000 });
  await page.screenshot({ path: path.join(out, '01-menu.png') });
  check('main menu renders', await page.isVisible('text=Free flight'));

  // ---- offline download
  const dl = page.locator('[data-a="dl"]');
  if (await dl.count()) {
    await dl.click();
    await page.waitForSelector('.card .ok', { timeout: 60000 });
    check('offline download verified', (await page.textContent('.card')).includes('Ready for offline flight'));
    // airplane mode: reload with the network off
    await sleep(500);
    await ctx.setOffline(true);
    await page.reload();
    await page.waitForSelector('.menu .tile', { timeout: 20000 });
    await page.waitForSelector('.card .ok', { timeout: 20000 });
    check('loads offline (airplane mode)', true);
    await page.screenshot({ path: path.join(out, '02-offline.png') });
  } else check('offline download button present', false, await page.textContent('.card'));

  // ---- free flight from the runway (still offline)
  await page.click('[data-a="free"]');
  await page.selectOption('#ap', 'SKMF');
  await page.selectOption('#st', 'runway');
  await page.click('[data-a="fly"]');
  await page.waitForSelector('.flight', { timeout: 10000 });
  await page.waitForSelector('.loading', { state: 'detached', timeout: 120000 });
  check('flight session starts', true);
  await sleep(1500);
  await page.screenshot({ path: path.join(out, '03-runway.png') });

  // full throttle with a touch drag on the lever
  const thr = await page.locator('.throttle').boundingBox();
  await page.mouse.move(thr.x + thr.width / 2, thr.y + thr.height - 10);
  await page.mouse.down();
  await page.mouse.move(thr.x + thr.width / 2, thr.y + 2, { steps: 5 });
  await page.mouse.up();
  const tel = () => page.evaluate(() => { const f = window.skylite.flight; const t = f.sim.tel; return { ias: t.ias, agl: t.agl, onGround: t.onGround, thr: f.sim.controls.throttle, t: f.sim.t, rpm: f.sim.engines[0]?.rpm }; });
  check('throttle lever sets power', (await tel()).thr > 0.9, JSON.stringify(await tel()));
  // roll, then rotate with the stick at ~55 kt
  const stick = await page.locator('.stick').boundingBox();
  const sx = stick.x + stick.width / 2, sy = stick.y + stick.height / 2;
  let rotated = false;
  for (let i = 0; i < 90; i++) {
    const s = await tel();
    if (!rotated && s.ias > 55 * 0.5144) { rotated = true; await page.mouse.move(sx, sy); await page.mouse.down(); await page.mouse.move(sx, sy + stick.height * 0.22, { steps: 3 }); }
    if (rotated && s.agl > 60) break;
    await sleep(500);
  }
  await page.mouse.up();
  const air = await tel();
  check('takeoff with touch controls', air.agl > 20 && !air.onGround, JSON.stringify(air));
  await page.screenshot({ path: path.join(out, '04-airborne.png') });

  // every button
  for (const sel of ['.topbar .btn', '.btnbar .btn']) {
    const n = await page.locator(sel).count();
    for (let i = 0; i < n; i++) {
      const b = page.locator(sel).nth(i);
      const label = (await b.textContent()).trim();
      if (label === '⏸' || label === '▦') continue; // tested separately
      await b.dispatchEvent('pointerdown', { pointerId: 9 + i, isPrimary: true });
      await sleep(120);
      await b.dispatchEvent('pointerup', { pointerId: 9 + i, isPrimary: true });
      await sleep(80);
    }
  }
  check('all flight buttons pressed', true);
  // cockpit view
  await page.evaluate(() => window.skylite.flight.cams.setMode('cockpit'));
  await sleep(800);
  await page.screenshot({ path: path.join(out, '05-cockpit.png') });
  // tablet
  await page.locator('.topbar .btn', { hasText: '▦' }).dispatchEvent('pointerdown');
  await sleep(600);
  check('tablet opens', await page.isVisible('.overlay.tablet'));
  await page.screenshot({ path: path.join(out, '06-tablet.png') });
  await page.click('.overlay.tablet [data-a="close"]');
  // pause menu → checklist → back → main menu
  await page.locator('.topbar .btn', { hasText: '⏸' }).dispatchEvent('pointerdown');
  await sleep(300);
  check('pause menu opens', await page.isVisible('.overlay.pause'));
  await page.click('.overlay [data-a="checklist"]');
  await sleep(300);
  await page.screenshot({ path: path.join(out, '07-checklist.png') });
  await page.click('.overlay [data-a="back"]');
  await page.click('.overlay [data-a="menu"]');
  await page.waitForSelector('.menu .tile', { timeout: 10000 });
  check('back to main menu', await page.isVisible('text=Resume last flight'));
  // settings screen
  await page.click('[data-a="settings"]');
  await sleep(300);
  await page.screenshot({ path: path.join(out, '08-settings.png') });
  await page.click('[data-a="back"]');

  // ---- crash lab: wingtip strike → debris, accident report, slow-motion replay, rewind
  await page.waitForSelector('[data-a="crashlab"]');
  await page.click('[data-a="crashlab"]');
  await page.click('[data-sc="cartwheel"]');
  await page.click('[data-a="go"]');
  await page.waitForSelector('.loading', { state: 'detached', timeout: 120000 });
  await page.waitForSelector('.report', { timeout: 60000 });
  const sum = await page.evaluate(() => window.skylite.flight.crash.dm.summary());
  check('crash lab: aircraft breaks up', sum.crashed && sum.partsLost.length > 0, `${sum.cause}; lost ${sum.partsLost.length}`);
  check('crash lab: debris bodies spawned', await page.evaluate(() => window.skylite.flight.crash.debris.pieces.length > 0));
  await page.screenshot({ path: path.join(out, '09-crash-report.png') });
  await page.click('.report [data-a="replay"]');
  await sleep(2000);
  check('replay plays', await page.isVisible('.replaybar'));
  await page.screenshot({ path: path.join(out, '10-replay.png') });
  await page.click('.replaybar [data-a="exit"]');
  await page.evaluate(() => window.skylite.flight.rewind(60));
  await sleep(500);
  check('rewind restores the aircraft', await page.evaluate(() => window.skylite.flight.sim.parts.every((p) => p.attached)));
  await page.evaluate(() => window.skylite.flight.exit());
  await page.waitForSelector('.menu .tile', { timeout: 10000 });

  // ---- phase 4: weather sliders, carrier deck, thunderstorm, winter night over the city
  await page.click('[data-a="free"]');
  await page.click('.wxd summary');
  await page.locator('[data-wx="clouds"]').fill('0.9');
  check('weather sliders change the config', (await page.textContent('[data-wv="clouds"]')).includes('90'));
  await page.click('[data-a="back"]');
  await page.evaluate(() => window.skylite.start({ aircraft: 'trainer', airport: 'SKCV', runway: 0, end: 0, start: 'runway', weather: 'clear', hours: 10, fuel: 0.8 }));
  await page.waitForFunction(() => window.skylite.flight?.ready, null, { timeout: 60000 });
  await sleep(2500);
  const deck = await page.evaluate(() => ({ y: window.skylite.flight.sim.pos.y, g: window.skylite.flight.sim.tel.onGround }));
  check('carrier: aircraft rests on the deck', deck.g && deck.y > 18 && deck.y < 21, `y=${deck.y.toFixed(2)}`);
  await page.screenshot({ path: path.join(out, '11-carrier.png') });
  await page.evaluate(() => window.skylite.start({ aircraft: 'trainer', airport: 'SKLI', runway: 0, end: 0, start: 'runway', weather: 'storm', hours: 14, fuel: 0.8 }));
  await page.waitForFunction(() => window.skylite.flight?.ready, null, { timeout: 60000 });
  await sleep(2500);
  check('storm: rain and cloud deck visible', await page.evaluate(() => { const w = window.skylite.flight.wfx; return w.deckLow.visible && w.rain.visible; }));
  await page.screenshot({ path: path.join(out, '12-storm.png') });
  await page.evaluate(() => window.skylite.start({ aircraft: 'trainer', airport: 'SKLI', runway: 0, end: 0, start: 'air', weather: 'clear', hours: 22.5, fuel: 0.8, season: 'winter' }));
  await page.waitForFunction(() => window.skylite.flight?.ready, null, { timeout: 60000 });
  await page.evaluate(() => { const f = window.skylite.flight; f.sim.placeInAir(-31000, 450, 31500, 4.71, 55); f.sim.controls.throttle = 0.7; f.syncPose(); });
  await sleep(3000);
  check('night: town lights and buildings shown', await page.evaluate(() => { const d = window.skylite.flight.detail; return d.glowPoints.visible && d.towns.some((t) => t.mesh && t.mesh.visible); }));
  await page.screenshot({ path: path.join(out, '13-night-city.png') });
  await page.evaluate(() => window.skylite.flight.exit());
  await page.waitForSelector('.menu .tile', { timeout: 10000 });

  // ---- phase 5: hangar & paint shop, water ops, nav/autopilot, failures
  await page.tap('[data-a="hangar"]');
  await page.waitForSelector('.hangar canvas');
  await page.tap('.hitem[data-id="airliner"]');
  await sleep(1500);
  await page.tap('[data-p="2"]'); // "Midnight" scheme
  await page.fill('[data-t="registration"]', 'SL-TEST');
  await sleep(800);
  const liv = await page.evaluate(() => JSON.parse(localStorage.getItem('skylite.liveries') || '{}').airliner);
  check('hangar: livery saved per aircraft', liv && liv.registration === 'SL-TEST' && liv.finish === 'metallic', JSON.stringify(liv));
  await page.screenshot({ path: path.join(out, '14-hangar.png') });
  await page.tap('[data-a="fly"]');
  await page.waitForSelector('.ac.sel');
  check('hangar: "fly this" selects the aircraft', (await page.$eval('.ac.sel', (e) => e.dataset.ac)) === 'airliner');
  await page.evaluate(() => window.skylite.start({ aircraft: 'amphibian', airport: 'SKGI', runway: 0, end: 0, start: 'water', weather: 'clear', hours: 11, fuel: 0.5 }));
  await page.waitForFunction(() => window.skylite.flight?.ready, null, { timeout: 60000 });
  await sleep(3000);
  const wat = await page.evaluate(() => { const s = window.skylite.flight.sim; return { w: !!s.tel.onWater, p: s.tel.pitch, broken: s.parts.filter((p) => !p.attached).length }; });
  check('water start: amphibian floats', wat.w && wat.broken === 0, JSON.stringify(wat));
  check('water bomber buttons shown', await page.isVisible('.btn.scoopbtn >> nth=0'));
  await page.screenshot({ path: path.join(out, '15-water.png') });
  await page.evaluate(() => window.skylite.start({ aircraft: 'airliner', airport: 'SKLI', runway: 0, end: 0, start: 'final', weather: 'clear', hours: 11, fuel: 0.4 }));
  await page.waitForFunction(() => window.skylite.flight?.ready, null, { timeout: 60000 });
  await sleep(1500);
  await page.tap('.topbar button:has-text("▦")');
  await page.waitForSelector('.overlay.tablet .tmap');
  check('tablet map: ILS pre-tuned and receiving', await page.evaluate(() => { const o = window.skylite.flight.nav.out; return o.valid && o.kind === 'ILS'; }));
  await page.screenshot({ path: path.join(out, '16-tablet-map.png') });
  await page.tap('[data-tab="ap"]');
  await page.tap('[data-ap="app"]');
  await page.tap('[data-ap="spd"]');
  await sleep(4000);
  const apS = await page.evaluate(() => { const a = window.skylite.flight.ap; return { on: a.on, lat: a.lat, vert: a.vert, armed: a.appArmed }; });
  check('autopilot: APP couples to the ILS', apS.on && apS.lat === 'LOC', JSON.stringify(apS));
  await page.screenshot({ path: path.join(out, '17-autopilot.png') });
  await page.tap('[data-tab="fail"]');
  await page.check('[data-fail="engine1"]');
  await sleep(500);
  check('failures: engine 1 fails', await page.evaluate(() => { const e = window.skylite.flight.sim.engines[0]; return e.failed && !e.running; }));
  await page.tap('[data-a="clearfail"]');
  check('failures: repair all', await page.evaluate(() => !window.skylite.flight.sim.engines[0].failed));
  await page.screenshot({ path: path.join(out, '18-failures.png') });
  await page.tap('[data-a="close"]');
  await page.evaluate(() => window.skylite.flight.exit());
  await page.waitForSelector('.menu .tile', { timeout: 10000 });

  // ---- phase 6: flight school, challenges, career, daily, ATC, traffic, photo mode, logbook
  await page.tap('[data-a="school"]');
  check('flight school lists 12 lessons', (await page.$$('.mcard')).length === 12);
  await page.screenshot({ path: path.join(out, '19-school.png') });
  await page.tap('[data-m="school.landing"]');
  await page.waitForFunction(() => window.skylite.flight?.ready, null, { timeout: 60000 });
  await page.waitForSelector('.panel.brief', { timeout: 5000 });
  check('lesson briefing shown and paused', await page.evaluate(() => window.skylite.flight.paused));
  await page.screenshot({ path: path.join(out, '20-briefing.png') });
  await page.tap('.panel.brief [data-a="go"]');
  await sleep(1500);
  check('mission panel shows the objective', (await page.textContent('.mission .mo')).length > 3);
  // fly the approach with the stick centred: the trainer is trimmed on a 3° path; force a gentle touchdown by script
  const lres = await page.evaluate(async () => {
    const f = window.skylite.flight;
    return { status: f.mission.status, step: f.mission.idx, airborne: !f.sim.tel.onGround };
  });
  check('landing lesson running on final', lres.status === 'running' && lres.airborne, JSON.stringify(lres));
  // ATC radio tab and a clearance
  await page.locator('.topbar .btn', { hasText: '▦' }).dispatchEvent('pointerdown');
  await sleep(300);
  await page.tap('[data-tab="atc"]');
  await page.tap('[data-atc="final"]');
  await sleep(1500);
  check('ATC answers with a landing clearance', await page.evaluate(() => window.skylite.flight.atc.log.some((m) => m.from === 'atc' && /cleared to land|Landung frei/.test(m.text))));
  await page.screenshot({ path: path.join(out, '21-atc.png') });
  await page.tap('[data-a="close"]');
  check('AI traffic around the airfield', await page.evaluate(() => window.skylite.flight.traffic.contacts.length > 4));
  // photo mode
  await page.keyboard.press('KeyO');
  await sleep(600);
  check('photo mode hides the controls', await page.evaluate(() => getComputedStyle(document.querySelector('.controls .stick')).display === 'none'));
  await page.screenshot({ path: path.join(out, '22-photo.png') });
  await page.keyboard.press('KeyO');
  // force-complete the mission: result overlay with stars, saved progress
  await page.evaluate(() => { const f = window.skylite.flight; f.mission.idx = f.mission.steps.length; });
  await page.waitForSelector('.panel.result', { timeout: 6000 });
  check('mission result shows stars', (await page.$$('.panel.result .stars span.on')).length >= 1);
  check('progress saved', await page.evaluate(() => !!JSON.parse(localStorage.getItem('skylite.progress') || '{}')['school.landing']));
  await page.screenshot({ path: path.join(out, '23-result.png') });
  await page.tap('.panel.result [data-a="menu"]');
  await page.waitForSelector('.menu .tile', { timeout: 10000 });
  // career job board
  await page.tap('[data-a="career"]');
  check('career shows a job board', (await page.$$('[data-job]')).length > 0);
  await page.screenshot({ path: path.join(out, '24-career.png') });
  await page.tap('[data-job="0"]');
  await page.waitForFunction(() => window.skylite.flight?.ready, null, { timeout: 60000 });
  check('career job starts as a mission', await page.evaluate(() => window.skylite.flight.missionDef?.cat === 'job'));
  await page.evaluate(() => window.skylite.flight.exit());
  await page.waitForSelector('.menu .tile', { timeout: 10000 });
  // challenge: carrier with the tailhook button
  await page.tap('[data-a="challenges"]');
  await page.tap('[data-m="ch.carrier"]');
  await page.waitForFunction(() => window.skylite.flight?.ready, null, { timeout: 60000 });
  await page.tap('.panel.brief [data-a="go"]');
  check('tailhook button for the jet', await page.isVisible('.btn.hookbtn'));
  await page.locator('.btn.hookbtn').dispatchEvent('pointerdown');
  await page.locator('.btn.hookbtn').dispatchEvent('pointerup');
  await sleep(300);
  check('hook lowered completes the first step', await page.evaluate(() => window.skylite.flight.sim.controls.tailhook && window.skylite.flight.mission.idx === 1));
  await page.screenshot({ path: path.join(out, '25-carrier-challenge.png') });
  await page.evaluate(() => window.skylite.flight.exit());
  await page.waitForSelector('.menu .tile', { timeout: 10000 });
  await page.tap('[data-a="logbook"]');
  check('logbook and achievements page', (await page.$$('.ach .a')).length >= 20);
  await page.screenshot({ path: path.join(out, '26-logbook.png') });
  await page.tap('[data-a="back"]');
  await page.tap('[data-a="daily"]');
  check('daily challenge card', await page.isVisible('.card.daily [data-a="go"]'));
  await page.tap('[data-a="back"]');

  // ---- after phase 7: glider winch launch, mid-air collision with AI traffic
  await page.evaluate(() => window.skylite.start({ aircraft: 'glider', airport: 'SKMF', runway: 0, end: 0, start: 'runway', weather: 'clear', hours: 11, fuel: 1 }));
  await page.waitForFunction(() => window.skylite.flight?.ready, null, { timeout: 60000 });
  check('glider starts on the ground on the winch', await page.evaluate(() => window.skylite.flight.winch?.attached && window.skylite.flight.sim.tel.onGround));
  check('release button for the winch', await page.isVisible('.btn.hookbtn'));
  await page.waitForFunction(() => window.skylite.flight.sim.tel.gs > 15, null, { timeout: 30000 }).catch(() => {});
  await sleep(1500);
  const wl = await page.evaluate(() => ({ gs: window.skylite.flight.sim.tel.gs, T: window.skylite.flight.winch.tension, crashed: window.skylite.flight.crash.crashed }));
  check('winch accelerates the glider', wl.gs > 15 && wl.T > 0 && !wl.crashed, `gs=${wl.gs.toFixed(1)} T=${wl.T.toFixed(0)}`);
  await page.screenshot({ path: path.join(out, '27-winch.png') });
  await page.locator('.btn.hookbtn').dispatchEvent('pointerdown');
  await page.locator('.btn.hookbtn').dispatchEvent('pointerup');
  await sleep(300);
  check('release button drops the cable', await page.evaluate(() => !window.skylite.flight.winch.attached && window.skylite.flight.winch.reason === 'pilot'));
  await page.evaluate(() => window.skylite.flight.exit());
  await page.waitForSelector('.menu .tile', { timeout: 10000 });
  await page.evaluate(() => window.skylite.start({ aircraft: 'trainer', airport: 'SKLI', runway: 0, end: 0, start: 'air', weather: 'clear', hours: 12, fuel: 0.8 }));
  await page.waitForFunction(() => window.skylite.flight?.ready, null, { timeout: 60000 });
  await sleep(1000);
  await page.evaluate(() => {
    const f = window.skylite.flight, c = f.traffic.contacts.find((x) => x.leg === 'route');
    const v = Math.hypot(c.vx, c.vy, c.vz), dx = c.vx / v, dy = c.vy / v, dz = c.vz / v;
    f.sim.pos.set(c.x + dx * 40, c.y + dy * 40, c.z + dz * 40);
    f.sim.vel.set(-dx * 55, -dy * 55, -dz * 55);
  });
  await page.waitForFunction(() => window.skylite.flight.crash.dm.collision, null, { timeout: 5000 }).catch(() => {});
  const mid = await page.evaluate(() => ({ who: window.skylite.flight.crash.dm.collision, lost: window.skylite.flight.sim.parts.filter((p) => !p.attached).length, cause: window.skylite.flight.crash.dm.summary().cause }));
  check('mid-air collision with AI traffic', !!mid.who && mid.lost > 0 && mid.cause.startsWith('Mid-air'), `${mid.cause}, parts lost ${mid.lost}`);
  await sleep(1200);
  await page.screenshot({ path: path.join(out, '28-midair.png') });
  await page.evaluate(() => window.skylite.flight.rewind(10));
  await sleep(500);
  check('rewind undoes the collision', await page.evaluate(() => !window.skylite.flight.crash.dm.collision && window.skylite.flight.sim.parts.every((p) => p.attached)));
  await page.evaluate(() => window.skylite.flight.exit());
  await page.waitForSelector('.menu .tile', { timeout: 10000 });
} catch (e) {
  check('run completed', false, String(e));
  await page.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {});
}
const relevant = errors.filter((e) => !/favicon|Failed to load resource.*ERR_INTERNET_DISCONNECTED/.test(e));
check('no console errors', relevant.length === 0, relevant.slice(0, 5).join(' | '));
await browser.close();
stopServer();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots in test-results/`);
process.exit(failed.length ? 1 : 0);
