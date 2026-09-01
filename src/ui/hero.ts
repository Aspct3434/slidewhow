import type { Engine } from '../three/engine';
import type { SceneView } from '../three/view';
import { STAGE_LABEL, deployStage, footprintAt, mm } from '../three/model/fold';
import { prefersReducedMotion } from '../three/motion';

export interface HeroController {
  attach(engine: Engine): void;
}

/**
 * Hero deployment control. The slider is the signature interaction: it drives the model
 * directly, mirrors scripted playback, and stays fully functional without WebGL (readouts update).
 */
export function initHero(): HeroController {
  const sceneEl = document.getElementById('scene-hero')!;
  const range = document.querySelector<HTMLInputElement>('[data-deploy-range]')!;
  const pct = document.querySelector<HTMLElement>('[data-deploy-pct]')!;
  const stage = document.querySelector<HTMLElement>('[data-deploy-stage]')!;
  const footprint = document.querySelector<HTMLElement>('[data-footprint]')!;
  const hint = sceneEl.querySelector<HTMLElement>('[data-hint]');
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-deploy-to]')];
  const replay = document.querySelector<HTMLButtonElement>('[data-replay]')!;

  let view: SceneView | null = null;
  let syncing = false;

  const renderReadout = (t: number): void => {
    const p = Math.round(t * 100);
    pct.textContent = String(p);
    const label = STAGE_LABEL[deployStage(t)];
    stage.textContent = label;
    range.setAttribute('aria-valuetext', `${p} percent, ${label.toLowerCase()}`);
    range.style.setProperty('--fill', `${p}%`);
    const f = footprintAt(t);
    footprint.textContent = t < 0.02 ? '280 × 220 × 38 mm' : `${mm(f.w)} × ${mm(f.d)} mm`;
  };

  const setFromUser = (t: number, animate: boolean): void => {
    if (view) {
      view.cancelScript();
      if (animate && !prefersReducedMotion()) {
        const distance = Math.abs(view.current.deploy - t);
        const target = t;
        view.animateDeploy(t, 500 + distance * 1500, () => {
          range.value = String(Math.round(target * 100));
          renderReadout(target);
        });
      } else view.setDeploy(t);
    }
    if (!syncing) range.value = String(Math.round(t * 100));
    renderReadout(t);
  };

  range.addEventListener('input', () => {
    hint?.setAttribute('data-hidden', 'true');
    syncing = true;
    setFromUser(Number(range.value) / 100, false);
    syncing = false;
  });
  buttons.forEach((b) =>
    b.addEventListener('click', () => {
      hint?.setAttribute('data-hidden', 'true');
      setFromUser(Number(b.dataset.deployTo), true);
    }),
  );
  replay.addEventListener('click', () => {
    hint?.setAttribute('data-hidden', 'true');
    if (!view) return;
    view.setDeploy(0, true);
    range.value = '0';
    renderReadout(0);
    view.animateDeploy(1, 2600);
  });
  renderReadout(0);

  return {
    attach(engine) {
      view = engine.createView(sceneEl, {
        label: 'hero',
        state: {
          deploy: 0,
          camera: { yaw: 34, pitch: 24, padding: 1.12, offset: [0, -0.02] },
          light: 'studio',
          props: { grid: true },
        },
        orbit: { yaw: 70, pitchMin: 8, pitchMax: 70 },
        idle: true,
        tilt: 3,
      });
      // Mirror scripted playback back to the slider so the control always reflects the model.
      const sync = (t: number): void => {
        syncing = true;
        range.value = String(Math.round(t * 100));
        renderReadout(t);
        syncing = false;
      };
      view.onFrame = (v) => {
        if (v.scripted && Number(range.value) !== Math.round(v.current.deploy * 100)) sync(v.current.deploy);
      };
      // Intro: arrive packed, then open once so the transformation is understood before scrolling.
      if (prefersReducedMotion()) {
        view.setDeploy(1, true);
        sync(1);
      } else {
        setTimeout(() => {
          if (view && !view.scripted && Number(range.value) === 0) view.animateDeploy(1, 3000, () => sync(1));
        }, 900);
      }
      // Hide the hint after the first orbit gesture.
      sceneEl.addEventListener('pointerdown', () => hint?.setAttribute('data-hidden', 'true'), { once: true });
      sceneEl.addEventListener('keydown', () => hint?.setAttribute('data-hidden', 'true'), { once: true });
    },
  };
}
