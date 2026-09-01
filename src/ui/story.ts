import type { Engine } from '../three/engine';
import type { SceneView, ViewStatePatch } from '../three/view';

interface Chapter {
  id: string;
  label: string;
  value: string;
  state: ViewStatePatch;
}

/** Each chapter is a discrete, stable model state — triggered by scroll position, never scrubbed. */
const CHAPTERS: Chapter[] = [
  {
    id: 'carry',
    label: 'Packed · beside an A4 notebook',
    value: '280 × 220 × 38 mm · 1.2 kg',
    state: {
      deploy: 0,
      camera: { yaw: 38, pitch: 24, target: [0.12, 0.02, -0.12], distance: 1.55 },
      props: { ghost: true, notebook: true, dims: 'none', grid: true },
      light: 'studio',
      energy: { load: 0, usbc: false, xt60: false, over: false },
    },
  },
  {
    id: 'unfold',
    label: 'Strip open · columns first',
    value: '1420 × 227 mm · 3 layers',
    state: {
      deploy: 0.5,
      camera: { yaw: 30, pitch: 30, padding: 1.12 },
      props: { ghost: false, notebook: false, dims: 'none', grid: true },
      light: 'studio',
      energy: { load: 0, usbc: false, xt60: false, over: false },
    },
  },
  {
    id: 'surface',
    label: 'Deployed · 15 panels, 180 cells',
    value: '1420 × 680 mm · 2.5 mm',
    state: {
      deploy: 1,
      camera: { yaw: 14, pitch: 56, padding: 1.08 },
      props: { ghost: false, notebook: false, dims: 'auto', grid: true },
      light: 'studio',
      energy: { load: 0, usbc: false, xt60: false, over: false },
    },
  },
  {
    id: 'power',
    label: 'Output module · west edge',
    value: 'USB-C PD 140 W · XT60 180 W',
    state: {
      deploy: 1,
      camera: { yaw: -76, pitch: 12, target: 'module', distance: 0.36, fov: 30 },
      props: { ghost: false, notebook: false, dims: 'none', grid: false },
      light: 'technical',
      energy: { load: 0.6, usbc: true, xt60: true, over: false },
    },
  },
  {
    id: 'weather',
    label: 'Perimeter · double hem, ETFE glazing',
    value: 'IP67 · ripstop core',
    state: {
      deploy: 1,
      camera: { yaw: 45, pitch: 24, target: 'cornerNE', distance: 0.42, fov: 30, offset: [-0.18, -0.22] },
      props: { ghost: false, notebook: false, dims: 'none', grid: false },
      light: 'dawn',
      energy: { load: 0, usbc: false, xt60: false, over: false },
    },
  },
];

export function initStory(): { attach(engine: Engine): void } {
  const sceneEl = document.getElementById('scene-story')!;
  const chapterEls = [...document.querySelectorAll<HTMLElement>('[data-chapter]')];
  const dots = document.querySelector<HTMLElement>('[data-story-dots]')!;
  const label = document.querySelector<HTMLElement>('[data-story-label]')!;
  const value = document.querySelector<HTMLElement>('[data-story-value]')!;
  const stepButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-story-step]')];
  // Wide layout: chapters scroll past a sticky viewer. Narrow layout: one chapter at a time, stepped.
  const wide = matchMedia('(min-width: 1024px)');
  let view: SceneView | null = null;
  let active = -1;

  const setActive = (index: number): void => {
    if (index === active) return;
    active = index;
    const chapter = CHAPTERS[index];
    if (!chapter) return;
    chapterEls.forEach((el, i) => (el.dataset.active = String(i === index)));
    dots.querySelectorAll('button').forEach((b, i) => {
      if (i === index) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
    stepButtons.forEach((b) => {
      const next = index + Number(b.dataset.storyStep);
      b.disabled = next < 0 || next >= CHAPTERS.length;
    });
    label.textContent = chapter.label;
    value.textContent = chapter.value;
    view?.setState(chapter.state);
  };

  const goTo = (index: number): void => {
    const i = Math.max(0, Math.min(CHAPTERS.length - 1, index));
    setActive(i);
    if (wide.matches) chapterEls[i]?.scrollIntoView({ block: 'center', behavior: 'auto' });
    else sceneEl.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  };

  stepButtons.forEach((b) => b.addEventListener('click', () => goTo(active + Number(b.dataset.storyStep))));

  CHAPTERS.forEach((c, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = String(i + 1).padStart(2, '0');
    b.setAttribute('aria-label', `Chapter ${i + 1}: ${c.label}`);
    b.addEventListener('click', () => goTo(i));
    li.appendChild(b);
    dots.appendChild(li);
  });

  const observer = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const i = chapterEls.indexOf(e.target as HTMLElement);
        if (i >= 0) setActive(i);
      }
    },
    { rootMargin: '-40% 0px -40% 0px', threshold: 0 },
  );
  chapterEls.forEach((el) => observer.observe(el));
  setActive(0);

  return {
    attach(engine) {
      view = engine.createView(sceneEl, {
        label: 'story',
        state: CHAPTERS[active]?.state ?? CHAPTERS[0]!.state,
        orbit: { yaw: 40, pitchMin: 6, pitchMax: 80 },
        tilt: 0,
      });
    },
  };
}
