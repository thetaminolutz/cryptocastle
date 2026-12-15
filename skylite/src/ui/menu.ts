// Menus: main menu with the offline download card, free-flight setup and settings.
import { t, setLang, type TKey } from '../core/i18n';
import { saveSettings, type Settings } from '../core/settings';
import type { OfflineManager } from '../offline/offline';
import { AIRCRAFT_LIST } from '../aircraft';
import { AIRPORTS, runwayNames } from '../world/airports';
import type { FlightConfig, SavedFlight, Season, StartKind } from '../game/flight';
import { WEATHER_PRESETS, type WeatherParams } from '../world/weather';
import { CRASH_PRESETS, type CrashLabConfig, type CrashScenario, type CrashSurface } from '../game/crash';
import * as store from '../core/storage';
import { Hangar } from './hangar';
import { LESSONS, CHALLENGES, dailyChallenge, loadProgress, type MissionDef } from '../game/missions';
import { loadCareer, jobBoard, jobMission, setActiveJob, buyAircraft, ferry, rankOf, kindName, PRICES, suits } from '../game/career';
import { loadLog, logTotals, ACHIEVEMENTS, unlocked, loadStats } from '../game/logbook';
import { AIRCRAFT } from '../aircraft';
import { L } from '../core/i18n';


const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const mb = (b: number) => (b / 1048576).toFixed(1) + ' MB';
const starCount = (ms: MissionDef[]) => { const p = loadProgress(); return ms.reduce((a, m) => a + (p[m.id]?.stars ?? 0), 0); };
const starHtml = (n: number) => [1, 2, 3].map((i) => `<span class="${i <= n ? 'on' : ''}">★</span>`).join('');
const WX_KEYS: Record<string, TKey> = { clear: 'wClear', scattered: 'wScattered', overcast: 'wOvercast', rain: 'wRain', storm: 'wStorm', fog: 'wFog', snow: 'wSnow', crosswind: 'wCrosswind' };

export interface MenuHost {
  startFlight(cfg: FlightConfig, resume?: SavedFlight): void;
  applySettings(): void;
}

export class Menu {
  root: HTMLDivElement;
  private lastCfg: FlightConfig;
  private offUnsub: (() => void) | null = null;

  constructor(parent: HTMLElement, private settings: Settings, private offline: OfflineManager, private host: MenuHost) {
    this.root = document.createElement('div');
    this.root.className = 'menu';
    parent.appendChild(this.root);
    let saved: FlightConfig | null = null;
    try { saved = JSON.parse(localStorage.getItem('skylite.lastConfig') ?? 'null'); } catch { /* ignore */ }
    this.lastCfg = saved ?? { aircraft: 'trainer', airport: 'SKMF', runway: 0, end: 0, start: 'runway', weather: 'clear', hours: 11, fuel: 0.8 };
  }

  show(): void { this.root.style.display = ''; this.main(); }
  hide(): void { this.root.style.display = 'none'; this.offUnsub?.(); this.offUnsub = null; }

  private screen(html: string): void {
    this.offUnsub?.(); this.offUnsub = null;
    this.root.innerHTML = html;
    this.root.scrollTop = 0;
  }

