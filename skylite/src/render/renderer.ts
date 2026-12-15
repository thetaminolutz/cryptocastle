// WebGL2 renderer setup, dynamic resolution and context-loss handling.
import * as THREE from 'three';
import type { PresetValues } from '../core/settings';

export class RenderSystem {
  renderer: THREE.WebGLRenderer;
  scale = 1;                 // dynamic resolution factor (0.55 .. 1)
  basePixelRatio = 1.25;
  dynamic = true;
  contextLost = false;
  onLost: () => void = () => {};
  onRestored: () => void = () => {};
  private frameEma = 16.7;
  private cooldown = 0;
  maxFps = 60;
  private lastW = 0;
  private lastH = 0;

  constructor(public canvas: HTMLCanvasElement, antialias: boolean) {
    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias, powerPreference: 'high-performance', logarithmicDepthBuffer: true,
      alpha: false, stencil: false, preserveDrawingBuffer: false
    });
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.62;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.info.autoReset = true;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.contextLost = true; this.onLost(); });
    canvas.addEventListener('webglcontextrestored', () => { this.contextLost = false; this.resize(true); this.onRestored(); });
  }

  apply(pv: PresetValues, dynamic: boolean): void {
    this.basePixelRatio = Math.min(pv.pixelRatio, window.devicePixelRatio || 1);
    this.renderer.shadowMap.enabled = pv.shadows;
    this.maxFps = pv.maxFps;
    this.dynamic = dynamic;
    if (!dynamic) this.scale = 1;
    this.resize(true);
  }

  resize(force = false): boolean {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    if (!force && w === this.lastW && h === this.lastH) return false;
    this.lastW = w; this.lastH = h;
    this.renderer.setPixelRatio(this.basePixelRatio * this.scale);
    this.renderer.setSize(w, h, false);
    return true;
  }

  get aspect(): number { return (this.lastW || 1) / (this.lastH || 1); }

  /**
   * Feed the measured frame time; lowers resolution when frames run long and raises it
   * again when there is headroom. Hysteresis keeps it from oscillating.
   */
  frameTime(ms: number): void {
    this.frameEma += (Math.min(ms, 100) - this.frameEma) * 0.05;
    if (!this.dynamic) return;
    this.cooldown -= ms;
    if (this.cooldown > 0) return;
    const budget = 1000 / this.maxFps;
    let ns = this.scale;
    // frames are vsync-limited, so 'on budget' (≤ 5 % over) counts as headroom
    if (this.frameEma > budget * 1.2) ns = Math.max(0.55, this.scale - 0.08);
    else if (this.frameEma < budget * 1.05) ns = Math.min(1, this.scale + 0.04);
    if (ns !== this.scale) {
      this.cooldown = ns < this.scale ? 1500 : 3000;
      this.scale = ns;
      this.renderer.setPixelRatio(this.basePixelRatio * this.scale);
      this.renderer.setSize(this.lastW, this.lastH, false);
    }
  }

  get avgFrameMs(): number { return this.frameEma; }
}
