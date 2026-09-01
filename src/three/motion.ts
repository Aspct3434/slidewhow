/** Reduced-motion preference, shared between the 3D engine and the UI layer. */
const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

let reduced = query?.matches ?? false;
const listeners = new Set<(reduced: boolean) => void>();

query?.addEventListener('change', (e) => {
  reduced = e.matches;
  document.documentElement.dataset.motion = reduced ? 'reduced' : 'full';
  listeners.forEach((fn) => fn(reduced));
});

if (typeof document !== 'undefined') {
  document.documentElement.dataset.motion = reduced ? 'reduced' : 'full';
}

export const prefersReducedMotion = (): boolean => reduced;

export function onMotionChange(fn: (reduced: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Exponential damping factor for a time constant `tau` (seconds) over `dt` seconds. */
export const dampFactor = (dt: number, tau: number): number => 1 - Math.exp(-dt / Math.max(1e-4, tau));

export const easeInOutCubic = (x: number): number => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
export const easeOutCubic = (x: number): number => 1 - Math.pow(1 - x, 3);