  // ------------------------------------------------------------ main
  async main(): Promise<void> {
    const resume = await store.get<SavedFlight>('flight.last').catch(() => undefined);
    this.screen(`
      <div class="mhead"><div class="logo">✈︎</div><div><h1>${t('title')}</h1><div class="sub">${t('subtitle')}</div></div></div>
      <div class="mgrid">
        <div class="mcol">
          ${resume ? `<button class="tile primary" data-a="resume"><span>${t('resume')}</span><small>${esc(AIRCRAFT_LIST.find((a) => a.id === resume.cfg.aircraft)?.name ?? '')} · ${new Date(resume.savedAt).toLocaleString()}</small></button>` : ''}
          <button class="tile ${resume ? '' : 'primary'}" data-a="free"><span>${t('freeFlight')}</span><small>${AIRCRAFT_LIST.length} ${t('aircraft')} · ${AIRPORTS.filter((a) => !a.carrier).length} ${t('airport')}</small></button>
          <button class="tile" data-a="school"><span>${t('flightSchool')}</span><small>${t('schoolSub')} · ${starCount(LESSONS)}/${LESSONS.length * 3} ★</small></button>
          <button class="tile" data-a="challenges"><span>${t('challenges')}</span><small>${t('challengeSub')} · ${starCount(CHALLENGES)}/${CHALLENGES.length * 3} ★</small></button>
          <button class="tile" data-a="career"><span>${t('career')}</span><small>${t('careerSub')} · ${loadCareer().money.toLocaleString()} ₴</small></button>
          <button class="tile" data-a="daily"><span>${t('daily')}</span><small>${esc(L(dailyChallenge().title))}</small></button>
          <button class="tile" data-a="crashlab"><span>${t('crashLab')}</span><small>${t('scHardLanding')} · ${t('scCartwheel')} · ${t('scDitching')} …</small></button>
          <button class="tile" data-a="hangar"><span>${t('hangar')}</span><small>${t('hangarSub')}</small></button>
          <button class="tile" data-a="logbook"><span>${t('logbook')}</span><small>${t('logbookSub')} · ${Object.keys(unlocked()).length}/${ACHIEVEMENTS.length} 🏆</small></button>
          <button class="tile" data-a="settings"><span>${t('settings')}</span></button>
        </div>
        <div class="mcol"><div class="card offline" id="offcard"></div></div>
      </div>
      <div class="ver">${t('version')} ${__APP_VERSION__}</div>`);
    this.root.querySelector('[data-a="free"]')!.addEventListener('click', () => this.freeFlight());
    this.root.querySelector('[data-a="settings"]')!.addEventListener('click', () => this.settingsScreen());
    this.root.querySelector('[data-a="crashlab"]')!.addEventListener('click', () => this.crashLab());
    this.root.querySelector('[data-a="hangar"]')!.addEventListener('click', () => this.hangar());
    this.root.querySelector('[data-a="school"]')!.addEventListener('click', () => this.missionList('school'));
    this.root.querySelector('[data-a="challenges"]')!.addEventListener('click', () => this.missionList('challenge'));
    this.root.querySelector('[data-a="daily"]')!.addEventListener('click', () => this.daily());
    this.root.querySelector('[data-a="career"]')!.addEventListener('click', () => this.career());
    this.root.querySelector('[data-a="logbook"]')!.addEventListener('click', () => this.logbook());
    this.root.querySelector('[data-a="resume"]')?.addEventListener('click', () => { if (resume) this.host.startFlight(resume.cfg, resume); });
    for (const b of this.root.querySelectorAll('[data-soon]')) b.addEventListener('click', () => { b.classList.add('shake'); setTimeout(() => b.classList.remove('shake'), 400); });
    const card = this.root.querySelector<HTMLDivElement>('#offcard')!;
    const render = () => this.renderOffline(card);
    this.offline.listeners.add(render);
    this.offUnsub = () => this.offline.listeners.delete(render);
    render();
    this.offline.checkForUpdate();
  }

  private renderOffline(card: HTMLDivElement): void {
    const o = this.offline;
    let body = '';
    const bar = `<div class="bar"><div style="width:${(o.progress * 100).toFixed(1)}%"></div></div><div class="small">${mb(o.bytesDone)} / ${mb(o.bytesTotal)}</div>`;
    switch (o.status) {
      case 'dev': body = `<p>Development build — offline download is available in the deployed app.</p>`; break;
      case 'unsupported': body = `<p>This browser cannot store the app for offline use.</p>`; break;
      case 'checking': body = `<p>…</p>`; break;
      case 'missing':
        body = `${!o.standalone ? `<p class="hint">${t('offlineNotInstalled')}<br>${t('installHint')}</p>` : ''}
          <button class="primary" data-a="dl">${t('offlineDownload')}</button>`; break;
      case 'downloading': body = `<p>${t('offlineDownloading')}</p>${bar}`; break;
      case 'verifying': body = `<p>${t('offlineVerifying')}</p>${bar}`; break;
      case 'ready':
        body = `<p class="ok">✓ ${t('offlineReady')}</p>` +
          (o.updateReady ? `<p>${t('updateReady')}</p><button data-a="restart">${t('restartNow')}</button>` : ''); break;
      case 'failed': body = `<p class="err">${t('offlineFailed')}</p><p class="small">${esc(o.error)}</p><button class="primary" data-a="dl">${t('retry')}</button>`; break;
    }
    const persist = o.status === 'ready' ? `<p class="small">${o.persisted ? t('persisted') : t('notPersisted')}</p>` : '';
    card.innerHTML = `<h3>Offline</h3>${body}${persist}`;
    card.querySelector('[data-a="dl"]')?.addEventListener('click', () => this.offline.download(false));
    card.querySelector('[data-a="restart"]')?.addEventListener('click', () => location.reload());
  }

