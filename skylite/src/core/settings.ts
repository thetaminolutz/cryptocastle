// Persistent user settings (localStorage: small, synchronous, survives updates).
export type Preset = 'low' | 'medium' | 'high' | 'ultra';
export type AssistLevel = 'easy' | 'realistic' | 'expert';

export interface Settings {
  preset: Preset;
  batterySaver: boolean;
  dynamicResolution: boolean;
  assist: AssistLevel;
  units: 'aviation' | 'metric';
  lang: 'en' | 'de';
  hud: 'full' | 'minimal' | 'off';
  colorblind: boolean;
  textScale: number;
  reducedShake: boolean;
  leftHanded: boolean;
  controlScale: number;
  stickExpo: number;      // 0 linear .. 1 strong curve
  stickSensitivity: number;
  tilt: boolean;
  tiltCalib: { beta: number; gamma: number };
  volume: number;
  atcVoice: boolean;
  showDebug: boolean;
  layout: Record<string, { x: number; y: number; s: number }>; // custom control positions (fractions of the screen)
}

export const DEFAULT_SETTINGS: Settings = {
  preset: 'medium', batterySaver: false, dynamicResolution: true, assist: 'easy', units: 'aviation', lang: 'en', hud: 'full',
  colorblind: false, textScale: 1, reducedShake: false, leftHanded: false, controlScale: 1, stickExpo: 0.35, stickSensitivity: 1,
  tilt: false, tiltCalib: { beta: 0, gamma: 0 }, volume: 0.8, atcVoice: true, showDebug: false, layout: {}
};

const KEY = 'skylite.settings.v1';

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch { /* corrupt → defaults */ }
  if (navigator.language?.toLowerCase().startsWith('de')) return { ...DEFAULT_SETTINGS, lang: 'de' };
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full: ignore */ }
}

export interface PresetValues { pixelRatio: number; shadows: boolean; shadowSize: number; trees: number; terrainCoarse: number; maxFps: number; antialias: boolean; landingLight: boolean; clouds: number }
export function presetValues(p: Preset, battery: boolean): PresetValues {
  const base: Record<Preset, PresetValues> = {
    low: { pixelRatio: 1, shadows: false, shadowSize: 1024, trees: 0.25, terrainCoarse: 1, maxFps: 60, antialias: false, landingLight: false, clouds: 0.4 },
    medium: { pixelRatio: 1.25, shadows: true, shadowSize: 1024, trees: 0.55, terrainCoarse: 0, maxFps: 60, antialias: false, landingLight: false, clouds: 0.7 },
    high: { pixelRatio: 1.6, shadows: true, shadowSize: 2048, trees: 0.85, terrainCoarse: 0, maxFps: 60, antialias: true, landingLight: true, clouds: 1 },
    ultra: { pixelRatio: 2, shadows: true, shadowSize: 4096, trees: 1, terrainCoarse: 0, maxFps: 60, antialias: true, landingLight: true, clouds: 1.3 }
  };
  const v = { ...base[p] };
  if (battery) { v.maxFps = 30; v.pixelRatio = Math.min(v.pixelRatio, 1.25); }
  return v;
}
