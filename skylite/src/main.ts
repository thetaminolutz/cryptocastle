// Skylite boot: settings, offline manager, renderer, menus and flight sessions.
import './style.css';
import { loadSettings, presetValues } from './core/settings';
import { setLang } from './core/i18n';
import { OfflineManager } from './offline/offline';
import { RenderSystem } from './render/renderer';
import { AudioEngine } from './audio/audio';
import { Menu } from './ui/menu';
import { FlightSession, type FlightConfig, type SavedFlight } from './game/flight';

const settings = loadSettings();
setLang(settings);
document.documentElement.lang = settings.lang;

// Block page zoom / scroll / selection gestures (iOS ignores user-scalable=no).
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', (e) => { if (!(e.target as HTMLElement).closest('.scroll, .menu, select, input')) e.preventDefault(); }, { passive: false });
let lastTouchEnd = 0;
document.addEventListener('touchend', (e) => { const now = Date.now(); if (now - lastTouchEnd < 300 && !(e.target as HTMLElement).closest('input, select, button')) e.preventDefault(); lastTouchEnd = now; }, { passive: false });
document.addEventListener('contextmenu', (e) => e.preventDefault());

const canvas = document.getElementById('view') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLDivElement;
const audio = new AudioEngine();
audio.volume = settings.volume;
// Web Audio may only start from a user gesture
const unlock = () => { audio.start(); };
document.addEventListener('pointerdown', unlock, { capture: true });

const offline = new OfflineManager();
let flight: FlightSession | null = null;
const pv = presetValues(settings.preset, settings.batterySaver);
const rs = new RenderSystem(canvas, pv.antialias);
rs.apply(pv, settings.dynamicResolution);
const host = {
  startFlight(cfg: FlightConfig, resume?: SavedFlight) {
    menu.hide();
    canvas.style.visibility = 'visible';
    flight?.dispose();
    flight = new FlightSession(cfg, rs, settings, audio, ui, resume);
    flight.onExit = () => { flight = null; canvas.style.visibility = 'hidden'; menu.show(); };
    flight.onStartFlight = (c) => host.startFlight(c);
    flight.onOpenSettings = () => {
      const f = flight;
      menu.root.style.display = '';
      menu.root.classList.add('over');
      menu.settingsScreen(() => { menu.root.classList.remove('over'); menu.hide(); f?.togglePause(true); });
    };
  },
  applySettings() {
    setLang(settings);
    document.documentElement.lang = settings.lang;
    audio.volume = settings.volume;
    rs.apply(presetValues(settings.preset, settings.batterySaver), settings.dynamicResolution);
    if (flight) {
      flight.assists.level = settings.assist;
      flight.atc.voice = settings.atcVoice;
      flight.touch.applyLayout();
      flight.hud.resize();
    }
  }
};
const menu = new Menu(ui, settings, offline, host);
// debug / test handle
(window as unknown as { skylite: unknown }).skylite = { get flight() { return flight; }, settings, offline, rs, start: (cfg: FlightConfig) => host.startFlight(cfg) };

canvas.style.visibility = 'hidden';
offline.init().then((reload) => {
  if (reload) { location.reload(); return; }
  menu.show();
}).catch((e) => { console.error(e); menu.show(); });
