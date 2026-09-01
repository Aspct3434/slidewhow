import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './styles/main.css';

import { initNav } from './ui/nav';
import { initFaq } from './ui/faq';
import { initReserveForm } from './ui/form';
import { initHero } from './ui/hero';
import { initStory } from './ui/story';
import { initPlanner } from './ui/planner';
import { initEngineering } from './ui/engineering';
import { initField } from './ui/field';
import { initReserveScene } from './ui/reserve';
import type { Engine } from './three/engine';

// 2D behaviour first: every control works before (and without) WebGL.
initNav();
initFaq();
initReserveForm();
const hero = initHero();
const story = initStory();
const planner = initPlanner();
const engineering = initEngineering();
const field = initField();
const reserve = initReserveScene();

const setStatus = (text: string): void => {
  document.querySelectorAll<HTMLElement>('[data-gl-status]').forEach((el) => (el.textContent = text));
};

async function boot3D(): Promise<void> {
  const html = document.documentElement;
  try {
    const { createEngine } = await import('./three/engine');
    const engine: Engine = createEngine();
    html.dataset.gl = 'ready';
    hero.attach(engine);
    story.attach(engine);
    planner.attach(engine);
    engineering.attach(engine);
    field.attach(engine);
    reserve.attach(engine);
    // Dev-only handle for inspection and testing; harmless in production.
    (window as unknown as { __nomad?: Engine }).__nomad = engine;
  } catch (err) {
    html.dataset.gl = 'unavailable';
    setStatus('3D unavailable — technical drawing shown');
    console.warn('[nomad] 3D disabled:', err);
  }
}

// Let the first paint (copy, CTA, fallback drawing) land before the 3D bundle is fetched.
if ('requestIdleCallback' in window) {
  (window as Window & { requestIdleCallback: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback(
    () => void boot3D(),
    { timeout: 600 },
  );
} else {
  setTimeout(() => void boot3D(), 60);
}
