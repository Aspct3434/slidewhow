import { describe, expect, it } from 'vitest';
import { DEPLOYED_SIZE, GRID, PACKED_SIZE, accordionSide, accordionSign, deployStage, footprintAt, hingeOpen } from './fold';

describe('fold kinematics', () => {
  it('matches the published dimensions', () => {
    expect(DEPLOYED_SIZE.w).toBeCloseTo(1.42, 5);
    expect(DEPLOYED_SIZE.d).toBeCloseTo(0.68, 5);
    expect(Math.abs(PACKED_SIZE.h - 0.038)).toBeLessThan(0.001);
    expect(GRID.cols * GRID.rows).toBe(15);
  });

  it('opens columns before rows', () => {
    expect(hingeOpen(0, 'columns', 0)).toBe(0);
    expect(hingeOpen(0.3, 'columns', 0)).toBeGreaterThan(0);
    expect(hingeOpen(0.3, 'rows', 0)).toBe(0);
    expect(hingeOpen(0.56, 'columns', 0)).toBe(1);
    expect(hingeOpen(1, 'rows', 0)).toBe(1);
  });

  it('staggers hinges by order', () => {
    expect(hingeOpen(0.2, 'columns', 0)).toBeGreaterThan(hingeOpen(0.2, 'columns', 1));
  });

  it('alternates accordion sides and signs', () => {
    expect(accordionSide(1, 1)).toBe(1);
    expect(accordionSide(1, 2)).toBe(-1);
    expect(accordionSide(-1, 1)).toBe(-1);
    expect(accordionSide(-1, 2)).toBe(1);
    expect(accordionSign(1)).toBe(1);
    expect(accordionSign(2)).toBe(-1);
  });

  it('labels stages across the range', () => {
    expect(deployStage(0)).toBe('packed');
    expect(deployStage(0.3)).toBe('unfolding');
    expect(deployStage(0.53)).toBe('strip');
    expect(deployStage(0.8)).toBe('deploying');
    expect(deployStage(1)).toBe('deployed');
  });

  it('grows the footprint monotonically', () => {
    let prev = footprintAt(0);
    for (let i = 1; i <= 20; i++) {
      const f = footprintAt(i / 20);
      expect(f.w).toBeGreaterThanOrEqual(prev.w - 1e-9);
      expect(f.d).toBeGreaterThanOrEqual(prev.d - 1e-9);
      prev = f;
    }
    expect(prev.w).toBeCloseTo(DEPLOYED_SIZE.w, 5);
    expect(prev.d).toBeCloseTo(DEPLOYED_SIZE.d, 5);
  });
});