  // ------------------------------------------------------------ flight school & challenges
  missionList(cat: 'school' | 'challenge'): void {
    const list = cat === 'school' ? LESSONS : CHALLENGES;
    const p = loadProgress();
    this.screen(`
      <div class="mhead"><button class="back" data-a="back">‹ ${t('back')}</button><h2>${t(cat === 'school' ? 'flightSchool' : 'challenges')}</h2><span class="sp"></span><span class="pill">${starCount(list)} / ${list.length * 3} ★</span></div>
      <div class="mlist">${list.map((m, i) => `<button class="mcard ${p[m.id] ? 'done' : ''}" data-m="${m.id}">
        <div class="num">${cat === 'school' ? i + 1 : '◆'}</div>
        <div class="mtx"><b>${esc(L(m.title))}</b><small>${esc(L(m.brief))}</small>
        <small class="meta">${esc(AIRCRAFT[m.cfg.aircraft]?.name ?? '')} · ${esc(AIRPORTS.find((a) => a.id === m.cfg.airport)?.name ?? '')} · ${t(WX_KEYS[m.cfg.weather] ?? 'wClear')}</small></div>
        <div class="mst"><div class="stars">${starHtml(p[m.id]?.stars ?? 0)}</div>${p[m.id] ? `<small>${p[m.id].score}</small>` : ''}</div></button>`).join('')}</div>`);
    this.root.querySelector('[data-a="back"]')!.addEventListener('click', () => this.main());
    for (const b of this.root.querySelectorAll<HTMLElement>('[data-m]')) b.addEventListener('click', () => {
      const m = list.find((x) => x.id === b.dataset.m)!;
      this.host.startFlight({ ...m.cfg });
    });
  }

  daily(): void {
    const m = dailyChallenge();
    const p = loadProgress()[m.id];
    const st = loadStats();
    this.screen(`
      <div class="mhead"><button class="back" data-a="back">‹ ${t('back')}</button><h2>${t('daily')}</h2><span class="sp"></span><span class="pill">${new Date().toLocaleDateString()}</span></div>
      <div class="card daily"><h2>${esc(L(m.title))}</h2><p>${esc(L(m.brief))}</p>
        <p class="small">${esc(AIRCRAFT[m.cfg.aircraft].name)} · ${t(WX_KEYS[m.cfg.weather] ?? 'wClear')} · ${String(Math.floor(m.cfg.hours)).padStart(2, '0')}:${String(Math.round((m.cfg.hours % 1) * 60)).padStart(2, '0')}</p>
        ${p ? `<div class="stars big">${starHtml(p.stars)}</div><p>${t('best')}: <b>${p.score}</b></p>` : ''}
        <button class="primary big" data-a="go">${t('fly')}</button>
        <p class="small">${t('dailyDone')}: ${st.dailies.length}</p></div>`);
    this.root.querySelector('[data-a="back"]')!.addEventListener('click', () => this.main());
    this.root.querySelector('[data-a="go"]')!.addEventListener('click', () => this.host.startFlight({ ...m.cfg }));
  }

