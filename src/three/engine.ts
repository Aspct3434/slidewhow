import {
  ACESFilmicToneMapping,
  Box3,
  CanvasTexture,
  CircleGeometry,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PCFSoftShadowMap,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createMaterials, type MaterialSet } from './model/materials';
import { NomadGridModel } from './model/nomadGrid';
import { ConstructionSample } from './model/constructionSample';
import { DimensionLine, GhostPanel, Ground, Notebook, type Theme } from './model/props';
import { LightRig } from './lighting';
import { SceneView, type ViewOptions } from './view';
import { prefersReducedMotion } from './motion';

export interface EngineOptions {
  onFrameStats?: (ms: number) => void;
}

/**
 * A single WebGL context renders every 3D region on the page. The canvas is fixed and
 * transparent; each SceneView owns a DOM placeholder and is drawn through a scissor rect.
 * Rendering only happens when something changed and at least one view is on screen.
 */
export class Engine {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly model: NomadGridModel;
  readonly sample: ConstructionSample;
  readonly ground: Ground;
  readonly ghost: GhostPanel;
  readonly notebook: Notebook;
  readonly dims: { w: DimensionLine; d: DimensionLine; h: DimensionLine };
  readonly lights: LightRig;
  readonly views: SceneView[] = [];
  readonly mats: MaterialSet;
  readonly canvas: HTMLCanvasElement;
  private readonly pool: Mesh;
  private readonly poolMat: MeshBasicMaterial;
  private readonly poolTex: CanvasTexture;
  private dirty = true;
  private raf = 0;
  private lastTime = 0;
  private running = false;
  private hidden = document.visibilityState === 'hidden';
  private readonly observer: IntersectionObserver;
  private readonly bounds = new Box3();
  private readonly tmpV = new Vector3();
  private readonly tmpSize = new Vector3();
  private readonly slow: number[] = [];
  private dprCap = 1.75;
  private readonly abort = new AbortController();
  private frameStats: ((ms: number) => void) | undefined;
  private lastBg = '';

