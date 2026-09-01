import { Box3, MathUtils, Object3D, PerspectiveCamera, Vector3 } from 'three';
import type { EnergyState } from './model/connector';
import { LightBlend, type LightPresetName } from './lighting';
import { dampFactor, easeInOutCubic, prefersReducedMotion } from './motion';

export interface CameraSpec {
  /** Yaw in degrees around +Y (0 looks from +Z toward the origin). */
  yaw: number;
  /** Pitch in degrees above the ground plane. */
  pitch: number;
  /** Explicit distance in metres; omit to auto-fit the subject. */
  distance?: number;
  /** Multiplier on the auto-fit distance (1 = tight). */
  padding?: number;
  /** Explicit look-at target (world coordinates or a named model anchor); omit to use the subject's bounds centre. */
  target?: [number, number, number] | string;
  /** Screen-space offset of the subject as a fraction of the view (x right, y up). */
  offset?: [number, number];
  fov?: number;
}

export type Subject = 'product' | 'sample';

export interface ViewProps {
  ghost: boolean;
  notebook: boolean;
  dims: 'none' | 'auto';
  grid: boolean;
}

export interface ViewState {
  deploy: number;
  explode: number;
  subject: Subject;
  camera: CameraSpec;
  light: LightPresetName;
  props: ViewProps;
  energy: EnergyState;
}

/** Partial state accepted by setState / view options: props and energy may be partial. */
export type ViewStatePatch = Partial<Omit<ViewState, 'props' | 'energy'>> & {
  props?: Partial<ViewProps>;
  energy?: Partial<EnergyState>;
};

export interface OrbitLimits {
  yaw: number;
  pitchMin: number;
  pitchMax: number;
}

export interface ViewOptions {
  state: ViewStatePatch;
  orbit?: OrbitLimits | false;
  /** Gentle idle sway when the pointer is not engaged (disabled under reduced motion). */
  idle?: boolean;
  /** Pointer-hover tilt amplitude in degrees (0 disables). */
  tilt?: number;
  /** Adds a slow drift of the key light for the hero. */
  label: string;
}

export interface Annotation {
  anchor: Object3D;
  marker: HTMLElement;
  label?: HTMLElement;
  leader?: SVGLineElement;
  /** Hide when the anchor faces away from the camera (dot of normal and view dir). */
  normal?: Vector3;
}

/** How long the hero keeps its idle sway alive after the last interaction or state change. */
const IDLE_SWAY_MS = 18000;

const DEFAULT_STATE: ViewState = {
  deploy: 1,
  explode: 0,
  subject: 'product',
  camera: { yaw: 28, pitch: 26, padding: 1.08 },
  light: 'studio',
  props: { ghost: false, notebook: false, dims: 'none', grid: false },
  energy: { load: 0, usbc: false, xt60: false, over: false },
};

interface DeployScript {
  from: number;
  to: number;
  start: number;
  duration: number;
  onDone?: () => void;
}

/**
 * One rendered region of the page. Holds a target state and a damped "current" state,
 * a constrained orbit, and the DOM annotations pinned to 3D anchors.
 */
export class SceneView {
  readonly el: HTMLElement;
  readonly camera = new PerspectiveCamera(32, 1, 0.02, 30);
  readonly annotations: Annotation[] = [];
  readonly label: string;
  readonly lights!: LightBlend;
  state: ViewState;
  visible = false;
  /** Called every rendered frame; UI can mirror values (e.g. slider following the intro). */
  onFrame: ((view: SceneView) => void) | null = null;
  /** Draw leader lines between labels and markers (UI turns this off in stacked layouts). */
  showLeaders = true;

  readonly current = {
    deploy: 1,
    explode: 0,
    yaw: 0,
    pitch: 0,
    distance: 1,
    target: new Vector3(),
    fov: 32,
    offset: [0, 0] as [number, number],
  };

