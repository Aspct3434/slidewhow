/**
 * Pure kinematics for the NOMAD GRID fold pattern.
 *
 * The sheet is a 5 × 3 grid of panels. Deployment happens in two phases:
 *   Phase A — the five column strips accordion open along X.
 *   Phase B — the three rows gate-fold open along Z.
 * Packing is the reverse. All numbers are in metres.
 */

export const GRID = {
  cols: 5,
  rows: 3,
  /** Panel pitch along X (1420 mm / 5). */
  panelW: 1.42 / 5,
  /** Panel pitch along Z (680 mm / 3). */
  panelD: 0.68 / 3,
  /** Stacking pitch per folded layer. 15 layers × 2 mm + 8 mm module = 38 mm packed. */
  layerPitch: 0.002,
  /** Textile laminate thickness (cells and conductors sit on top, inside the pitch). */
  slabThickness: 0.0012,
  cellHeight: 0.00035,
  /** Gap between adjacent slabs (the flexible seam). */
  seamGap: 0.006,
  /** Output module height on the underside of the packed stack. */
  moduleHeight: 0.008,
} as const;

export const DEPLOYED_SIZE = { w: GRID.panelW * GRID.cols, d: GRID.panelD * GRID.rows };
export const PACKED_SIZE = {
  w: GRID.panelW,
  d: GRID.panelD,
  h: GRID.layerPitch * GRID.cols * GRID.rows + GRID.moduleHeight,
};

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export const smoothstep = (v: number): number => {
  const x = clamp01(v);
  return x * x * (3 - 2 * x);
};

/** Column phase runs 0 → 0.56, row phase 0.46 → 1 (slight overlap reads as one gesture). */
export const PHASES = {
  columns: { start: 0, end: 0.56 },
  rows: { start: 0.46, end: 1 },
} as const;

const phaseProgress = (t: number, phase: { start: number; end: number }): number =>
  clamp01((t - phase.start) / (phase.end - phase.start));

/**
 * How open (0 = folded flat against its neighbour, 1 = coplanar) a hinge is.
 * `order` staggers hinges: order 0 opens first, higher orders lag slightly.
 */
export function hingeOpen(t: number, phase: keyof typeof PHASES, order: number): number {
  const p = phaseProgress(t, PHASES[phase]);
  const lag = 0.16 * order;
  return smoothstep((p - lag) / (1 - lag));
}

/** Rotation sign rule for accordion chains: odd hinges fold one way, even the other. */
export const accordionSign = (index: number): number => (Math.abs(index) % 2 === 1 ? 1 : -1);

/**
 * Which face of the parent a chain hinge sits on (+1 top, −1 bottom), given the
 * chain direction and the hinge index (1-based distance from the root panel).
 */
export const accordionSide = (dir: 1 | -1, index: number): number =>
  dir * (Math.abs(index) % 2 === 1 ? 1 : -1);

export type DeployStage = 'packed' | 'unfolding' | 'strip' | 'deploying' | 'deployed';

export function deployStage(t: number): DeployStage {
  if (t <= 0.015) return 'packed';
  if (t < 0.5) return 'unfolding';
  if (t < 0.56) return 'strip';
  if (t < 0.985) return 'deploying';
  return 'deployed';
}

export const STAGE_LABEL: Record<DeployStage, string> = {
  packed: 'Packed',
  unfolding: 'Opening columns',
  strip: 'Strip open',
  deploying: 'Opening rows',
  deployed: 'Deployed',
};

/** Approximate deployed footprint at progress t, used for camera framing and readouts. */
export function footprintAt(t: number): { w: number; d: number } {
  const cols = hingeOpen(t, 'columns', 0);
  const rows = hingeOpen(t, 'rows', 0);
  // Accordion widths grow non-linearly: a segment at angle θ from flat adds cos θ of its width (0 once past vertical).
  const colAngle = (1 - cols) * Math.PI;
  const rowAngle = (1 - rows) * Math.PI;
  const w = GRID.panelW * (1 + 4 * Math.max(0, Math.cos(colAngle)));
  const d = GRID.panelD * (1 + 2 * Math.max(0, Math.cos(rowAngle)));
  return { w, d };
}

export const mm = (metres: number): string => `${Math.round(metres * 1000)}`;
