/** Top bar: mobile menu toggle, current-section highlighting, close on navigate/escape. */
export function initNav(): void {
  const nav = document.querySelector<HTMLElement>('.topnav');
  const toggle = nav?.querySelector<HTMLButtonElement>('.topnav__toggle');
  const list = nav?.querySelector<HTMLElement>('.topnav__list');
  if (!nav || !toggle || !list) return;

  const setOpen = (open: boolean): void => {
    nav.dataset.open = String(open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.querySelector('.topnav__toggle-label')!.textContent = open ? 'Close' : 'Menu';
  };
  toggle.addEventListener('click', () => setOpen(nav.dataset.open !== 'true'));
  list.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('a')) setOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && nav.dataset.open === 'true') {
      setOpen(false);
      toggle.focus();
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (nav.dataset.open === 'true' && !nav.contains(e.target as Node)) setOpen(false);
  });

  // Highlight the section currently in view.
  const links = [...list.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')];
  const sections = links
    .map((a) => document.querySelector<HTMLElement>(a.getAttribute('href') ?? ''))
    .filter((s): s is HTMLElement => s !== null);
  if (sections.length === 0) return;
  const visible = new Map<Element, number>();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const e of entries) visible.set(e.target, e.isIntersecting ? e.intersectionRatio : 0);
      let best: Element | null = null;
      let bestRatio = 0;
      for (const [el, ratio] of visible) {
        if (ratio > bestRatio) {
          best = el;
          bestRatio = ratio;
        }
      }
      for (const a of links) {
        const target = a.getAttribute('href')?.slice(1);
        const current = best !== null && target === (best as HTMLElement).id;
        if (current) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      }
    },
    { rootMargin: '-30% 0px -50% 0px', threshold: [0, 0.1, 0.25, 0.5] },
  );
  sections.forEach((s) => observer.observe(s));
}
