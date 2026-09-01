import { prefersReducedMotion } from '../three/motion';

interface FieldSpec {
  input: HTMLInputElement | HTMLSelectElement;
  error: HTMLElement;
  validate: (value: string) => string | null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Early-access form: client-side validation with inline errors, a simulated submission with a
 * loading state, and a success confirmation. Works entirely without WebGL.
 */
export function initReserveForm(): void {
  const form = document.querySelector<HTMLFormElement>('[data-reserve-form]');
  if (!form) return;
  const status = form.querySelector<HTMLElement>('[data-form-status]')!;
  const submit = form.querySelector<HTMLButtonElement>('[data-submit]')!;
  const submitLabel = submit.querySelector<HTMLElement>('.button__label')!;

  const field = (id: string, validate: FieldSpec['validate']): FieldSpec => {
    const input = form.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)!;
    const error = form.querySelector<HTMLElement>(`#${id}-error`)!;
    return { input, error, validate };
  };

  const fields: FieldSpec[] = [
    field('f-name', (v) => (v.trim().length < 2 ? 'Please enter your name.' : null)),
    field('f-email', (v) => (v.trim() === '' ? 'Please enter your email address.' : EMAIL.test(v.trim()) ? null : 'That email address does not look right.')),
    field('f-use', (v) => (v === '' ? 'Tell us what you plan to use it for.' : null)),
  ];

  const showError = (f: FieldSpec, message: string | null): void => {
    if (message) {
      f.error.textContent = message;
      f.error.hidden = false;
      f.input.setAttribute('aria-invalid', 'true');
    } else {
      f.error.hidden = true;
      f.error.textContent = '';
      f.input.removeAttribute('aria-invalid');
    }
  };

  for (const f of fields) {
    f.input.addEventListener('blur', () => {
      if (f.input.value !== '' || f.input.getAttribute('aria-invalid') === 'true') showError(f, f.validate(f.input.value));
    });
    f.input.addEventListener('input', () => {
      if (f.input.getAttribute('aria-invalid') === 'true') showError(f, f.validate(f.input.value));
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (form.dataset.state === 'submitting') return;
    let firstInvalid: FieldSpec | null = null;
    for (const f of fields) {
      const msg = f.validate(f.input.value);
      showError(f, msg);
      if (msg && !firstInvalid) firstInvalid = f;
    }
    if (firstInvalid) {
      status.dataset.state = 'error';
      status.textContent = 'Please fix the highlighted fields.';
      firstInvalid.input.focus();
      return;
    }

    form.dataset.state = 'submitting';
    status.dataset.state = 'pending';
    status.textContent = 'Adding you to the early-access list…';
    submit.setAttribute('aria-busy', 'true');
    submit.disabled = true;
    const originalLabel = submitLabel.textContent;
    submitLabel.innerHTML = '<span class="button__spinner" aria-hidden="true"></span> Reserving…';

    // Simulated round-trip; there is no backend in this launch build.
    await new Promise((r) => setTimeout(r, prefersReducedMotion() ? 500 : 1300));

    const name = (form.querySelector<HTMLInputElement>('#f-name')!.value || '').trim().split(/\s+/)[0] ?? '';
    const email = form.querySelector<HTMLInputElement>('#f-email')!.value.trim();
    const ref = `NG-${Date.now().toString(36).slice(-5).toUpperCase()}`;
    try {
      localStorage.setItem('nomad-grid:reservation', JSON.stringify({ email, ref, at: new Date().toISOString() }));
    } catch {
      /* storage unavailable — confirmation is still shown */
    }

    form.dataset.state = 'success';
    submit.removeAttribute('aria-busy');
    submit.disabled = false;
    submitLabel.textContent = originalLabel;
    status.dataset.state = 'success';
    status.textContent = '';
    const success = document.createElement('div');
    success.className = 'form__success';
    success.setAttribute('tabindex', '-1');
    success.innerHTML = `
      <h3>You're on the list${name ? `, ${escapeHtml(name)}` : ''}.</h3>
      <p>We've reserved a place for <strong>${escapeHtml(email)}</strong> at the early-access price of $749. Expect one email with a delivery window, and one when your unit is ready. Nothing is charged until then.</p>
      <p class="ref">Reservation ${ref}</p>
      <p><button type="button" class="button button--small" data-reset>Reserve another</button></p>
    `;
    form.insertBefore(success, status);
    success.focus();
    success.querySelector<HTMLButtonElement>('[data-reset]')?.addEventListener('click', () => {
      success.remove();
      form.reset();
      delete form.dataset.state;
      delete status.dataset.state;
      fields.forEach((f) => showError(f, null));
      form.querySelector<HTMLInputElement>('#f-name')?.focus();
    });
  });
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}