  private readonly orbit: OrbitLimits | false;
  private readonly idle: boolean;
  private idleUntil = 0;
  private readonly tiltAmp: number;
  private orbitOffset = { yaw: 0, pitch: 0 };
  private orbitTarget = { yaw: 0, pitch: 0 };
  private tilt = { x: 0, y: 0 };
  private tiltTarget = { x: 0, y: 0 };
  private dragging = false;
  private pointerId = -1;
  private lastPointer = { x: 0, y: 0 };
  private script: DeployScript | null = null;
  private initialised = false;
  private readonly bounds = new Box3();
  private readonly tmp = new Vector3();
  private readonly tmpRight = new Vector3();
  private readonly tmpUp = new Vector3();
  private readonly tmpCorner = new Vector3();
  private readonly requestRender: () => void;
  private readonly onUserOrbit: () => void;
  private readonly resolveAnchor: (name: string, out: Vector3) => boolean;
  private readonly abort = new AbortController();
  rect = { left: 0, top: 0, width: 1, height: 1 };

  constructor(
    el: HTMLElement,
    opts: ViewOptions,
    requestRender: () => void,
    onUserOrbit: () => void,
    resolveAnchor: (name: string, out: Vector3) => boolean,
  ) {
    this.el = el;
    this.resolveAnchor = resolveAnchor;
    this.label = opts.label;
    this.state = structuredClone(DEFAULT_STATE);
    this.apply(opts.state);
    (this as { lights: LightBlend }).lights = new LightBlend(this.state.light);
    this.orbit = opts.orbit ?? false;
    this.idle = opts.idle ?? false;
    this.tiltAmp = opts.tilt ?? 0;
    // Any view-level change (state, input, script) also re-arms the idle sway window.
    this.requestRender = () => {
      this.idleUntil = performance.now() + IDLE_SWAY_MS;
      requestRender();
    };
    this.onUserOrbit = onUserOrbit;
    if (this.orbit) this.bindInput();
  }

  private apply(partial: ViewStatePatch): void {
    const s = this.state;
    if (partial.deploy !== undefined) s.deploy = partial.deploy;
    if (partial.explode !== undefined) s.explode = partial.explode;
    if (partial.subject) s.subject = partial.subject;
    if (partial.camera) s.camera = { ...partial.camera };
    if (partial.light) {
      s.light = partial.light;
      (this.lights as LightBlend | undefined)?.setTarget(partial.light);
    }
    if (partial.props) s.props = { ...s.props, ...partial.props };
    if (partial.energy) s.energy = { ...s.energy, ...partial.energy };
  }

  /** Update the target state. Camera/deploy changes are damped unless `immediate` (or reduced motion). */
  setState(partial: ViewStatePatch, immediate = false): void {
    this.apply(partial);
    this.script = null;
    if (partial.camera) {
      // A new authored camera resets the user's orbit offset so framing is predictable.
      this.orbitTarget = { yaw: 0, pitch: 0 };
    }
    if (immediate || prefersReducedMotion()) this.snap();
    this.requestRender();
  }

  setDeploy(t: number, immediate = false): void {
    this.script = null;
    this.state.deploy = MathUtils.clamp(t, 0, 1);
    if (immediate || prefersReducedMotion()) this.current.deploy = this.state.deploy;
    this.requestRender();
  }

  setEnergy(e: EnergyState): void {
    this.state.energy = { ...e };
    this.requestRender();
  }

  /** Scripted deployment (intro / replay). Skips to the end under reduced motion. */
  animateDeploy(to: number, duration: number, onDone?: () => void): void {
    if (prefersReducedMotion()) {
      this.setDeploy(to, true);
      onDone?.();
      return;
    }
    this.script = { from: this.current.deploy, to, start: performance.now(), duration, onDone };
    this.requestRender();
  }

  get scripted(): boolean {
    return this.script !== null;
  }

  cancelScript(): void {
    if (this.script) {
      this.state.deploy = this.current.deploy;
      this.script = null;
    }
  }

