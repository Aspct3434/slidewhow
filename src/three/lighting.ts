import { Color, DirectionalLight, HemisphereLight, Scene, Vector3 } from 'three';

export interface LightPreset {
  key: { pos: [number, number, number]; color: number; intensity: number };
  fill: { pos: [number, number, number]; color: number; intensity: number };
  hemi: { sky: number; ground: number; intensity: number };
  env: number;
}

export const LIGHT_PRESETS = {
  /** Neutral product studio: crisp key from upper left, cool fill. */
  studio: {
    key: { pos: [-1.6, 2.6, 1.4], color: 0xfff4e6, intensity: 3.2 },
    fill: { pos: [2.2, 1.2, -1.6], color: 0xdfe8ff, intensity: 0.9 },
    hemi: { sky: 0xf3f1eb, ground: 0x3a3a3a, intensity: 0.75 },
    env: 1,
  },
  /** Low warm sun grazing across the panel — high desert at 07:00. */
  dawn: {
    key: { pos: [2.8, 0.9, 1.2], color: 0xffc27a, intensity: 3.6 },
    fill: { pos: [-2, 1.6, -1.2], color: 0x8fa7d6, intensity: 0.6 },
    hemi: { sky: 0xffe0c2, ground: 0x2a2320, intensity: 0.55 },
    env: 0.55,
  },
  /** Cold, high-altitude sky: hard bluish key straight overhead. */
  alpine: {
    key: { pos: [0.6, 3.2, 0.8], color: 0xeaf3ff, intensity: 3.8 },
    fill: { pos: [-2.4, 1.2, 1.8], color: 0xb9d2ff, intensity: 1.1 },
    hemi: { sky: 0xdbe9ff, ground: 0x4a5566, intensity: 0.9 },
    env: 1.15,
  },
  /** Flat overcast: soft, low-contrast, slightly green-grey. */
  overcast: {
    key: { pos: [-0.8, 2.8, 1.8], color: 0xe6ebe9, intensity: 2.2 },
    fill: { pos: [1.6, 1.4, -1.4], color: 0xd8dedb, intensity: 1.4 },
    hemi: { sky: 0xe9ecea, ground: 0x545a58, intensity: 1.1 },
    env: 0.9,
  },
  /** Dark-section technical look: cool rim, restrained key. */
  technical: {
    key: { pos: [-1.2, 2.4, 1.6], color: 0xfff1dc, intensity: 2.6 },
    fill: { pos: [2.4, 1.0, -2.0], color: 0xa9bfe6, intensity: 1.3 },
    hemi: { sky: 0x6c7480, ground: 0x111214, intensity: 0.7 },
    env: 0.85,
  },
} satisfies Record<string, LightPreset>;

export type LightPresetName = keyof typeof LIGHT_PRESETS;

const clonePreset = (p: LightPreset): LightPreset => ({
  key: { ...p.key, pos: [...p.key.pos] },
  fill: { ...p.fill, pos: [...p.fill.pos] },
  hemi: { ...p.hemi },
  env: p.env,
});

const ca = new Color();
const cb = new Color();

/** Per-view damped light state that eases toward a named preset. */
export class LightBlend {
  readonly cur: LightPreset;
  private target: LightPreset;

  constructor(name: LightPresetName) {
    this.cur = clonePreset(LIGHT_PRESETS[name]);
    this.target = LIGHT_PRESETS[name];
  }

  setTarget(name: LightPresetName): void {
    this.target = LIGHT_PRESETS[name];
  }

  /** Move toward the target by factor k. Returns true while still moving. */
  step(k: number): boolean {
    const t = this.target;
    const c = this.cur;
    let moving = false;
    const num = (a: number, b: number): number => {
      const v = a + (b - a) * k;
      if (Math.abs(b - v) < 1e-3) return b;
      moving = true;
      return v;
    };
    const col = (a: number, b: number): number => {
      if (a === b) return b;
      ca.set(a);
      cb.set(b);
      ca.lerp(cb, k);
      const hex = ca.getHex();
      if (Math.abs(ca.r - cb.r) + Math.abs(ca.g - cb.g) + Math.abs(ca.b - cb.b) < 0.004) return b;
      moving = true;
      return hex;
    };
    for (let i = 0; i < 3; i++) {
      c.key.pos[i] = num(c.key.pos[i] ?? 0, t.key.pos[i] ?? 0);
      c.fill.pos[i] = num(c.fill.pos[i] ?? 0, t.fill.pos[i] ?? 0);
    }
    c.key.intensity = num(c.key.intensity, t.key.intensity);
    c.fill.intensity = num(c.fill.intensity, t.fill.intensity);
    c.hemi.intensity = num(c.hemi.intensity, t.hemi.intensity);
    c.env = num(c.env, t.env);
    c.key.color = col(c.key.color, t.key.color);
    c.fill.color = col(c.fill.color, t.fill.color);
    c.hemi.sky = col(c.hemi.sky, t.hemi.sky);
    c.hemi.ground = col(c.hemi.ground, t.hemi.ground);
    return moving;
  }
}

/** The scene's three lights; `apply` pushes a preset state into them before each view renders. */
export class LightRig {
  readonly key: DirectionalLight;
  readonly fill: DirectionalLight;
  readonly hemi: HemisphereLight;

  constructor(scene: Scene) {
    this.key = new DirectionalLight(0xffffff, 3);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    this.key.shadow.camera.near = 0.2;
    this.key.shadow.camera.far = 8;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.0008;
    this.key.shadow.radius = 3;
    this.fill = new DirectionalLight(0xffffff, 1);
    this.hemi = new HemisphereLight(0xffffff, 0x444444, 1);
    scene.add(this.key, this.key.target, this.fill, this.hemi);
  }

  apply(p: LightPreset): void {
    this.key.position.set(...p.key.pos);
    this.key.color.set(p.key.color);
    this.key.intensity = p.key.intensity;
    this.fill.position.set(...p.fill.pos);
    this.fill.color.set(p.fill.color);
    this.fill.intensity = p.fill.intensity;
    this.hemi.color.set(p.hemi.sky);
    this.hemi.groundColor.set(p.hemi.ground);
    this.hemi.intensity = p.hemi.intensity;
  }

  /** Aim the key light and size its shadow frustum to the subject. */
  aim(center: Vector3, radius: number): void {
    this.key.target.position.copy(center);
    this.key.target.updateMatrixWorld();
    // Keep the light direction but place it relative to the subject so shadows stay inside the frustum.
    this.key.position.add(center);
    const cam = this.key.shadow.camera;
    const r = Math.max(0.25, radius * 1.2);
    if (Math.abs(cam.right - r) > 0.01) {
      cam.left = -r;
      cam.right = r;
      cam.top = r;
      cam.bottom = -r;
      cam.updateProjectionMatrix();
    }
  }
}
