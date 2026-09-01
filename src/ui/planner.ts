import type { Engine } from '../three/engine';
import type { SceneView } from '../three/view';
import { DEVICES, PANEL, SKIES, VERDICT_LABEL, plan, type PlanResult, type Selection, type SkyId } from '../planner/calc';

/**
 * Field energy planner UI. Pure calculations live in planner/calc.ts; this module renders
 * the controls, updates the results and forwards the load to the 3D output module.
 */
export function initPlanner(): { attach(engine: Engine): void } {
  const root = document.getElementById('planner')!;
  const list = root.querySelector<HTMLElement>('[data-devices]')!;
  const skyGroup = root.querySelector<HTMLElement>('[data-sky]')!;
  const skyNote = root.querySelector<HTMLElement>('[data-sky-note]')!;
  const sceneEl = document.getElementById('scene-planner')!;

  const selection = new Map<string, Selection>(DEVICES.map((d) => [d.id, { id: d.id, qty: 0, sessions: 1 }]));
  // Sensible starting kit so the section reads immediately.
  selection.get('laptop')!.qty = 1;
  selection.get('camera')!.qty = 2;
  let sky: SkyId = 'clear';
  let view: SceneView | null = null;

  const q = <T extends HTMLElement>(sel: string): T => root.querySelector<T>(sel)!;
  const els = {
    verdict: q('[data-verdict]'),
    verdictTitle: q('[data-verdict-title]'),
    verdictReason: q('[data-verdict-reason]'),
    meter: q('[data-meter]'),
    loadPct: q('[data-load-pct]'),
    loadW: q('[data-load-w]'),
    loadFill: q('[data-load-fill]'),
    demand: q('[data-demand]'),
    harvest: q('[data-harvest]'),
    energyPct: q('[data-energy-pct]'),
    hours: q('[data-hours]'),
    notes: q('[data-notes]'),
    portUsbc: q('[data-port="usbc"]'),
    portXt60: q('[data-port="xt60"]'),
    ticker: q('[data-ticker]'),
    tickerVerdict: q('[data-ticker-verdict]'),
    tickerLoad: q('[data-ticker-load]'),
    tickerDemand: q('[data-ticker-demand]'),
    tickerHarvest: q('[data-ticker-harvest]'),
  };

  // Device rows with quantity + sessions steppers.
  for (const d of DEVICES) {
    const li = document.createElement('li');
    li.className = 'device';
    li.dataset.device = d.id;
    li.innerHTML = `
      <div class="device__name"><span>${d.name}</span><span class="device__port">${d.port === 'usbc' ? 'USB-C' : 'XT60'}</span></div>
      <p class="device__note">${d.note}</p>
      <div class="stepper" data-area="qty" role="group" aria-label="${d.name} quantity">
        <button type="button" data-step="-1" aria-label="Fewer ${d.unit}s">−</button>
        <output aria-live="off">0</output>
        <button type="button" data-step="1" aria-label="More ${d.unit}s">+</button>
        <span class="stepper__label">Units</span>
      </div>
      <div class="stepper stepper--sessions" data-area="sessions" role="group" aria-label="${d.name} charges per day">
        <button type="button" data-step="-1" aria-label="Fewer charges per day">−</button>
        <output aria-live="off">1×</output>
        <button type="button" data-step="1" aria-label="More charges per day">+</button>
        <span class="stepper__label">Per day</span>
      </div>`;
    list.appendChild(li);
    const sel = selection.get(d.id)!;
    const [qtyStep, sesStep] = li.querySelectorAll<HTMLElement>('.stepper');
    bindStepper(qtyStep!, () => sel.qty, (v) => (sel.qty = Math.max(0, Math.min(8, v))), (v) => String(v));
    bindStepper(sesStep!, () => sel.sessions, (v) => (sel.sessions = Math.max(1, Math.min(4, v))), (v) => `${v}×`);
  }

  function bindStepper(el: HTMLElement, get: () => number, set: (v: number) => void, fmt: (v: number) => string): void {
    const out = el.querySelector('output')!;
    const [minus, plus] = el.querySelectorAll('button');
    const refresh = (): void => {
      out.textContent = fmt(get());
      minus!.disabled = get() <= (el.dataset.area === 'qty' ? 0 : 1);
      plus!.disabled = get() >= (el.dataset.area === 'qty' ? 8 : 4);
    };
    minus!.addEventListener('click', () => {
      set(get() - 1);
      refresh();
      update();
    });
    plus!.addEventListener('click', () => {
      set(get() + 1);
      refresh();
      update();
    });
    refresh();
  }

  // Sky selector (radio group semantics on buttons).
  SKIES.forEach((s) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(s.id === sky));
    b.dataset.skyId = s.id;
    b.textContent = s.label;
    b.addEventListener('click', () => {
      sky = s.id;
      skyGroup.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      update();
    });
    skyGroup.appendChild(b);
  });
  skyGroup.addEventListener('keydown', (e) => {
    const buttons = [...skyGroup.querySelectorAll('button')];
    const i = buttons.findIndex((b) => b === document.activeElement);
    if (i < 0) return;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % buttons.length;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + buttons.length) % buttons.length;
    if (next >= 0) {
      e.preventDefault();
      buttons[next]!.focus();
      buttons[next]!.click();
    }
  });

  let last: PlanResult | null = null;

  function update(): void {
    const result = plan([...selection.values()], sky);
    last = result;
    const skyInfo = SKIES.find((s) => s.id === sky)!;
    skyNote.textContent = `${skyInfo.hours} peak-sun hours · ${skyInfo.note}`;

    list.querySelectorAll<HTMLElement>('.device').forEach((li) => {
      li.dataset.active = String((selection.get(li.dataset.device ?? '')?.qty ?? 0) > 0);
    });

    els.verdict.dataset.verdict = result.verdict;
    els.verdictTitle.textContent = VERDICT_LABEL[result.verdict];
    els.verdictReason.textContent = result.reasons[0] ?? '';
    const loadPct = Math.round(result.loadRatio * 100);
    els.loadPct.textContent = String(loadPct);
    els.loadW.textContent = String(Math.round(result.concurrentW));
    els.loadFill.style.width = `${Math.min(100, loadPct)}%`;
    els.meter.dataset.over = String(result.loadRatio > 1);
    els.meter.setAttribute('aria-label', `${loadPct} percent of the 180 watt output in use${result.loadRatio > 1 ? ', over capacity' : ''}`);
    els.demand.textContent = String(result.demandWh);
    els.harvest.textContent = String(result.harvestWh);
    els.energyPct.textContent = String(Math.round(result.energyRatio * 100));
    els.hours.textContent = String(result.hoursToReplenish);
    els.notes.innerHTML = '';
    for (const r of result.reasons.slice(1)) {
      const li = document.createElement('li');
      li.textContent = r;
      els.notes.appendChild(li);
    }
    setPort(els.portUsbc, result.usbcW, result.usbcW > PANEL.usbcMaxW);
    setPort(els.portXt60, result.xt60W, result.xt60W > PANEL.xt60MaxW);

    els.ticker.dataset.verdict = result.verdict;
    els.tickerVerdict.textContent = VERDICT_LABEL[result.verdict];
    els.tickerLoad.textContent = String(loadPct);
    els.tickerDemand.textContent = String(result.demandWh);
    els.tickerHarvest.textContent = String(result.harvestWh);

    view?.setEnergy({
      load: result.loadRatio,
      usbc: result.usesUsbc,
      xt60: result.usesXt60,
      over: result.verdict === 'exceeds',
    });
  }

  function setPort(el: HTMLElement, watts: number, over: boolean): void {
    el.dataset.active = String(watts > 0);
    el.dataset.over = String(over);
    el.querySelector('[data-port-w]')!.textContent = String(Math.round(watts));
  }

  update();

  return {
    attach(engine) {
      view = engine.createView(sceneEl, {
        label: 'planner',
        state: {
          deploy: 1,
          camera: { yaw: -54, pitch: 34, padding: 1.04, fov: 30 },
          light: 'technical',
          props: { grid: false, dims: 'none' },
        },
        orbit: { yaw: 50, pitchMin: 6, pitchMax: 60 },
        tilt: 0,
      });
      if (last) {
        view.setEnergy({ load: last.loadRatio, usbc: last.usesUsbc, xt60: last.usesXt60, over: last.verdict === 'exceeds' });
      }
    },
  };
}