  // ------------------------------------------------------------ career
  career(): void {
    const c = loadCareer();
    const base = AIRPORTS.find((a) => a.id === c.base)!;
    const jobs = jobBoard(c);
    const forSale = Object.keys(PRICES).filter((id) => AIRCRAFT[id] && PRICES[id] > 0);
    this.screen(`
      <div class="mhead"><button class="back" data-a="back">‹ ${t('back')}</button><h2>${t('career')}</h2><span class="sp"></span>
        <span class="pill">${esc(L(rankOf(c)))}</span><span class="pill money">${c.money.toLocaleString()} ₴</span></div>
      <div class="ff career">
        <section><h3>${t('jobBoard')} — ${esc(base.name)} (${base.id})</h3>
          <div class="mlist">${jobs.length ? jobs.map((j, i) => `<button class="mcard" data-job="${i}"><div class="num">✈︎</div><div class="mtx"><b>${esc(kindName(j.kind))} → ${esc(AIRPORTS.find((a) => a.id === j.to)!.name)}</b>
            <small>${esc(AIRCRAFT[j.aircraft].name)} · ${Math.round(j.distKm)} km · ${t(WX_KEYS[j.weather] ?? 'wClear')}</small></div><div class="mst"><b>${j.pay.toLocaleString()} ₴</b></div></button>`).join('') : `<p>${t('noJobs')}</p>`}</div>
          <h3>${t('ferry')}</h3><div class="row"><select id="ferry">${AIRPORTS.filter((a) => !a.carrier && a.id !== c.base).map((a) => `<option value="${a.id}">${a.id} — ${esc(a.name)}</option>`).join('')}</select><button data-a="ferry">${t('ferry')}</button></div>
        </section>
        <section><h3>${t('fleet')}</h3>
          <div class="fleet">${forSale.concat(['trainer']).filter((v, i, a) => a.indexOf(v) === i).map((id) => {
            const own = c.owned.includes(id);
            return `<div class="fl ${own ? 'own' : ''}"><b>${esc(AIRCRAFT[id].name)}</b><small>${esc(AIRCRAFT[id].category)}${own && !suits(id, base) ? ' · ✗ ' + base.id : ''}</small>
              ${own ? `<span class="pill">${t('owned')}</span>` : `<button data-buy="${id}" ${c.money < PRICES[id] ? 'disabled' : ''}>${t('buy')} ${PRICES[id].toLocaleString()} ₴</button>`}</div>`;
          }).join('')}</div>
          <h3>${t('recent')}</h3><table class="log">${c.history.slice(0, 8).map((h) => `<tr><td>${h.from} → ${h.to}</td><td class="${h.ok ? 'ok' : 'err'}">${h.pay >= 0 ? '+' : ''}${h.pay.toLocaleString()} ₴</td></tr>`).join('')}</table>
          <p class="small">${t('jobsDone')}: ${c.jobsDone}</p>
        </section>
      </div>`);
    this.root.querySelector('[data-a="back"]')!.addEventListener('click', () => this.main());
    for (const b of this.root.querySelectorAll<HTMLElement>('[data-job]')) b.addEventListener('click', () => {
      const j = jobs[Number(b.dataset.job)];
      setActiveJob(j);
      this.host.startFlight({ ...jobMission(j).cfg });
    });
    for (const b of this.root.querySelectorAll<HTMLElement>('[data-buy]')) b.addEventListener('click', () => { if (buyAircraft(c, b.dataset.buy!)) this.career(); });
    this.root.querySelector('[data-a="ferry"]')!.addEventListener('click', () => {
      ferry(c, this.root.querySelector<HTMLSelectElement>('#ferry')!.value);
      this.career();
    });
  }

  // ------------------------------------------------------------ logbook & achievements
  logbook(): void {
    const log = loadLog(), tot = logTotals(log), u = unlocked();
    const ap = (id: string) => id || '—';
    const dur = (s: number) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
    this.screen(`
      <div class="mhead"><button class="back" data-a="back">‹ ${t('back')}</button><h2>${t('logbook')}</h2></div>
      <div class="totals"><div><b>${tot.flights}</b><small>${t('flights')}</small></div><div><b>${tot.hours.toFixed(1)}</b><small>${t('hoursT')}</small></div>
        <div><b>${tot.landings}</b><small>${t('landingsT')}</small></div><div><b>${Math.round(tot.km).toLocaleString()}</b><small>km</small></div><div><b>${loadStats().airports.length}</b><small>${t('airport')}</small></div></div>
      <h3>${t('achievements')} (${Object.keys(u).length}/${ACHIEVEMENTS.length})</h3>
      <div class="ach">${ACHIEVEMENTS.map((a) => `<div class="a ${u[a.id] ? 'on' : ''}"><span>${a.icon}</span><b>${esc(L(a.name))}</b><small>${esc(L(a.desc))}</small></div>`).join('')}</div>
      <h3>${t('flights')}</h3>
      ${log.length ? `<table class="log"><tr><th></th><th>${t('aircraft')}</th><th>${t('fromTo')}</th><th>⏱</th><th>km</th><th>ft</th><th>${t('landingsT')}</th><th>${t('resultT')}</th></tr>
        ${log.slice(0, 60).map((e) => `<tr><td>${new Date(e.at).toLocaleDateString()}</td><td>${esc(AIRCRAFT[e.aircraft]?.name ?? e.aircraft)}</td><td>${ap(e.from)} → ${ap(e.to)}</td><td>${dur(e.airTime)}</td><td>${e.distKm.toFixed(0)}</td>
          <td>${Math.round(e.maxAltFt).toLocaleString()}</td><td>${e.landings}${e.bestLandingFpm !== null ? ` (${Math.round(e.bestLandingFpm)} fpm)` : ''}</td>
          <td class="${e.result === 'crash' || e.result === 'missionFail' ? 'err' : 'ok'}">${e.result === 'crash' ? t('crashT') : e.mission ? esc(e.mission) : t('freeT')}</td></tr>`).join('')}</table>` : `<p>${t('noFlights')}</p>`}`);
    this.root.querySelector('[data-a="back"]')!.addEventListener('click', () => this.main());
  }

