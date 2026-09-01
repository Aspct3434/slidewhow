/** Disclosure list: one button per question, native hidden attribute for the answer. */
export function initFaq(): void {
  const root = document.querySelector<HTMLElement>('[data-faq]');
  if (!root) return;
  root.querySelectorAll<HTMLButtonElement>('dt button[aria-controls]').forEach((btn) => {
    const panel = document.getElementById(btn.getAttribute('aria-controls') ?? '');
    if (!panel) return;
    btn.addEventListener('click', () => {
      const open = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', String(!open));
      panel.hidden = open;
    });
  });
}
