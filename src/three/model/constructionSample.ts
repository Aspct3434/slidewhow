import { BoxGeometry, BufferGeometry, Group, Matrix4, Mesh, MeshPhysicalMaterial, Object3D } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MaterialSet } from './materials';

/**
 * A 135 × 135 mm section coupon of the laminate, with each layer's thickness exaggerated ×3
 * so the stack is legible at product scale. Layers separate vertically with `setExplode`.
 */
export class ConstructionSample extends Group {
  readonly stack: { name: string; group: Group; anchor: Object3D; thickness: number }[] = [];
  private readonly geos: BufferGeometry[] = [];
  private readonly glazing: MeshPhysicalMaterial;
  private explodeT = -1;

  constructor(mats: MaterialSet) {
    super();
    const S = 0.135;
    const X = 3; // exaggeration factor

    const layer = (name: string, thickness: number): Group => {
      const g = new Group();
      const anchor = new Object3D();
      anchor.position.set(S / 2, thickness / 2, -S / 2 + 0.01);
      g.add(anchor);
      this.add(g);
      this.stack.push({ name, group: g, anchor, thickness });
      return g;
    };

    // 4 — Protective backing (TPU laminate).
    const backingT = 0.0006 * X;
    const backingGeo = new RoundedBoxGeometry(S, backingT, S, 2, backingT * 0.4);
    this.geos.push(backingGeo);
    const backing = layer('backing', backingT);
    const backingMesh = new Mesh(backingGeo, mats.backing);
    backingMesh.castShadow = true;
    backingMesh.position.y = backingT / 2;
    backing.add(backingMesh);

    // 3 — Woven textile core.
    const coreT = 0.0012 * X;
    const coreGeo = new RoundedBoxGeometry(S, coreT, S, 2, coreT * 0.3);
    this.geos.push(coreGeo);
    const core = layer('core', coreT);
    const coreMesh = new Mesh(coreGeo, mats.fabric);
    coreMesh.castShadow = true;
    coreMesh.position.y = coreT / 2;
    core.add(coreMesh);

    // 2 — Conductor mesh: copper collector grid printed on the core.
    const condT = 0.0004 * X;
    const cond = layer('conductor', condT);
    const parts: BufferGeometry[] = [];
    const bar = new BoxGeometry(S - 0.012, condT, 0.0022);
    const stub = new BoxGeometry(0.0022, condT, S - 0.012);
    for (let i = 0; i < 4; i++) {
      const z = -S / 2 + 0.014 + i * ((S - 0.028) / 3);
      parts.push(bar.clone().applyMatrix4(new Matrix4().makeTranslation(0, condT / 2, z)));
    }
    for (let i = 0; i < 3; i++) {
      const x = -S / 2 + 0.014 + i * ((S - 0.028) / 2);
      parts.push(stub.clone().applyMatrix4(new Matrix4().makeTranslation(x, condT / 2, 0)));
    }
    const condGeo = mergeGeometries(parts, false);
    bar.dispose();
    stub.dispose();
    parts.forEach((p) => p.dispose());
    this.geos.push(condGeo);
    cond.add(new Mesh(condGeo, mats.conductor));

    // 1 — Photovoltaic cells under an ETFE glazing film.
    const cellT = 0.00035 * X;
    const glazeT = 0.0004 * X;
    const pv = layer('pv', cellT + glazeT);
    const cellSize = 0.0615;
    const gap = 0.004;
    const cellGeo = new BoxGeometry(cellSize, cellT, cellSize);
    const cellParts: BufferGeometry[] = [];
    for (const x of [-(cellSize + gap) / 2, (cellSize + gap) / 2])
      for (const z of [-(cellSize + gap) / 2, (cellSize + gap) / 2])
        cellParts.push(cellGeo.clone().applyMatrix4(new Matrix4().makeTranslation(x, cellT / 2, z)));
    const cellsGeo = mergeGeometries(cellParts, false);
    cellGeo.dispose();
    cellParts.forEach((p) => p.dispose());
    this.geos.push(cellsGeo);
    pv.add(new Mesh(cellsGeo, mats.cell));
    const glazeGeo = new RoundedBoxGeometry(S, glazeT, S, 2, glazeT * 0.4);
    this.geos.push(glazeGeo);
    this.glazing = new MeshPhysicalMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.22,
      roughness: 0.08,
      metalness: 0,
      clearcoat: 1,
      depthWrite: false,
    });
    const glaze = new Mesh(glazeGeo, this.glazing);
    glaze.position.y = cellT + glazeT / 2;
    pv.add(glaze);

    this.setExplode(0);
  }

  /** 0 = laminated, 1 = fully separated (layers spaced 32 mm apart). */
  setExplode(t: number): void {
    const v = Math.min(1, Math.max(0, t));
    if (v === this.explodeT) return;
    this.explodeT = v;
    let y = 0;
    this.stack.forEach((l, i) => {
      l.group.position.y = y + i * v * 0.032;
      y += l.thickness;
    });
  }

  get explode(): number {
    return this.explodeT;
  }

  dispose(): void {
    this.geos.forEach((g) => g.dispose());
    this.glazing.dispose();
  }
}
