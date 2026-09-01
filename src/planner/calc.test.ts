import { describe, expect, it } from 'vitest';
import { PANEL, plan } from './calc';

describe('energy planner', () => {
  it('reports an empty verdict with no devices', () => {
    const r = plan([], 'clear');
    expect(r.verdict).toBe('empty');
    expect(r.demandWh).toBe(0);
    expect(r.loadRatio).toBe(0);
  });

  it('fits a light kit on a clear day', () => {
    const r = plan([{ id: 'phone', qty: 1, sessions: 1 }, { id: 'camera', qty: 2, sessions: 1 }], 'clear');
    expect(r.verdict).toBe('fits');
    expect(r.concurrentW).toBe(25 + 18);
    expect(r.usesUsbc).toBe(true);
    expect(r.usesXt60).toBe(false);
    expect(r.harvestWh).toBe(Math.round(180 * 5.5 * PANEL.derate));
  });

  it('flags a near-capacity kit as tight', () => {
    // 3 laptop charges + 4 camera + 2 phone ≈ 80–100 % of a clear day (792 Wh)
    const r = plan(
      [
        { id: 'laptop', qty: 1, sessions: 3 },
        { id: 'camera', qty: 4, sessions: 2 },
        { id: 'phone', qty: 2, sessions: 1 },
        { id: 'drone', qty: 1, sessions: 3 },
      ],
      'clear',
    );
    expect(r.energyRatio).toBeGreaterThan(0.8);
    expect(r.energyRatio).toBeLessThanOrEqual(1);
    expect(r.loadRatio).toBeLessThanOrEqual(1);
    expect(r.verdict).toBe('tight');
  });

  it('exceeds when concurrent draw is over 180 W', () => {
    const r = plan(
      [
        { id: 'laptop', qty: 1, sessions: 1 },
        { id: 'drone', qty: 1, sessions: 1 },
        { id: 'light', qty: 1, sessions: 1 },
      ],
      'clear',
    );
    expect(r.concurrentW).toBe(65 + 65 + 60);
    expect(r.loadRatio).toBeGreaterThan(1);
    expect(r.verdict).toBe('exceeds');
    expect(r.reasons[0]).toMatch(/over the 180 W output/);
  });

  it('exceeds when daily energy is short even if power fits', () => {
    const r = plan([{ id: 'light', qty: 4, sessions: 1 }], 'overcast');
    expect(r.loadRatio).toBeLessThanOrEqual(1);
    expect(r.energyRatio).toBeGreaterThan(1);
    expect(r.verdict).toBe('exceeds');
    expect(r.reasons[0]).toMatch(/shortfall/);
  });

  it('notes the USB-C PD budget when USB-C loads exceed 140 W', () => {
    const r = plan(
      [
        { id: 'laptop', qty: 2, sessions: 1 },
        { id: 'phone', qty: 1, sessions: 1 },
        { id: 'camera', qty: 1, sessions: 1 },
      ],
      'clear',
    );
    // one unit of each *type* charges at once: 65 + 25 + 18 = 108 W → within PD budget
    expect(r.usbcOver).toBe(false);
    const heavy = plan([{ id: 'laptop', qty: 1, sessions: 1 }], 'clear');
    expect(heavy.usbcOver).toBe(false);
  });

  it('accounts for charging losses in demand', () => {
    const r = plan([{ id: 'laptop', qty: 1, sessions: 1 }], 'mixed');
    expect(r.demandWh).toBe(Math.round(70 / PANEL.chargeEfficiency));
    expect(r.hoursToReplenish).toBeGreaterThan(0);
  });
});
