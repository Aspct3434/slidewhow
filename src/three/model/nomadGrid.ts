import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MaterialSet } from './materials';
import { ConnectorModule, type EnergyState } from './connector';
import { GRID, accordionSide, hingeOpen, clamp01 } from './fold';

type Axis = 'x' | 'z';

interface Hinge {
  pivot: Object3D;
  axis: Axis;
  sign: number;
  phase: 'columns' | 'rows';
  /** Stagger order (0 opens first). */
  order: number;
  /** Optional strict sub-window of the phase for hinges that must not overlap. */
  window?: { start: number; end: number };
}

const L = GRID.layerPitch;
const SLAB_T = GRID.slabThickness;
const CELL_H = GRID.cellHeight;
const W = GRID.panelW;
const D = GRID.panelD;
const SW = W - GRID.seamGap;
const SD = D - GRID.seamGap;
const MARGIN = 0.012;
const GUTTER = 0.003;
const CELLS_X = 4;
const CELLS_Z = 3;

/** Shared geometry built once per model instance and reused by all 15 panels. */
interface PanelGeometry {
  slab: RoundedBoxGeometry;
  cells: BufferGeometry;
  rails: BufferGeometry;
  bindingX: BufferGeometry;
  bindingZ: BufferGeometry;
  stitchX: BufferGeometry;
  stitchZ: BufferGeometry;
  seamX: CylinderGeometry;
  seamZ: CylinderGeometry;
  all: BufferGeometry[];
}

export function cellLayout(): { w: number; d: number; xs: number[]; zs: number[] } {
  const areaW = SW - 2 * MARGIN;
  const areaD = SD - 2 * MARGIN;
  const w = (areaW - (CELLS_X - 1) * GUTTER) / CELLS_X;
  const d = (areaD - (CELLS_Z - 1) * GUTTER) / CELLS_Z;
  const xs = Array.from({ length: CELLS_X }, (_, i) => -areaW / 2 + w / 2 + i * (w + GUTTER));
  const zs = Array.from({ length: CELLS_Z }, (_, j) => -areaD / 2 + d / 2 + j * (d + GUTTER));
  return { w, d, xs, zs };
}

function translated(geo: BufferGeometry, x: number, y: number, z: number): BufferGeometry {
  return geo.clone().applyMatrix4(new Matrix4().makeTranslation(x, y, z));
}

function buildPanelGeometry(): PanelGeometry {
  const slab = new RoundedBoxGeometry(SW, SLAB_T, SD, 2, SLAB_T * 0.45);
  const { w, d, xs, zs } = cellLayout();
  const cellY = SLAB_T / 2 + CELL_H / 2;

  const cellBox = new BoxGeometry(w, CELL_H, d);
  const cellParts: BufferGeometry[] = [];
  for (const x of xs) for (const z of zs) cellParts.push(translated(cellBox, x, cellY, z));
  const cells = mergeGeometries(cellParts, false);
  cellBox.dispose();
  cellParts.forEach((g) => g.dispose());

  // Conductor rails: two along X in the cell gutters, one collector along Z at the west end.
  const railH = 0.0003;
  const railY = SLAB_T / 2 + railH / 2;
  const railLen = SW - 2 * MARGIN + 0.006;
  const xRail = new BoxGeometry(railLen, railH, 0.0016);
  const zRail = new BoxGeometry(0.0016, railH, (zs[2] ?? 0) - (zs[0] ?? 0));
  const railParts: BufferGeometry[] = [];
  for (let j = 0; j < CELLS_Z - 1; j++) {
    const gz = ((zs[j] ?? 0) + (zs[j + 1] ?? 0)) / 2;
    railParts.push(translated(xRail, 0, railY, gz));
  }
  railParts.push(translated(zRail, -railLen / 2, railY, 0));
  const rails = mergeGeometries(railParts, false);
  xRail.dispose();
  zRail.dispose();
  railParts.forEach((g) => g.dispose());

  // Perimeter binding (only applied to the outer edges of the product) with an accent stitch.
  const bindW = 0.009;
  const bindH = SLAB_T + 0.0009;
  const bindingX = new BoxGeometry(bindW, bindH, SD + 0.002); // runs along Z, sits on an X edge
  const bindingZ = new BoxGeometry(SW + 0.002, bindH, bindW); // runs along X, sits on a Z edge
  const stitchX = new BoxGeometry(0.0008, 0.0003, SD - 0.004);
  const stitchZ = new BoxGeometry(SW - 0.004, 0.0003, 0.0008);

  const seamR = SLAB_T * 0.62;
  const seamX = new CylinderGeometry(seamR, seamR, SD - 0.004, 10); // axis along Z after rotation
  const seamZ = new CylinderGeometry(seamR, seamR, SW - 0.004, 10); // axis along X after rotation

  return {
    slab,
    cells,
    rails,
    bindingX,
    bindingZ,
    stitchX,
    stitchZ,
    seamX,
    seamZ,
    all: [slab, cells, rails, bindingX, bindingZ, stitchX, stitchZ, seamX, seamZ],
  };
}