  constructor(opts: EngineOptions = {}) {
    this.frameStats = opts.onFrameStats;
    const canvas = document.createElement('canvas');
    canvas.className = 'gl-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    this.canvas = canvas;
    const renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
      premultipliedAlpha: true,
      stencil: false,
    });
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFSoftShadowMap;
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);
    this.renderer = renderer;

    // Compact procedural environment for the photovoltaic reflections; the PMREM is tiny.
    const pmrem = new PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.mats = createMaterials();
    this.model = new NomadGridModel(this.mats);
    this.sample = new ConstructionSample(this.mats);
    this.sample.visible = false;
    this.ground = new Ground();
    this.ghost = new GhostPanel();
    this.ghost.visible = false;
    this.notebook = new Notebook();
    this.notebook.visible = false;
    this.dims = { w: new DimensionLine(), d: new DimensionLine(), h: new DimensionLine() };
    Object.values(this.dims).forEach((d) => (d.visible = false));
    this.lights = new LightRig(this.scene);

    // Soft pool of page colour under the subject: hides geometry below y = 0 and blends into the section.
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx) {
      const g = ctx.createRadialGradient(64, 64, 20, 64, 64, 64);
      g.addColorStop(0, '#fff');
      g.addColorStop(0.55, '#fff');
      g.addColorStop(1, '#000');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    }
    this.poolTex = new CanvasTexture(c);
    this.poolMat = new MeshBasicMaterial({ color: 0xf3f1eb, alphaMap: this.poolTex, transparent: true, toneMapped: false, depthWrite: false });
    this.pool = new Mesh(new CircleGeometry(1, 48), this.poolMat);
    this.pool.rotation.x = -Math.PI / 2;
    this.pool.position.y = -0.0006;
    this.pool.renderOrder = -1;

    this.scene.add(this.model, this.sample, this.ground, this.pool, this.ghost, this.notebook, this.dims.w, this.dims.d, this.dims.h);

    document.body.prepend(canvas);
    this.resize();

    const sig = this.abort.signal;
    window.addEventListener('resize', () => this.resize(), { signal: sig });
    window.visualViewport?.addEventListener('resize', () => this.resize(), { signal: sig });
    window.addEventListener('scroll', () => this.requestRender(), { passive: true, signal: sig });
    document.addEventListener(
      'visibilitychange',
      () => {
        this.hidden = document.visibilityState === 'hidden';
        if (this.hidden) this.stop();
        else this.requestRender();
      },
      { signal: sig },
    );
    canvas.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault();
        this.stop();
        document.documentElement.dataset.gl = 'lost';
      },
      { signal: sig },
    );
    canvas.addEventListener('webglcontextrestored', () => this.requestRender(), { signal: sig });

    this.observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const view = this.views.find((v) => v.el === entry.target);
          if (view) view.visible = entry.isIntersecting;
        }
        this.requestRender();
      },
      { rootMargin: '48px' },
    );
  }

  createView(el: HTMLElement, opts: ViewOptions): SceneView {
    const view = new SceneView(
      el,
      opts,
      () => this.requestRender(),
      () => this.requestRender(),
      (name, out) => {
        const anchor = this.resolveAnchor(name);
        if (!anchor) return false;
        anchor.getWorldPosition(out);
        return true;
      },
    );
    view.snap();
    this.views.push(view);
    this.observer.observe(el);
    el.dataset.gl = 'ready';
    this.requestRender();
    return view;
  }

  /** Named anchors: model features ("usbc", "module", …) or sample layers ("sample:pv"). */
  resolveAnchor(name: string): Object3D | undefined {
    if (name.startsWith('sample:')) return this.sample.stack.find((l) => l.name === name.slice(7))?.anchor;
    if (name.startsWith('dim:')) {
      const key = name.slice(4) as 'w' | 'd' | 'h';
      return this.dims[key]?.labelAnchor;
    }
    return this.model.anchors[name];
  }

  requestRender(): void {
    this.dirty = true;
    if (!this.running && !this.hidden) this.start();
  }

  private start(): void {
    this.running = true;
    this.lastTime = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.requestRender();
  }

  private readonly frame = (now: number): void => {
    if (!this.running) return;
    const t0 = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    const anyVisible = this.views.some((v) => v.visible);
    if (!anyVisible) {
      this.stop();
      return;
    }
    const needsMore = this.render(dt, now);
    const ms = performance.now() - t0;
    this.frameStats?.(ms);
    this.adaptQuality(ms);
    if (needsMore || this.dirty) {
      this.dirty = false;
      this.raf = requestAnimationFrame(this.frame);
    } else {
      this.stop();
    }
  };

  /** Drop the pixel ratio if frames are consistently slow. */
  private adaptQuality(ms: number): void {
    if (this.dprCap <= 1) return;
    this.slow.push(ms);
    if (this.slow.length < 40) return;
    const avg = this.slow.reduce((a, b) => a + b, 0) / this.slow.length;
    this.slow.length = 0;
    if (avg > 26) {
      this.dprCap = 1;
      this.resize();
    }
  }

  private render(dt: number, now: number): boolean {
    const r = this.renderer;
    const W = window.innerWidth;
    const H = window.innerHeight;
    r.setScissorTest(false);
    r.setViewport(0, 0, W, H);
    r.clear(true, true, false);
    r.setScissorTest(true);
    let needsMore = false;
    const reduced = prefersReducedMotion();
    const time = now / 1000;

    for (const view of this.views) {
      if (!view.visible) continue;
      const rect = view.el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;
      if (rect.bottom < -48 || rect.top > H + 48) continue;
      view.rect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
      const s = view.state;

      // Pose the shared subjects for this view.
      const productVisible = s.subject === 'product';
      this.model.visible = productVisible;
      this.sample.visible = !productVisible;
      this.model.setDeploy(view.current.deploy);
      this.sample.setExplode(view.current.explode);
      const subject = productVisible ? this.model.body : this.sample;
      this.bounds.setFromObject(subject);
      if (productVisible) {
        this.model.setEnergy(s.energy, time, reduced);
        if (s.energy.load > 0 && !reduced) needsMore = true;
      }

      // Props.
      this.ghost.visible = s.props.ghost && productVisible;
      this.notebook.visible = s.props.notebook && productVisible;
      if (this.ghost.visible) this.ghost.position.set(0, 0.0175, -0.45);
      if (this.notebook.visible) this.notebook.position.set(0.33, 0, 0.03);
      this.ground.setGrid(s.props.grid);
      this.updateDims(s.props.dims === 'auto' && productVisible);

      const theme = (view.el.dataset.theme as Theme | undefined) ?? 'light';
      const bg = view.el.dataset.bg ?? '#f3f1eb';
      if (bg !== this.lastBg) {
        this.ground.setBackground(bg, theme);
        this.poolMat.color.set(bg);
        this.ghost.setColor(theme === 'dark' ? 0xf3f1eb : 0x17181a);
        Object.values(this.dims).forEach((d) => d.setColor(theme === 'dark' ? 0xf3f1eb : 0x17181a));
        this.lastBg = bg;
      }

      // Camera, per-view light blend, then render.
      if (view.step(dt, now, this.bounds, rect.width / rect.height)) needsMore = true;
      this.lights.apply(view.lights.cur);
      this.bounds.getCenter(this.tmpV);
      const radius = this.bounds.getSize(this.tmpSize).length() / 2;
      this.lights.aim(this.tmpV, radius);
      this.pool.position.x = this.tmpV.x;
      this.pool.position.z = this.tmpV.z;
      this.pool.scale.setScalar(Math.max(0.42, radius * 1.7));
      this.scene.environmentIntensity = view.lights.cur.env;
      const y = H - rect.bottom;
      r.setViewport(rect.left, y, rect.width, rect.height);
      r.setScissor(rect.left, y, rect.width, rect.height);
      r.render(this.scene, view.camera);
      view.updateAnnotations();
      view.onFrame?.(view);
    }
    return needsMore;
  }

  private updateDims(visible: boolean): void {
    const d = this.dims;
    d.w.visible = d.d.visible = d.h.visible = visible;
    if (!visible) return;
    const b = this.bounds;
    const off = 0.06;
    d.w.set(new Vector3(b.min.x, 0, b.max.z), new Vector3(b.max.x, 0, b.max.z), new Vector3(0, 0, off));
    d.d.set(new Vector3(b.max.x, 0, b.min.z), new Vector3(b.max.x, 0, b.max.z), new Vector3(off, 0, 0));
    d.h.set(new Vector3(b.min.x, 0, b.min.z), new Vector3(b.min.x, b.max.y, b.min.z), new Vector3(-off * 0.7, 0, -off * 0.7));
  }

  /** Current world bounds of the product (after the last frame). */
  getBounds(target: Box3): Box3 {
    return target.copy(this.bounds);
  }

  dispose(): void {
    this.stop();
    this.abort.abort();
    this.observer.disconnect();
    this.views.forEach((v) => v.dispose());
    this.model.dispose();
    this.sample.dispose();
    this.ground.dispose();
    this.ghost.dispose();
    this.notebook.dispose();
    Object.values(this.dims).forEach((d) => d.dispose());
    this.pool.geometry.dispose();
    this.poolMat.dispose();
    this.poolTex.dispose();
    this.mats.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}

/** Create the engine, rejecting when WebGL is unavailable so the page keeps its 2D fallback. */
export function createEngine(opts: EngineOptions = {}): Engine {
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl2') ?? probe.getContext('webgl');
  if (!gl) throw new Error('WebGL unavailable');
  return new Engine(opts);
}