  // ------------------------------------------------------------ hangar
  hangar(): void {
    this.screen('');
    new Hangar(this.root, this.lastCfg.aircraft, (id) => {
      this.lastCfg = { ...this.lastCfg, aircraft: id };
      this.freeFlight();
    }, () => this.main());
  }

  // ------------------------------------------------------------ free flight
  freeFlight(): void {
    const c = { ...this.lastCfg };
    const airports = AIRPORTS;
    const opt = <T extends string | number>(v: T, label: string, cur: T) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;
    const weathers: [string, TKey][] = [['clear', 'wClear'], ['scattered', 'wScattered'], ['overcast', 'wOvercast'], ['rain', 'wRain'], ['storm', 'wStorm'], ['fog', 'wFog'], ['snow', 'wSnow'], ['crosswind', 'wCrosswind']];
    const times: [number, TKey][] = [[6.3, 'dawn'], [11, 'daytime'], [19.6, 'dusk'], [23, 'night']];
    const fuels: [number, TKey][] = [[1, 'fuelFull'], [0.5, 'fuelHalf'], [0.25, 'fuelQuarter']];
    const starts: [StartKind, TKey][] = [['runway', 'startRunway'], ['apron', 'startApron'], ['final', 'startFinal'], ['air', 'startAir'], ['water', 'startWater']];
    const seasons: Season[] = ['spring', 'summer', 'autumn', 'winter'];
    // weather fine-tuning sliders: [key, label, min, max, step, unit]
    const wxs: [keyof WeatherParams, TKey, number, number, number, string][] = [
      ['windDir', 'windDir', 0, 359, 1, '°'], ['windSpeed', 'windSpeed', 0, 45, 1, ' kt'], ['gusts', 'gusts', 0, 30, 1, ' kt'], ['turbulence', 'turbulence', 0, 1, 0.05, ''],
      ['clouds', 'clouds', 0, 1, 0.05, ''], ['cloudBase', 'cloudBase', 150, 3000, 50, ' m'], ['rain', 'rain', 0, 1, 0.05, ''], ['snow', 'snow', 0, 1, 0.05, ''],
      ['fog', 'fog', 0, 1, 0.05, ''], ['storm', 'storm', 0, 1, 0.05, ''], ['tempC', 'temperature', -25, 40, 1, ' °C']
    ];
    const wxVal = (k: keyof WeatherParams) => (c.wx?.[k] ?? (WEATHER_PRESETS[c.weather] ?? WEATHER_PRESETS.clear)[k]) as number;
    const fmt = (v: number, step: number, unit: string) => (step < 1 ? Math.round(v * 100) + '%' : Math.round(v) + unit);
    this.screen(`
      <div class="mhead"><button class="back" data-a="back">‹ ${t('back')}</button><h2>${t('freeFlight')}</h2></div>
      <div class="ff">
        <section><h3>${t('aircraft')}</h3><div class="acgrid">
          ${AIRCRAFT_LIST.map((a) => `<button class="ac ${a.id === c.aircraft ? 'sel' : ''}" data-ac="${a.id}"><b>${esc(a.name)}</b><small>${esc(a.category)}</small><small>${esc(a.description)}</small></button>`).join('')}
        </div></section>
        <section class="opts">
          <label>${t('airport')}<select id="ap">${airports.map((a) => opt(a.id, `${a.id} — ${a.name}`, c.airport)).join('')}</select></label>
          <label>${t('runway')}<select id="rw"></select></label>
          <label>${t('start')}<select id="st">${starts.map(([v, k]) => opt(v, t(k), c.start)).join('')}</select></label>
          <label>${t('weather')}<select id="wx">${weathers.map(([v, k]) => opt(v, t(k), c.weather)).join('')}</select></label>
          <label>${t('season')}<select id="se">${seasons.map((v) => opt(v, t(v), c.season ?? 'summer')).join('')}</select></label>
          <details class="wxd"><summary>${t('wxDetails')}</summary>
            ${wxs.map(([k, l, mn, mx, st, u]) => `<label>${t(l)} <span data-wv="${k}">${fmt(wxVal(k), st, u)}</span><input type="range" data-wx="${k}" min="${mn}" max="${mx}" step="${st}" value="${wxVal(k)}"></label>`).join('')}
          </details>
          <label>${t('time')}<select id="tm">${times.map(([v, k]) => opt(v, t(k), c.hours)).join('')}</select></label>
          <label>${t('fuel')}<select id="fu">${fuels.map(([v, k]) => opt(v, t(k), c.fuel)).join('')}</select></label>
          <button class="primary big" data-a="fly">${t('fly')}</button>
        </section>
      </div>`);
    const $ = <E extends HTMLElement>(s: string) => this.root.querySelector<E>(s)!;
    const fillRunways = () => {
      const ap = AIRPORTS.find((a) => a.id === c.airport) ?? airports[0];
      const items: string[] = [];
      ap.runways.forEach((_, i) => { const [a, b] = runwayNames(ap, i); items.push(opt(`${i}:0`, a, `${c.runway}:${c.end}`), opt(`${i}:1`, b, `${c.runway}:${c.end}`)); });
      $<HTMLSelectElement>('#rw').innerHTML = items.join('');
      if (c.runway >= ap.runways.length) { c.runway = 0; c.end = 0; }
    };
    fillRunways();
    $('[data-a="back"]').addEventListener('click', () => this.main());
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-ac]')) b.addEventListener('click', () => {
      c.aircraft = b.dataset.ac!;
      for (const x of this.root.querySelectorAll('[data-ac]')) x.classList.toggle('sel', x === b);
    });
    $<HTMLSelectElement>('#ap').addEventListener('change', (e) => { c.airport = (e.target as HTMLSelectElement).value; c.runway = 0; c.end = 0; fillRunways(); });
    $<HTMLSelectElement>('#rw').addEventListener('change', (e) => { const [r, en] = (e.target as HTMLSelectElement).value.split(':').map(Number); c.runway = r; c.end = en as 0 | 1; });
    $<HTMLSelectElement>('#st').addEventListener('change', (e) => { c.start = (e.target as HTMLSelectElement).value as StartKind; });
    const syncWx = () => {
      for (const [k, , , , st, u] of wxs) {
        const v = wxVal(k);
        this.root.querySelector<HTMLInputElement>(`[data-wx="${k}"]`)!.value = String(v);
        this.root.querySelector(`[data-wv="${k}"]`)!.textContent = fmt(v, st, u);
      }
    };
    $<HTMLSelectElement>('#wx').addEventListener('change', (e) => { c.weather = (e.target as HTMLSelectElement).value; c.wx = undefined; syncWx(); });
    $<HTMLSelectElement>('#se').addEventListener('change', (e) => { c.season = (e.target as HTMLSelectElement).value as Season; });
    for (const inp of this.root.querySelectorAll<HTMLInputElement>('[data-wx]')) inp.addEventListener('input', () => {
      c.wx = { ...(c.wx ?? {}), [inp.dataset.wx!]: Number(inp.value) };
      syncWx();
    });
    $<HTMLSelectElement>('#tm').addEventListener('change', (e) => { c.hours = Number((e.target as HTMLSelectElement).value); });
    $<HTMLSelectElement>('#fu').addEventListener('change', (e) => { c.fuel = Number((e.target as HTMLSelectElement).value); });
    $('[data-a="fly"]').addEventListener('click', () => {
      this.lastCfg = c;
      try { localStorage.setItem('skylite.lastConfig', JSON.stringify(c)); } catch { /* ignore */ }
      this.host.startFlight(c);
    });
  }

  // ------------------------------------------------------------ crash lab
  crashLab(): void {
    const sc: [CrashScenario, TKey][] = [['hardLanding', 'scHardLanding'], ['belly', 'scBelly'], ['wingStrike', 'scWingStrike'], ['noseDive', 'scNoseDive'],
      ['cartwheel', 'scCartwheel'], ['ditching', 'scDitching'], ['breakup', 'scBreakup'], ['cfit', 'scCfit']];
    const sf: [CrashSurface, TKey][] = [['asphalt', 'sfAsphalt'], ['grass', 'sfGrass'], ['water', 'sfWater'], ['snow', 'sfSnow'], ['mountain', 'sfMountain']];
    let cl: CrashLabConfig = { scenario: 'hardLanding', ...CRASH_PRESETS.hardLanding };
    let aircraft = AIRCRAFT_LIST[0].id;
    this.screen(`
      <div class="mhead"><button class="back" data-a="back">‹ ${t('back')}</button><h2>${t('crashLab')}</h2></div>
      <p class="small">${t('crashLabHint')}</p>
      <div class="ff">
        <section><h3>${t('scenario')}</h3><div class="acgrid">${sc.map(([v, k]) => `<button class="ac" data-sc="${v}"><b>${t(k)}</b></button>`).join('')}</div></section>
        <section class="opts">
          <label>${t('aircraft')}<select id="cac">${AIRCRAFT_LIST.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label>
          <label>${t('surfaceW')}<select id="csf">${sf.map(([v, k]) => `<option value="${v}">${t(k)}</option>`).join('')}</select></label>
          <label>${t('speedW')} <span id="vsp"></span><input type="range" id="csp" min="30" max="260" step="5"></label>
          <label>${t('impactAngle')} <span id="van"></span><input type="range" id="can" min="0" max="80" step="1"></label>
          <label>${t('bankAngleW')} <span id="vbk"></span><input type="range" id="cbk" min="0" max="90" step="5"></label>
          <button class="primary big" data-a="go">${t('crash')}</button>
        </section>
      </div>`);
    const $ = <E extends HTMLElement>(q: string) => this.root.querySelector<E>(q)!;
    const sync = () => {
      for (const b of this.root.querySelectorAll<HTMLElement>('[data-sc]')) b.classList.toggle('sel', b.dataset.sc === cl.scenario);
      $<HTMLSelectElement>('#csf').value = cl.surface;
      $<HTMLInputElement>('#csp').value = String(cl.speed); $('#vsp').textContent = `${cl.speed} kt`;
      $<HTMLInputElement>('#can').value = String(cl.angle); $('#van').textContent = `${cl.angle}°`;
      $<HTMLInputElement>('#cbk').value = String(cl.bank); $('#vbk').textContent = `${cl.bank}°`;
    };
    sync();
    $('[data-a="back"]').addEventListener('click', () => this.main());
    for (const b of this.root.querySelectorAll<HTMLElement>('[data-sc]')) b.addEventListener('click', () => { const k = b.dataset.sc as CrashScenario; cl = { scenario: k, ...CRASH_PRESETS[k] }; sync(); });
    $<HTMLSelectElement>('#cac').addEventListener('change', (e) => { aircraft = (e.target as HTMLSelectElement).value; });
    $<HTMLSelectElement>('#csf').addEventListener('change', (e) => { cl.surface = (e.target as HTMLSelectElement).value as CrashSurface; });
    $<HTMLInputElement>('#csp').addEventListener('input', (e) => { cl.speed = Number((e.target as HTMLInputElement).value); sync(); });
    $<HTMLInputElement>('#can').addEventListener('input', (e) => { cl.angle = Number((e.target as HTMLInputElement).value); sync(); });
    $<HTMLInputElement>('#cbk').addEventListener('input', (e) => { cl.bank = Number((e.target as HTMLInputElement).value); sync(); });
    $('[data-a="go"]').addEventListener('click', () => {
      this.host.startFlight({ aircraft, airport: 'SKLI', runway: 0, end: 0, start: 'air', weather: 'clear', hours: 13, fuel: 0.6, crashLab: { ...cl } });
    });
  }

  // ------------------------------------------------------------ settings
  settingsScreen(onBack?: () => void): void {
    const s = this.settings;
    const sel = (key: keyof Settings, opts: [string, string][]) =>
      `<select data-k="${key}">${opts.map(([v, l]) => `<option value="${v}" ${String(s[key]) === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    const chk = (key: keyof Settings) => `<input type="checkbox" data-k="${key}" ${s[key] ? 'checked' : ''}>`;
    const rng = (key: keyof Settings, min: number, max: number, step: number) => `<input type="range" data-k="${key}" min="${min}" max="${max}" step="${step}" value="${s[key]}">`;
    this.screen(`
      <div class="mhead"><button class="back" data-a="back">‹ ${t('back')}</button><h2>${t('settings')}</h2></div>
      <div class="settings">
        <section><h3>${t('graphicsTitle')}</h3>
          <label>${t('preset')} ${sel('preset', [['low', t('low')], ['medium', t('medium')], ['high', t('high')], ['ultra', t('ultra')]])}</label>
          <label>${t('battery')} ${chk('batterySaver')}</label>
          <label>Dynamic resolution ${chk('dynamicResolution')}</label>
          <label>${t('debug')} ${chk('showDebug')}</label>
        </section>
        <section><h3>${t('controlsTitle')}</h3>
          <label>${t('assists')} ${sel('assist', [['easy', t('easy')], ['realistic', t('realistic')], ['expert', t('expert')]])}</label>
          <label>${t('sensitivity')} ${rng('stickSensitivity', 0.5, 1.5, 0.05)}</label>
          <label>${t('curve')} ${rng('stickExpo', 0, 0.9, 0.05)}</label>
          <label>${t('leftHanded')} ${chk('leftHanded')}</label>
          <label>Control size ${rng('controlScale', 0.7, 1.4, 0.05)}</label>
          <label>${t('tilt')} ${chk('tilt')}</label>
          <p class="small">${t('layoutEdit')}: ⏸ → ${t('layoutEdit')}</p>
        </section>
        <section><h3>${t('displayTitle')}</h3>
          <label>${t('language')} ${sel('lang', [['en', 'English'], ['de', 'Deutsch']])}</label>
          <label>${t('units')} ${sel('units', [['aviation', t('aviation')], ['metric', t('metric')]])}</label>
          <label>${t('hud')} ${sel('hud', [['full', t('full')], ['minimal', t('minimal')], ['off', t('off')]])}</label>
          <label>${t('colorblind')} ${chk('colorblind')}</label>
          <label>${t('textSize')} ${rng('textScale', 0.8, 1.6, 0.05)}</label>
          <label>${t('reducedShake')} ${chk('reducedShake')}</label>
          <label>${t('volume')} ${rng('volume', 0, 1, 0.05)}</label>
          <label>${t('atcVoiceT')} ${chk('atcVoice')}</label>
        </section>
        <section><h3>${t('dataTitle')}</h3>
          <button data-a="export">${t('exportSave')}</button>
          <label class="file">${t('importSave')}<input type="file" accept="application/json,.json" data-a="import"></label>
          <p class="small" id="dmsg"></p>
        </section>
      </div>`);
    const $ = <E extends HTMLElement>(q: string) => this.root.querySelector<E>(q)!;
    $('[data-a="back"]').addEventListener('click', () => (onBack ? onBack() : this.main()));
    for (const el of this.root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-k]')) {
      el.addEventListener('change', async () => {
        const k = el.dataset.k as keyof Settings;
        const rec = s as unknown as Record<string, unknown>;
        if (el instanceof HTMLInputElement && el.type === 'checkbox') rec[k] = el.checked;
        else if (el instanceof HTMLInputElement && el.type === 'range') rec[k] = Number(el.value);
        else rec[k] = el.value;
        if (k === 'tilt' && s.tilt) {
          const DOE = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
          try { if (DOE?.requestPermission && (await DOE.requestPermission()) !== 'granted') { s.tilt = false; (el as HTMLInputElement).checked = false; } } catch { s.tilt = false; (el as HTMLInputElement).checked = false; }
        }
        saveSettings(s);
        if (k === 'lang') { setLang(s); this.settingsScreen(onBack); }
        this.host.applySettings();
      });
    }
    $('[data-a="export"]').addEventListener('click', () => store.exportSave());
    $<HTMLInputElement>('[data-a="import"]').addEventListener('change', async (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (!f) return;
      try { const n = await store.importSave(f); $('#dmsg').textContent = `${t('imported')}: ${n}`; } catch (err) { $('#dmsg').textContent = String(err); }
    });
  }
}