export interface PanelNode {
  col: number;
  row: number;
  group: Group;
  railMat: MeshStandardMaterial;
  /** Grid distance to the output module — drives energy-pulse phase. */
  hops: number;
}

/**
 * Determine the rotation sign that lifts `farPoint` toward `wantUp` for a small rotation
 * about `axis` — avoids hand-derived sign errors in the hinge chains.
 */
function hingeSign(axis: Axis, farPoint: Vector3, wantUp: boolean): number {
  const test = farPoint.clone();
  const m = axis === 'x' ? new Matrix4().makeRotationX(0.05) : new Matrix4().makeRotationZ(0.05);
  test.applyMatrix4(m);
  const rose = test.y > farPoint.y;
  return rose === wantUp ? 1 : -1;
}

export class NomadGridModel extends Group {
  readonly panels: PanelNode[] = [];
  readonly connector: ConnectorModule;
  readonly anchors: Record<string, Object3D> = {};
  /** Object whose Y is adjusted so the lowest point rests on y = 0. */
  readonly body = new Group();
  private readonly hinges: Hinge[] = [];
  private readonly geo: PanelGeometry;
  private readonly mats: MaterialSet;
  private readonly bounds = new Box3();
  private deployT = -1;

  constructor(mats: MaterialSet) {
    super();
    this.mats = mats;
    this.geo = buildPanelGeometry();
    this.add(this.body);

    // Column chain: centre column is the root; ±1, ±2 hinge outward.
    const colNodes = new Map<number, Group>();
    const root = new Group();
    this.body.add(root);
    colNodes.set(0, root);

    const stripTop = 2.5 * L; // three gate-folded layers above the centre panel plane
    const stripBottom = -0.5 * L;

    for (const dir of [1, -1] as const) {
      let parent = root;
      for (let k = 1; k <= 2; k++) {
        const side = accordionSide(dir, k);
        const pivot = new Group();
        const pivotY = side > 0 ? stripTop : stripBottom;
        pivot.position.set((dir * W) / 2, pivotY, 0);
        parent.add(pivot);
        const child = new Group();
        child.position.set((dir * W) / 2, -pivotY, 0);
        pivot.add(child);
        const far = new Vector3(dir * W, -pivotY, 0);
        const wantUp = side > 0;
        const sign = hingeSign('z', far, wantUp);
        this.hinges.push({ pivot, axis: 'z', sign, phase: 'columns', order: k === 2 ? 0 : 0.7 });
        // Seam bead along the hinge line, fixed to the parent edge.
        const seam = new Mesh(this.geo.seamX, mats.binding);
        seam.rotation.x = Math.PI / 2;
        seam.position.set((dir * W) / 2, 0, 0);
        parent.add(seam);
        colNodes.set(dir * k, child);
        parent = child;
      }
    }

    // Rows inside each column: middle panel fixed, +Z (top) folds over first layer, −Z folds over second.
    for (const [col, node] of colNodes) {
      this.addPanel(node, col, 0);
      // Top row (+Z): pivot on top face at +Z edge, lands on layer 1.
      const tPivot = new Group();
      tPivot.position.set(0, L / 2, D / 2);
      node.add(tPivot);
      const tChild = new Group();
      tChild.position.set(0, -L / 2, D / 2);
      tPivot.add(tChild);
      this.hinges.push({
        pivot: tPivot,
        axis: 'x',
        sign: hingeSign('x', new Vector3(0, -L / 2, D), true),
        phase: 'rows',
        order: 1,
        window: { start: 0.45, end: 1 },
      });
      this.addPanel(tChild, col, 1);
      const tSeam = new Mesh(this.geo.seamZ, mats.binding);
      tSeam.rotation.z = Math.PI / 2;
      tSeam.position.set(0, 0, D / 2);
      node.add(tSeam);

      // Bottom row (−Z): pivot at one full layer pitch so it lands on layer 2 (a 180° flip lands at 2 × pivot height).
      const bPivot = new Group();
      bPivot.position.set(0, L, -D / 2);
      node.add(bPivot);
      const bChild = new Group();
      bChild.position.set(0, -L, -D / 2);
      bPivot.add(bChild);
      this.hinges.push({
        pivot: bPivot,
        axis: 'x',
        sign: hingeSign('x', new Vector3(0, -L, -D), true),
        phase: 'rows',
        order: 0,
        window: { start: 0, end: 0.55 },
      });
      this.addPanel(bChild, col, -1);
      const bSeam = new Mesh(this.geo.seamZ, mats.binding);
      bSeam.rotation.z = Math.PI / 2;
      bSeam.position.set(0, 0, -D / 2);
      node.add(bSeam);
    }

    // Output module on the underside of the west-edge centre panel (outer face when packed).
    const host = this.panels.find((p) => p.col === -2 && p.row === 0);
    if (!host) throw new Error('host panel missing');
    this.connector = new ConnectorModule(mats);
    this.connector.position.set(-SW / 2 + 0.05, -SLAB_T / 2, 0);
    host.group.add(this.connector);
    this.anchors.usbc = this.connector.anchors.usbc;
    this.anchors.xt60 = this.connector.anchors.xt60;
    this.anchors.led = this.connector.anchors.led;
    this.anchors.module = this.connector.anchors.module;

    // Feature anchors for annotations and camera targets.
    const mk = (parent: Object3D, x: number, y: number, z: number): Object3D => {
      const o = new Object3D();
      o.position.set(x, y, z);
      parent.add(o);
      return o;
    };
    const ne = this.panels.find((p) => p.col === 2 && p.row === 1);
    const center = this.panels.find((p) => p.col === 0 && p.row === 0);
    if (ne && center) {
      this.anchors.cornerNE = mk(ne.group, SW / 2, SLAB_T / 2, SD / 2);
      this.anchors.perimeter = mk(ne.group, SW / 2, SLAB_T / 2, 0);
      this.anchors.cell = mk(center.group, (cellLayout().xs[1] ?? 0), SLAB_T / 2 + CELL_H, cellLayout().zs[1] ?? 0);
      this.anchors.seamColumn = mk(root, W / 2, SLAB_T / 2, 0.05);
      this.anchors.seamRow = mk(root, 0.04, SLAB_T / 2, D / 2);
      this.anchors.rail = mk(center.group, 0.02, SLAB_T / 2, ((cellLayout().zs[0] ?? 0) + (cellLayout().zs[1] ?? 0)) / 2);
    }

    this.setDeploy(0);
  }

