// Multitouch flight controls: virtual stick, throttle lever, rudder slider and buttons,
// plus keyboard, gamepad and optional tilt steering. Every control tracks its own
// pointer id, so several fingers work at once. Controls can be moved/resized and the
// layout mirrored for left-handed pilots.
import type { Settings } from '../core/settings';
import { saveSettings } from '../core/settings';
import { t, type TKey } from '../core/i18n';

export interface InputState {
  pitch: number; roll: number; yaw: number; throttle: number; brake: number;
  spoiler: number; trimRate: number;
}

export type InputAction = 'flapsUp' | 'flapsDown' | 'gear' | 'camera' | 'view' | 'pause' | 'hud' | 'engine' | 'parkBrake' | 'spoilerToggle' | 'recenter' | 'debug' | 'lights' | 'autopilot' | 'rewind' | 'tablet' | 'scoop' | 'drop' | 'hook' | 'photo';

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

export class TouchControls {
  state: InputState = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: 0, spoiler: 0, trimRate: 0 };
  onAction: (a: InputAction) => void = () => {};
  onLook: (dx: number, dy: number) => void = () => {};
  onZoom: (f: number) => void = () => {};
  root: HTMLDivElement;
  private stick!: HTMLDivElement; private knob!: HTMLDivElement;
  private thr!: HTMLDivElement; private thrLever!: HTMLDivElement; private thrLabel!: HTMLDivElement;
  private rud!: HTMLDivElement; private rudKnob!: HTMLDivElement;
  private stickRaw = { x: 0, y: 0 };
  private keys = new Set<string>();
  private lookPointers = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  private tiltRaw = { beta: 0, gamma: 0, ok: false };
  private editMode = false;
  labels = new Map<string, HTMLElement>();
  private brakeHeld = false;
  private trimHeld = 0;
  hidden = false;

  constructor(private parent: HTMLElement, private settings: Settings) {
    this.root = document.createElement('div');
    this.root.className = 'controls';
    parent.appendChild(this.root);
    this.build();
    this.bindKeyboard();
    this.bindLook();
    this.applyLayout();
  }

  private el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement = this.root, id?: string): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    e.className = cls;
    if (id) e.dataset.ctl = id;
    parent.appendChild(e);
    return e;
  }

  private build(): void {
    // stick
    this.stick = this.el('div', 'ctl stick', this.root, 'stick');
    this.knob = this.el('div', 'knob', this.stick);
    this.capture(this.stick, (x, y, r) => {
      const nx = clamp((x - r.left) / r.width * 2 - 1, -1, 1), ny = clamp((y - r.top) / r.height * 2 - 1, -1, 1);
      this.stickRaw.x = nx; this.stickRaw.y = ny;
    }, () => { this.stickRaw.x = 0; this.stickRaw.y = 0; });
    // throttle (stays where you leave it)
    this.thr = this.el('div', 'ctl throttle', this.root, 'throttle');
    this.thrLever = this.el('div', 'lever', this.thr);
    this.thrLabel = this.el('div', 'thr-label', this.thr);
    this.capture(this.thr, (_x, y, r) => { this.state.throttle = clamp(1 - (y - r.top - 20) / (r.height - 40), 0, 1); }, () => {});
    // rudder (springs back)
    this.rud = this.el('div', 'ctl rudder', this.root, 'rudder');
    this.rudKnob = this.el('div', 'rknob', this.rud);
    this.capture(this.rud, (x, _y, r) => { this.state.yaw = clamp((x - r.left) / r.width * 2 - 1, -1, 1); }, () => { this.state.yaw = 0; });
    // buttons
    const bar = this.el('div', 'ctl btnbar', this.root, 'buttons');
    const btn = (label: TKey | string, action: InputAction | null, cls = '', hold?: (down: boolean) => void) => {
      const b = this.el('button', 'btn ' + cls, bar);
      b.textContent = t(label as TKey);
      this.labels.set(String(action ?? label), b);
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        if (this.editMode) return;
        try { b.setPointerCapture(e.pointerId); } catch { /* synthetic or already released pointer */ }
        b.classList.add('down');
        if (hold) hold(true); else if (action) this.onAction(action);
      });
      const up = (e: PointerEvent) => { b.classList.remove('down'); if (hold) hold(false); e.stopPropagation(); };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      return b;
    };
    btn('brakes', null, 'wide', (d) => { this.brakeHeld = d; });
    btn('parkingBrake', 'parkBrake');
    btn('▲ ' + t('flaps'), 'flapsUp');
    btn('▼ ' + t('flaps'), 'flapsDown');
    btn('gear', 'gear');
    btn('spoilers', 'spoilerToggle');
    btn('▲ ' + t('trim'), null, '', (d) => { this.trimHeld = d ? 1 : 0; });
    btn('▼ ' + t('trim'), null, '', (d) => { this.trimHeld = d ? -1 : 0; });
    btn('engine', 'engine');
    for (const a of ['scoop', 'drop'] as const) { const b = btn(a, a, 'scoopbtn'); b.style.display = 'none'; }
    { const b = btn('tailhook', 'hook', 'hookbtn'); b.style.display = 'none'; }
    const top = this.el('div', 'ctl topbar', this.root, 'top');
    const tbtn = (label: string, action: InputAction) => {
      const b = this.el('button', 'btn small', top);
      b.textContent = label;
      this.labels.set(action, b);
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (!this.editMode) this.onAction(action); });
      return b;
    };
    tbtn('⏸', 'pause');
    tbtn('👁 1st/3rd', 'view');
    tbtn('🎥', 'camera');
    tbtn('HUD', 'hud');
    tbtn('AP', 'autopilot');
    tbtn('⟲ 10s', 'rewind');
    tbtn('▦', 'tablet');
  }

  /** Pointer capture helper: tracks a single finger per control. */
  private capture(e: HTMLElement, move: (x: number, y: number, r: DOMRect) => void, release: () => void): void {
    let id = -1;
    e.addEventListener('pointerdown', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      if (this.editMode) return;
      id = ev.pointerId;
      try { e.setPointerCapture(id); } catch { /* synthetic pointer */ }
      move(ev.clientX, ev.clientY, e.getBoundingClientRect());
      e.classList.add('active');
    });
    e.addEventListener('pointermove', (ev) => { if (ev.pointerId === id) { ev.preventDefault(); move(ev.clientX, ev.clientY, e.getBoundingClientRect()); } });
    const end = (ev: PointerEvent) => { if (ev.pointerId !== id) return; id = -1; release(); e.classList.remove('active'); };
    e.addEventListener('pointerup', end);
    e.addEventListener('pointercancel', end);
    e.addEventListener('lostpointercapture', end);
  }

  private bindLook(): void {
    const target = this.parent;
    target.addEventListener('pointerdown', (e) => {
      if (e.target !== target && !(e.target as HTMLElement).classList.contains('controls')) return;
      this.lookPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.lookPointers.size === 2) this.pinchDist = this.pinchDistance();
    });
    target.addEventListener('pointermove', (e) => {
      const p = this.lookPointers.get(e.pointerId);
      if (!p) return;
      if (this.lookPointers.size === 1) this.onLook((e.clientX - p.x) * 0.005, (e.clientY - p.y) * 0.005);
      p.x = e.clientX; p.y = e.clientY;
      if (this.lookPointers.size === 2) {
        const d = this.pinchDistance();
        if (this.pinchDist > 0 && d > 0) this.onZoom(d / this.pinchDist);
        this.pinchDist = d;
      }
    });
    const end = (e: PointerEvent) => { this.lookPointers.delete(e.pointerId); this.pinchDist = 0; };
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
    target.addEventListener('wheel', (e) => { this.onZoom(e.deltaY < 0 ? 1.08 : 1 / 1.08); }, { passive: true, signal: this.ac.signal });
  }

  private pinchDistance(): number {
    const p = [...this.lookPointers.values()];
    return p.length < 2 ? 0 : Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      this.keys.add(e.code);
      const map: Record<string, InputAction> = { KeyF: 'flapsDown', KeyR: 'flapsUp', KeyG: 'gear', KeyC: 'camera', KeyV: 'view', KeyP: 'pause', Escape: 'pause', KeyH: 'hud', KeyE: 'engine', KeyK: 'parkBrake', KeyS: 'spoilerToggle', Backquote: 'debug', KeyL: 'lights', KeyA: 'autopilot', Backspace: 'rewind', KeyT: 'tablet', KeyQ: 'scoop', KeyD: 'drop', KeyJ: 'hook', KeyO: 'photo' };
      if (map[e.code] && !e.repeat) this.onAction(map[e.code]);
    }, { signal: this.ac.signal });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code), { signal: this.ac.signal });
    window.addEventListener('blur', () => this.keys.clear(), { signal: this.ac.signal });
  }

  private ac = new AbortController();

  dispose(): void { this.ac.abort(); this.root.remove(); }

  /** Enable tilt steering (must be called from a user gesture on iOS). */
  async enableTilt(): Promise<boolean> {
    const DOE = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
    try {
      if (DOE?.requestPermission) { const r = await DOE.requestPermission(); if (r !== 'granted') return false; }
    } catch { return false; }
    window.addEventListener('deviceorientation', (e) => { this.tiltRaw.beta = e.beta ?? 0; this.tiltRaw.gamma = e.gamma ?? 0; this.tiltRaw.ok = true; }, { signal: this.ac.signal });
    return true;
  }

  calibrateTilt(): void {
    this.settings.tiltCalib = { beta: this.tiltRaw.beta, gamma: this.tiltRaw.gamma };
    saveSettings(this.settings);
  }

  private curve(x: number): number {
    const e = this.settings.stickExpo;
    const y = x * (1 - e) + x * x * x * e;
    return clamp(y * this.settings.stickSensitivity, -1, 1);
  }

  /** Poll keyboard/gamepad/tilt and merge with touch. Call once per frame. */
  update(dt: number): InputState {
    const s = this.state;
    let px = this.stickRaw.x, py = this.stickRaw.y;
    // keyboard
    const k = this.keys;
    if (k.has('ArrowLeft')) px = -1; if (k.has('ArrowRight')) px = 1;
    if (k.has('ArrowUp')) py = -1; if (k.has('ArrowDown')) py = 1;
    if (k.has('KeyZ') || k.has('Comma')) s.yaw = -1; else if (k.has('KeyX') || k.has('Period')) s.yaw = 1; else if (this.keyYawActive) s.yaw = 0;
    this.keyYawActive = k.has('KeyZ') || k.has('KeyX') || k.has('Comma') || k.has('Period');
    if (k.has('PageUp') || k.has('Equal')) s.throttle = clamp(s.throttle + dt * 0.5, 0, 1);
    if (k.has('PageDown') || k.has('Minus')) s.throttle = clamp(s.throttle - dt * 0.5, 0, 1);
    if (k.has('Home')) s.trimRate = 1; else if (k.has('End')) s.trimRate = -1;
    // gamepad
    const pads = navigator.getGamepads?.() ?? [];
    for (const gp of pads) {
      if (!gp) continue;
      const dz = (v: number) => (Math.abs(v) < 0.08 ? 0 : v);
      if (Math.abs(dz(gp.axes[0])) > 0 || Math.abs(dz(gp.axes[1])) > 0) { px = dz(gp.axes[0]); py = dz(gp.axes[1]); }
      if (gp.axes.length > 2 && dz(gp.axes[2])) s.yaw = dz(gp.axes[2]);
      if (gp.buttons[7]?.pressed) s.throttle = clamp(s.throttle + dt * 0.5 * gp.buttons[7].value, 0, 1);
      if (gp.buttons[6]?.pressed) s.throttle = clamp(s.throttle - dt * 0.5 * gp.buttons[6].value, 0, 1);
      if (gp.buttons[0]?.pressed) this.brakeHeld = true;
    }
    // tilt (landscape: device roll ↔ beta, pitch ↔ gamma)
    if (this.settings.tilt && this.tiltRaw.ok && this.stickRaw.x === 0 && this.stickRaw.y === 0) {
      const ang = (screen.orientation?.angle ?? 90) === 270 || (screen.orientation?.angle ?? 90) === -90 ? -1 : 1;
      px = clamp(((this.tiltRaw.beta - this.settings.tiltCalib.beta) * ang) / 25, -1, 1);
      py = clamp(((this.tiltRaw.gamma - this.settings.tiltCalib.gamma) * ang) / 25, -1, 1);
    }
    s.roll = this.curve(px);
    s.pitch = this.curve(py); // stick pulled back (down on screen) = pitch up
    s.brake = this.brakeHeld || k.has('Space') || k.has('KeyB') ? 1 : 0;
    s.trimRate = this.trimHeld || (k.has('Home') ? 1 : k.has('End') ? -1 : 0);
    // visuals
    this.knob.style.transform = `translate(${this.stickRaw.x * 38}%, ${this.stickRaw.y * 38}%)`;
    this.thrLever.style.bottom = `calc(${s.throttle * 100}% - ${s.throttle * 40}px)`;
    this.thrLabel.textContent = `${Math.round(s.throttle * 100)}%`;
    this.rudKnob.style.left = `${(s.yaw * 0.5 + 0.5) * 100}%`;
    return s;
  }
  private keyYawActive = false;

  setThrottle(v: number): void { this.state.throttle = clamp(v, 0, 1); }

  setVisible(v: boolean): void { this.hidden = !v; this.root.style.display = v ? '' : 'none'; }

  setLabel(action: string, text: string, on?: boolean): void {
    const b = this.labels.get(action);
    if (!b) return;
    if (text) b.textContent = text;
    if (on !== undefined) b.classList.toggle('on', on);
  }

  // ----------------------------------------------------------- layout
  applyLayout(): void {
    this.root.classList.toggle('lefty', this.settings.leftHanded);
    this.root.style.setProperty('--ctl-scale', String(this.settings.controlScale));
    for (const e of this.root.querySelectorAll<HTMLElement>('[data-ctl]')) {
      const l = this.settings.layout[e.dataset.ctl!];
      if (l) { e.style.left = `${l.x * 100}%`; e.style.top = `${l.y * 100}%`; e.style.right = 'auto'; e.style.bottom = 'auto'; e.style.transform = `scale(${l.s})`; e.style.transformOrigin = 'top left'; }
      else { e.style.left = ''; e.style.top = ''; e.style.right = ''; e.style.bottom = ''; e.style.transform = ''; }
    }
  }

  /** Drag controls to move them; pinch or use the +/− buttons to resize. */
  setEditMode(on: boolean): void {
    this.editMode = on;
    this.root.classList.toggle('editing', on);
    for (const e of this.root.querySelectorAll<HTMLElement>('[data-ctl]')) {
      if (on) {
        const handler = (ev: PointerEvent) => {
          if (!this.editMode) return;
          ev.preventDefault(); ev.stopPropagation();
          const r = e.getBoundingClientRect();
          const ox = ev.clientX - r.left, oy = ev.clientY - r.top;
          const id = e.dataset.ctl!;
          const cur = this.settings.layout[id] ?? { x: r.left / innerWidth, y: r.top / innerHeight, s: 1 };
          const mv = (m: PointerEvent) => {
            cur.x = clamp((m.clientX - ox) / innerWidth, 0, 0.95); cur.y = clamp((m.clientY - oy) / innerHeight, 0, 0.95);
            this.settings.layout[id] = cur;
            this.applyLayout();
          };
          const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); saveSettings(this.settings); };
          window.addEventListener('pointermove', mv);
          window.addEventListener('pointerup', up);
        };
        e.onpointerdown = handler;
        let sz = e.querySelector<HTMLElement>('.sizer');
        if (!sz) {
          sz = this.el('div', 'sizer', e);
          for (const [lbl, f] of [['−', 0.9], ['+', 1.1]] as const) {
            const b = this.el('button', 'btn small', sz);
            b.textContent = lbl;
            b.onpointerdown = (ev) => {
              ev.stopPropagation(); ev.preventDefault();
              const id = e.dataset.ctl!;
              const r = e.getBoundingClientRect();
              const cur = this.settings.layout[id] ?? { x: r.left / innerWidth, y: r.top / innerHeight, s: 1 };
              cur.s = clamp(cur.s * f, 0.6, 1.8);
              this.settings.layout[id] = cur;
              this.applyLayout();
              saveSettings(this.settings);
            };
          }
        }
      } else {
        e.onpointerdown = null;
        e.querySelector('.sizer')?.remove();
      }
    }
  }

  resetLayout(): void { this.settings.layout = {}; saveSettings(this.settings); this.applyLayout(); }

  /** water-bomber buttons are only shown for aircraft with a scooper */
  showScooper(on: boolean): void {
    for (const a of ['scoop', 'drop']) { const b = this.labels.get(a); if (b) b.style.display = on ? '' : 'none'; }
  }

  /** tailhook button (carrier-capable aircraft) */
  showHook(on: boolean): void { const b = this.labels.get('hook'); if (b) b.style.display = on ? '' : 'none'; }

  /** highlight a latched button */
  setLatched(action: string, on: boolean): void { this.labels.get(action)?.classList.toggle('on', on); }

}