  snap(): void {
    const c = this.current;
    c.deploy = this.state.deploy;
    c.explode = this.state.explode;
    c.yaw = this.state.camera.yaw;
    c.pitch = this.state.camera.pitch;
    c.fov = this.state.camera.fov ?? 32;
    c.offset = [...(this.state.camera.offset ?? [0, 0])] as [number, number];
    this.orbitOffset = { ...this.orbitTarget };
    this.initialised = false; // distance/target re-fit next frame
  }

  resetOrbit(): void {
    this.orbitTarget = { yaw: 0, pitch: 0 };
    this.requestRender();
  }

  /**
   * Advance damped values by dt seconds. `subjectBounds` is the world bounds of the current subject.
   * Returns true when something is still in motion and another frame is needed.
   */
  step(dt: number, now: number, subjectBounds: Box3, aspect: number): boolean {
    const reduced = prefersReducedMotion();
    const c = this.current;
    const s = this.state;
    let moving = false;

    if (this.lights.step(reduced ? 1 : dampFactor(dt, 0.35))) moving = true;

    if (this.script) {
      const p = MathUtils.clamp((now - this.script.start) / this.script.duration, 0, 1);
      const v = this.script.from + (this.script.to - this.script.from) * easeInOutCubic(p);
      s.deploy = v;
      c.deploy = v;
      moving = true;
      if (p >= 1) {
        const done = this.script.onDone;
        this.script = null;
        done?.();
      }
    } else {
      const k = reduced ? 1 : dampFactor(dt, 0.14);
      c.deploy = approach(c.deploy, s.deploy, k, 1e-4);
      moving ||= c.deploy !== s.deploy;
    }
    const kE = reduced ? 1 : dampFactor(dt, 0.18);
    c.explode = approach(c.explode, s.explode, kE, 1e-4);
    moving ||= c.explode !== s.explode;

    // Orbit offsets and hover tilt.
    const kO = reduced ? 1 : dampFactor(dt, this.dragging ? 0.06 : 0.22);
    this.orbitOffset.yaw = approach(this.orbitOffset.yaw, this.orbitTarget.yaw, kO, 1e-3);
    this.orbitOffset.pitch = approach(this.orbitOffset.pitch, this.orbitTarget.pitch, kO, 1e-3);
    moving ||= this.orbitOffset.yaw !== this.orbitTarget.yaw || this.orbitOffset.pitch !== this.orbitTarget.pitch;
    const kT = reduced ? 1 : dampFactor(dt, 0.35);
    this.tilt.x = approach(this.tilt.x, this.tiltTarget.x, kT, 1e-3);
    this.tilt.y = approach(this.tilt.y, this.tiltTarget.y, kT, 1e-3);
    moving ||= this.tilt.x !== this.tiltTarget.x || this.tilt.y !== this.tiltTarget.y;

    let idleYaw = 0;
    let idlePitch = 0;
    // Idle sway is time-boxed so a settled hero stops rendering instead of looping forever.
    if (this.idle && !reduced && !this.dragging && now < this.idleUntil) {
      idleYaw = Math.sin(now * 0.00022) * 3.5;
      idlePitch = Math.sin(now * 0.00017 + 1.3) * 1.2;
      moving = true;
    }

    const targetYaw = s.camera.yaw + this.orbitOffset.yaw + this.tilt.x * this.tiltAmp + idleYaw;
    const targetPitch = MathUtils.clamp(
      s.camera.pitch + this.orbitOffset.pitch + this.tilt.y * this.tiltAmp * 0.6 + idlePitch,
      4,
      88,
    );
    const kC = reduced ? 1 : dampFactor(dt, 0.28);
    if (!this.initialised) {
      c.yaw = targetYaw;
      c.pitch = targetPitch;
    } else {
      c.yaw = approach(c.yaw, targetYaw, kC, 1e-3);
      c.pitch = approach(c.pitch, targetPitch, kC, 1e-3);
    }
    moving ||= c.yaw !== targetYaw || c.pitch !== targetPitch;

    const fovT = s.camera.fov ?? 32;
    c.fov = approach(c.fov, fovT, kC, 1e-3);
    moving ||= c.fov !== fovT;
    const off = s.camera.offset ?? [0, 0];
    c.offset[0] = approach(c.offset[0], off[0], kC, 1e-4);
    c.offset[1] = approach(c.offset[1], off[1], kC, 1e-4);
    moving ||= c.offset[0] !== off[0] || c.offset[1] !== off[1];

    // Target and distance: authored or auto-fit to the subject bounds.
    this.bounds.copy(subjectBounds);
    const center = this.tmp;
    if (Array.isArray(s.camera.target)) center.set(...s.camera.target);
    else if (typeof s.camera.target === 'string') {
      if (!this.resolveAnchor(s.camera.target, center)) this.bounds.getCenter(center);
    } else this.bounds.getCenter(center);

    const yawR = MathUtils.degToRad(c.yaw);
    const pitchR = MathUtils.degToRad(c.pitch);
    const dir = new Vector3(Math.sin(yawR) * Math.cos(pitchR), Math.sin(pitchR), Math.cos(yawR) * Math.cos(pitchR));
    const distT = s.camera.distance ?? this.fitDistance(dir, center, c.fov, aspect) * (s.camera.padding ?? 1.08);
    if (!this.initialised) {
      c.distance = distT;
      c.target.copy(center);
      this.initialised = true;
    } else {
      c.distance = approach(c.distance, distT, kC, 1e-4);
      moving ||= c.distance !== distT;
      const before = c.target.distanceToSquared(center);
      c.target.lerp(center, kC);
      if (before > 1e-8) moving = true;
    }

    // Compose camera. Screen-space offset shifts the target along camera right/up.
    this.camera.fov = c.fov;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(c.target).addScaledVector(dir, c.distance);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(c.target);
    const visibleH = 2 * c.distance * Math.tan(MathUtils.degToRad(c.fov / 2));
    const visibleW = visibleH * aspect;
    this.tmpRight.setFromMatrixColumn(this.camera.matrixWorld, 0);
    this.tmpUp.setFromMatrixColumn(this.camera.matrixWorld, 1);
    this.camera.position.addScaledVector(this.tmpRight, -c.offset[0] * visibleW).addScaledVector(this.tmpUp, -c.offset[1] * visibleH);
    this.camera.updateMatrixWorld();
    return moving;
  }

