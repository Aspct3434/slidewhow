import type { Engine } from '../three/engine';
import type { SceneView, ViewStatePatch } from '../three/view';
import { initTabs } from './tabs';

interface Scenario {
  id: string;
  hudLight: string;
  hudState: string;
  state: ViewStatePatch;
}

/** Each scenario re-lights and re-configures the same product rather than building a new environment. */
const SCENARIOS: Scenario[] = [
  {
    id: 'film',
    hudLight: '07:10 · Low sun · 14 °C · 2,400 m',
    hudState: 'Deployed flat · XT60 + USB-C · 75 % load',
    state: {
      deploy: 1,
      camera: { yaw: 32, pitch: 14, padding: 1.08, offset: [0, -0.05] },
      light: 'dawn',
      props: { grid: true, dims: 'none', ghost: false, notebook: false },
      energy: { load: 0.75, usbc: true, xt60: true, over: false },
    },
  },
  {
    id: 'photo',
    hudLight: '16:40 · Mixed cloud · 6 °C · Sea level',
    hudState: 'Strip · 5 panels open · USB-C · 25 % load',
    state: {
      deploy: 0.5,
      camera: { yaw: -34, pitch: 34, padding: 1.14 },
      light: 'alpine',
      props: { grid: true, dims: 'none', ghost: false, notebook: false },
      energy: { load: 0.25, usbc: true, xt60: false, over: false },
    },
  },
  {
    id: 'research',
    hudLight: '11:00 · Overcast · −8 °C · Moraine',
    hudState: 'Deployed · pegged · XT60 → station · 95 % load',
    state: {
      deploy: 1,
      camera: { yaw: 64, pitch: 50, padding: 1.08 },
      light: 'overcast',
      props: { grid: true, dims: 'none', ghost: false, notebook: false },
      energy: { load: 0.95, usbc: true, xt60: true, over: false },
    },
  },
];

export function initField(): { attach(engine: Engine): void } {
  const root = document.getElementById('field')!;
  const sceneEl = document.getElementById('scene-field')!;
  const hudLight = root.querySelector<HTMLElement>('[data-field-hud-light]')!;
  const hudState = root.querySelector<HTMLElement>('[data-field-hud-state]')!;
  let view: SceneView | null = null;
  let current = SCENARIOS[0]!;

  const apply = (id: string): void => {
    const s = SCENARIOS.find((x) => x.id === id);
    if (!s) return;
    current = s;
    root.querySelectorAll<HTMLElement>('[data-field-panel]').forEach((p) => (p.hidden = p.dataset.fieldPanel !== id));
    hudLight.textContent = s.hudLight;
    hudState.textContent = s.hudState;
    view?.setState(s.state);
  };

  initTabs(root.querySelector<HTMLElement>('[data-field-tabs]')!, apply);
  apply(current.id);

  return {
    attach(engine) {
      view = engine.createView(sceneEl, {
        label: 'field',
        state: current.state,
        orbit: { yaw: 45, pitchMin: 6, pitchMax: 80 },
        tilt: 0,
      });
    },
  };
}
