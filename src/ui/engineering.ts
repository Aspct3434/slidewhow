import type { Engine } from '../three/engine';
import type { SceneView, ViewStatePatch } from '../three/view';
import { mountAnnotations, type AnnotationSpec } from './annotations';
import { initTabs } from './tabs';

type Mode = 'layers' | 'dims' | 'module';
type DimsState = 'packed' | 'deployed';

const DIMS_TEXT: Record<DimsState, { w: string; d: string; h: string }> = {
  packed: { w: '280 mm', d: '220 mm', h: '38 mm · 15 layers + module' },
  deployed: { w: '1420 mm', d: '680 mm', h: '2 mm laminate · 10 mm at module' },
};

/**
 * Engineering section: three inspectable 3D presentations (layer stack with separation slider,
 * dimension lines on packed/deployed states, output-module close-up) with DOM annotations.
 */
export function initEngineering(): { attach(engine: Engine): void } {
  const root = document.getElementById('engineering')!;
  const sceneEl = document.getElementById('scene-eng')!;
  const explodeRange = root.querySelector<HTMLInputElement>('[data-explode-range]')!;
  const explodePct = root.querySelector<HTMLElement>('[data-explode-pct]')!;
  const note = root.querySelector<HTMLElement>('[data-eng-note]')!;
  const markersHost = sceneEl.querySelector<HTMLElement>('[data-markers]')!;
  const leadersHost = sceneEl.querySelector<SVGSVGElement>('[data-leaders]')!;
  const dimsButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-dims]')];

  let mode: Mode = 'layers';
  let dimsState: DimsState = 'packed';
  let explode = 0;
  let view: SceneView | null = null;
  let engineRef: Engine | null = null;
  let unmount: (() => void) | null = null;

  const callout = (panel: string, anno: string): HTMLElement | null =>
    root.querySelector<HTMLElement>(`[data-callouts="${panel}"] [data-anno="${anno}"]`);

  const stateFor = (m: Mode): ViewStatePatch => {
    switch (m) {
      case 'layers':
        return {
          subject: 'sample',
          explode,
          camera: { yaw: 36, pitch: 26, padding: 1.3, offset: [0, 0.02] },
          light: 'studio',
          props: { grid: false, dims: 'none', ghost: false, notebook: false },
          energy: { load: 0, usbc: false, xt60: false, over: false },
        };
      case 'dims':
        return {
          subject: 'product',
          deploy: dimsState === 'packed' ? 0 : 1,
          camera: dimsState === 'packed' ? { yaw: 34, pitch: 24, padding: 1.45 } : { yaw: 26, pitch: 40, padding: 1.16 },
          light: 'studio',
          props: { grid: true, dims: 'auto', ghost: false, notebook: false },
          energy: { load: 0, usbc: false, xt60: false, over: false },
        };
      case 'module':
        return {
          subject: 'product',
          deploy: 1,
          camera: { yaw: -70, pitch: 7, target: 'module', distance: 0.27, fov: 28 },
          light: 'studio',
          props: { grid: false, dims: 'none', ghost: false, notebook: false },
          energy: { load: 0.5, usbc: true, xt60: true, over: false },
        };
    }
  };

  const annotationsFor = (m: Mode): AnnotationSpec[] => {
    switch (m) {
      case 'layers':
        return [
          { anchor: 'sample:pv', glyph: '1', label: callout('layers', 'pv') },
          { anchor: 'sample:conductor', glyph: '2', label: callout('layers', 'conductor') },
          { anchor: 'sample:core', glyph: '3', label: callout('layers', 'core') },
          { anchor: 'sample:backing', glyph: '4', label: callout('layers', 'backing') },
        ];
      case 'dims':
        return [
          { anchor: 'dim:w', glyph: 'W', label: callout('dims', 'dim-w') },
          { anchor: 'dim:d', glyph: 'D', label: callout('dims', 'dim-d') },
          { anchor: 'dim:h', glyph: 'H', label: callout('dims', 'dim-h') },
        ];
      case 'module':
        return [
          { anchor: 'usbc', glyph: '1', label: callout('module', 'usbc') },
          { anchor: 'xt60', glyph: '2', label: callout('module', 'xt60') },
          { anchor: 'led', glyph: '3', label: callout('module', 'led') },
        ];
    }
  };

  const applyMode = (): void => {
    note.textContent = mode === 'layers' ? 'Section coupon · thickness ×3' : mode === 'dims' ? `${dimsState} · dimension lines in mm` : 'Output module · 72 × 46 × 8 mm';
    if (!view || !engineRef) return;
    view.setState(stateFor(mode));
    unmount?.();
    unmount = mountAnnotations(engineRef, view, markersHost, leadersHost, annotationsFor(mode));
  };

  initTabs(root.querySelector<HTMLElement>('[data-eng-tabs]')!, (id) => {
    mode = id as Mode;
    root.querySelectorAll<HTMLElement>('[data-eng-panel]').forEach((p) => (p.hidden = p.dataset.engPanel !== mode));
    applyMode();
  });

  explodeRange.addEventListener('input', () => {
    explode = Number(explodeRange.value) / 100;
    explodePct.textContent = explodeRange.value;
    explodeRange.setAttribute('aria-valuetext', `${explodeRange.value} percent`);
    explodeRange.style.setProperty('--fill', `${explodeRange.value}%`);
    view?.setState({ explode });
  });

  const renderDims = (): void => {
    const t = DIMS_TEXT[dimsState];
    root.querySelector('[data-dim-w]')!.textContent = t.w;
    root.querySelector('[data-dim-d]')!.textContent = t.d;
    root.querySelector('[data-dim-h]')!.textContent = t.h;
    dimsButtons.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.dims === dimsState)));
  };
  dimsButtons.forEach((b) =>
    b.addEventListener('click', () => {
      dimsState = b.dataset.dims as DimsState;
      renderDims();
      applyMode();
    }),
  );
  renderDims();

  const leaderQuery = matchMedia('(min-width: 1024px)');
  const syncLeaders = (): void => {
    if (view) {
      view.showLeaders = leaderQuery.matches;
      engineRef?.requestRender();
    }
  };
  leaderQuery.addEventListener('change', syncLeaders);

  return {
    attach(engine) {
      engineRef = engine;
      view = engine.createView(sceneEl, {
        label: 'engineering',
        state: stateFor(mode),
        orbit: { yaw: 45, pitchMin: 4, pitchMax: 72 },
        tilt: 0,
      });
      syncLeaders();
      applyMode();
    },
  };
}