  private addPanel(parent: Group, col: number, row: number): void {
    const g = new Group();
    const slab = new Mesh(this.geo.slab, this.mats.fabric);
    slab.castShadow = true;
    slab.receiveShadow = true;
    const cells = new Mesh(this.geo.cells, this.mats.cell);
    cells.castShadow = false;
    const railMat = this.mats.makeRail();
    const rails = new Mesh(this.geo.rails, railMat);
    g.add(slab, cells, rails);

    // Perimeter binding only on the outer edges of the whole sheet.
    const addBinding = (geo: BufferGeometry, stitch: BufferGeometry, x: number, z: number, sx: number, sz: number) => {
      const b = new Mesh(geo, this.mats.binding);
      b.position.set(x, 0, z);
      const s = new Mesh(stitch, this.mats.stitch);
      s.position.set(x + sx, SLAB_T / 2 + 0.0006, z + sz);
      g.add(b, s);
    };
    if (col === -2) addBinding(this.geo.bindingX, this.geo.stitchX, -SW / 2 + 0.0035, 0, 0.0015, 0);
    if (col === 2) addBinding(this.geo.bindingX, this.geo.stitchX, SW / 2 - 0.0035, 0, -0.0015, 0);
    if (row === 1) addBinding(this.geo.bindingZ, this.geo.stitchZ, 0, SD / 2 - 0.0035, 0, -0.0015);
    if (row === -1) addBinding(this.geo.bindingZ, this.geo.stitchZ, 0, -SD / 2 + 0.0035, 0, 0.0015);

    parent.add(g);
    this.panels.push({ col, row, group: g, railMat, hops: Math.abs(col + 2) + Math.abs(row) });
  }

