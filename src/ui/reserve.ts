import type { Engine } from '../three/engine';
import type { SceneView } from '../three/view';
import { prefersReducedMotion } from '../three/motion';

/**
 * Final product state: the sheet folds back down into its packed form when the reserve
 * section enters view. Purely presentational — the form and CTA never wait on it.
 */
export function initReserveScene(): { attach(engine: Engine): void } {
  const sceneEl = document.getElementById('scene-reserve')!;
  let view: SceneView | null = null;

  return {
    attach(engine) {
      const reduced = prefersReducedMotion();
      view = engine.createView(sceneEl, {
        label: 'reserve',
        state: {
          deploy: reduced ? 0 : 1,
          camera: { yaw: 32, pitch: 22, target: [0, 0.03, 0], distance: 0.9, offset: [0.08, 0] },
          light: 'studio',
          props: { grid: true, dims: 'none', ghost: false, notebook: false },
        },
        orbit: false,
        tilt: 0,
      });
      if (reduced) return;
      const observer = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!view) return;
            if (e.isIntersecting && e.intersectionRatio > 0.5) {
              if (view.current.deploy > 0.05) view.animateDeploy(0, 2400);
            } else if (!e.isIntersecting) {
              // Reset off-screen so the fold plays again on the next visit.
              view.setDeploy(1, true);
            }
          }
        },
        { threshold: [0, 0.55] },
      );
      observer.observe(sceneEl);
    },
  };
}