  /** Smallest distance along `dir` from `center` at which the whole box fits the frustum. */
  private fitDistance(dir: Vector3, center: Vector3, fov: number, aspect: number): number {
    const tanV = Math.tan(MathUtils.degToRad(fov / 2));
    const tanH = tanV * aspect;
    const up = new Vector3(0, 1, 0);
    const right = new Vector3().crossVectors(up, dir).normalize();
    const camUp = new Vector3().crossVectors(dir, right).normalize();
    let d = 0.05;
    const b = this.bounds;
    for (let i = 0; i < 8; i++) {
      this.tmpCorner.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).sub(center);
      const pz = this.tmpCorner.dot(dir);
      const px = Math.abs(this.tmpCorner.dot(right));
      const py = Math.abs(this.tmpCorner.dot(camUp));
      d = Math.max(d, pz + px / tanH, pz + py / tanV);
    }
    return d;
  }

  /** Project annotations into the view's CSS pixel space. */
  updateAnnotations(): void {
    const w = this.rect.width;
    const h = this.rect.height;
    const narrow = !this.showLeaders;
    for (const a of this.annotations) {
      a.anchor.getWorldPosition(this.tmp);
      const facing = a.normal ? this.tmpCorner.subVectors(this.camera.position, this.tmp).dot(a.normal) > 0 : true;
      this.tmp.project(this.camera);
      let shown = true;
      for (let o: Object3D | null = a.anchor; o && shown; o = o.parent) shown = o.visible;
      const behind = this.tmp.z > 1 || !facing || !shown;
      const px = ((this.tmp.x + 1) / 2) * w;
      const py = ((1 - this.tmp.y) / 2) * h;
      a.marker.hidden = behind;
      a.marker.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
      if (a.leader && a.label) {
        if (behind || narrow) {
          a.leader.setAttribute('visibility', 'hidden');
          continue;
        }
        a.leader.removeAttribute('visibility');
        const lr = a.label.getBoundingClientRect();
        const lx = lr.left - this.rect.left;
        const ly = lr.top - this.rect.top;
        const fromX = px < lx ? lx : px > lx + lr.width ? lx + lr.width : px;
        const fromY = ly + lr.height / 2;
        a.leader.setAttribute('x1', fromX.toFixed(1));
        a.leader.setAttribute('y1', fromY.toFixed(1));
        a.leader.setAttribute('x2', px.toFixed(1));
        a.leader.setAttribute('y2', py.toFixed(1));
      }
    }
  }

  private bindInput(): void {
    const el = this.el;
    const sig = this.abort.signal;
    el.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        if ((e.target as HTMLElement).closest('button, a, input, label, [data-no-orbit]')) return;
        this.dragging = true;
        this.pointerId = e.pointerId;
        this.lastPointer = { x: e.clientX, y: e.clientY };
        el.setPointerCapture(e.pointerId);
        el.dataset.dragging = 'true';
        this.requestRender();
      },
      { signal: sig },
    );
    el.addEventListener(
      'pointermove',
      (e) => {
        if (this.dragging && e.pointerId === this.pointerId) {
          const dx = e.clientX - this.lastPointer.x;
          const dy = e.clientY - this.lastPointer.y;
          this.lastPointer = { x: e.clientX, y: e.clientY };
          this.nudge(-dx * 0.35, dy * 0.25);
          this.onUserOrbit();
        } else if (this.tiltAmp > 0 && e.pointerType === 'mouse' && !prefersReducedMotion()) {
          const r = this.rect;
          this.tiltTarget.x = MathUtils.clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
          this.tiltTarget.y = MathUtils.clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1, 1);
          this.requestRender();
        }
      },
      { signal: sig },
    );
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.pointerId) return;
      this.dragging = false;
      this.pointerId = -1;
      delete el.dataset.dragging;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      this.requestRender();
    };
    el.addEventListener('pointerup', end, { signal: sig });
    el.addEventListener('pointercancel', end, { signal: sig });
    el.addEventListener(
      'pointerleave',
      () => {
        this.tiltTarget = { x: 0, y: 0 };
        this.requestRender();
      },
      { signal: sig },
    );
    el.addEventListener(
      'keydown',
      (e) => {
        if (e.target !== el) return;
        const stepYaw = 6;
        const stepPitch = 4;
        switch (e.key) {
          case 'ArrowLeft':
            this.nudge(-stepYaw, 0);
            break;
          case 'ArrowRight':
            this.nudge(stepYaw, 0);
            break;
          case 'ArrowUp':
            this.nudge(0, stepPitch);
            break;
          case 'ArrowDown':
            this.nudge(0, -stepPitch);
            break;
          case 'Home':
          case 'Escape':
            this.resetOrbit();
            break;
          default:
            return;
        }
        e.preventDefault();
        this.onUserOrbit();
      },
      { signal: sig },
    );
  }

  /** Orbit within the authored limits (degrees). */
  nudge(dYaw: number, dPitch: number): void {
    if (!this.orbit) return;
    const o = this.orbit;
    this.orbitTarget.yaw = MathUtils.clamp(this.orbitTarget.yaw + dYaw, -o.yaw, o.yaw);
    const basePitch = this.state.camera.pitch;
    this.orbitTarget.pitch = MathUtils.clamp(this.orbitTarget.pitch + dPitch, o.pitchMin - basePitch, o.pitchMax - basePitch);
    this.requestRender();
  }

  get orbitAngles(): { yaw: number; pitch: number } {
    return { yaw: this.orbitTarget.yaw, pitch: this.orbitTarget.pitch };
  }

  dispose(): void {
    this.abort.abort();
  }
}

function approach(current: number, target: number, k: number, eps: number): number {
  const v = current + (target - current) * k;
  return Math.abs(target - v) < eps ? target : v;
}