  /** Deployment progress 0 (packed) → 1 (fully open). Re-grounds the body so the lowest point is at y = 0. */
  setDeploy(t: number): void {
    const v = clamp01(t);
    if (v === this.deployT) return;
    this.deployT = v;
    for (const h of this.hinges) {
      let open: number;
      if (h.window) {
        // Strict sub-window inside the rows phase: bottom row clears before the top row moves.
        const p = clamp01((v - 0.46) / (1 - 0.46));
        const local = clamp01((p - h.window.start) / (h.window.end - h.window.start));
        open = local * local * (3 - 2 * local);
      } else {
        open = hingeOpen(v, h.phase, h.order);
      }
      const angle = h.sign * (1 - open) * Math.PI;
      if (h.axis === 'x') h.pivot.rotation.x = angle;
      else h.pivot.rotation.z = angle;
    }
    this.body.position.y = 0;
    this.body.updateMatrixWorld(true);
    this.bounds.setFromObject(this.body);
    // Keep the textile on the ground; the module may sink into the (opaque) ground plane when deployed.
    const moduleAllowance = v > 0.9 ? GRID.moduleHeight * 0.75 : 0;
    this.body.position.y = -this.bounds.min.y - moduleAllowance;
    this.body.updateMatrixWorld(true);
  }

  get deploy(): number {
    return this.deployT;
  }

  /** World-space bounding box of the current pose. */
  getBounds(target: Box3): Box3 {
    return target.setFromObject(this.body);
  }

  /**
   * Energy-flow visualisation: emissive pulses travel along the rails from the far panels
   * to the output module; `time` in seconds. With static=true the rails glow steadily.
   */
  setEnergy(e: EnergyState, time: number, isStatic: boolean): void {
    const load = clamp01(e.load);
    const pulse = isStatic ? 0 : 0.5 + 0.5 * Math.sin(time * 4);
    for (const p of this.panels) {
      if (load <= 0) {
        p.railMat.emissiveIntensity = 0;
        continue;
      }
      if (isStatic) {
        p.railMat.emissiveIntensity = 0.5 + load * 0.9;
      } else {
        const phase = time * 2.2 - p.hops * 0.55;
        const wave = 0.5 + 0.5 * Math.sin(phase);
        p.railMat.emissiveIntensity = (0.25 + wave * wave * 1.6) * (0.4 + load * 0.8);
      }
    }
    this.connector.setEnergy(e, pulse);
  }

  dispose(): void {
    for (const g of this.geo.all) g.dispose();
    for (const p of this.panels) p.railMat.dispose();
    this.connector.dispose();
  }
}
