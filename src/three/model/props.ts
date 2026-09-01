import {
  BoxGeometry,
  BufferGeometry,
  Color,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  ShadowMaterial,
  Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export type Theme = 'light' | 'dark';

/**
 * Ground: an unlit, exactly-coloured plane that matches the page background (hides anything
 * below y = 0), a shadow catcher, and an optional 100 mm survey grid.
 */
export class Ground extends Group {
  private readonly fill: MeshBasicMaterial;
  private readonly shadow: ShadowMaterial;
  private readonly gridMat: LineBasicMaterial;
  private readonly grid: LineSegments;
  private readonly geometries: BufferGeometry[] = [];

  constructor() {
    super();
    const plane = new PlaneGeometry(12, 12);
    this.geometries.push(plane);
    this.fill = new MeshBasicMaterial({ color: 0xf3f1eb, toneMapped: false });
    const fillMesh = new Mesh(plane, this.fill);
    fillMesh.rotation.x = -Math.PI / 2;
    fillMesh.position.y = -0.0004;
    this.add(fillMesh);

    this.shadow = new ShadowMaterial({ opacity: 0.32, transparent: true });
    const shadowMesh = new Mesh(plane, this.shadow);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.receiveShadow = true;
    this.add(shadowMesh);

    const pts: number[] = [];
    const half = 1.6;
    const step = 0.1;
    for (let i = -half; i <= half + 1e-6; i += step) {
      pts.push(-half, 0, i, half, 0, i);
      pts.push(i, 0, -half, i, 0, half);
    }
    const gridGeo = new BufferGeometry();
    gridGeo.setAttribute('position', new Float32BufferAttribute(pts, 3));
    this.geometries.push(gridGeo);
    this.gridMat = new LineBasicMaterial({ color: 0x17181a, transparent: true, opacity: 0.1 });
    this.grid = new LineSegments(gridGeo, this.gridMat);
    this.grid.position.y = 0.0002;
    this.grid.visible = false;
    this.add(this.grid);
  }

  setBackground(hex: string, theme: Theme): void {
    this.fill.color.set(hex);
    this.shadow.opacity = theme === 'dark' ? 0.55 : 0.3;
    this.gridMat.color.set(theme === 'dark' ? 0xf3f1eb : 0x17181a);
    this.gridMat.opacity = theme === 'dark' ? 0.12 : 0.1;
  }

  setGrid(visible: boolean): void {
    this.grid.visible = visible;
  }

  dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.fill.dispose();
    this.shadow.dispose();
    this.gridMat.dispose();
  }
}

/** Dashed silhouette of a conventional rigid 100 W glass panel (1050 × 530 × 35 mm) for scale contrast. */
export class GhostPanel extends LineSegments<EdgesGeometry, LineDashedMaterial> {
  constructor(color = 0x17181a) {
    const box = new BoxGeometry(1.05, 0.035, 0.53);
    const edges = new EdgesGeometry(box);
    box.dispose();
    super(edges, new LineDashedMaterial({ color, dashSize: 0.02, gapSize: 0.012, transparent: true, opacity: 0.55 }));
    this.computeLineDistances();
    this.position.y = 0.035 / 2;
  }

  setColor(color: number): void {
    this.material.color.set(color);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** A4 field notebook (297 × 210 × 16 mm) placed beside the packed product as a scale reference. */
export class Notebook extends Group {
  private readonly geos: BufferGeometry[] = [];
  private readonly mats: MeshStandardMaterial[] = [];

  constructor() {
    super();
    const pages = new RoundedBoxGeometry(0.208, 0.013, 0.295, 2, 0.002);
    const cover = new RoundedBoxGeometry(0.212, 0.0015, 0.299, 2, 0.001);
    const band = new BoxGeometry(0.008, 0.0165, 0.301);
    this.geos.push(pages, cover, band);
    const pageMat = new MeshStandardMaterial({ color: 0xe6e1d6, roughness: 0.9 });
    const coverMat = new MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.6 });
    const bandMat = new MeshStandardMaterial({ color: 0xf2b400, roughness: 0.6 });
    this.mats.push(pageMat, coverMat, bandMat);
    const p = new Mesh(pages, pageMat);
    p.position.y = 0.0015 + 0.0065;
    p.castShadow = true;
    const cTop = new Mesh(cover, coverMat);
    cTop.position.y = 0.0015 + 0.013 + 0.00075;
    cTop.castShadow = true;
    const cBottom = new Mesh(cover, coverMat);
    cBottom.position.y = 0.00075;
    const b = new Mesh(band, bandMat);
    b.position.set(0.06, 0.00825, 0);
    this.add(p, cTop, cBottom, b);
  }

  dispose(): void {
    this.geos.forEach((g) => g.dispose());
    this.mats.forEach((m) => m.dispose());
  }
}

/**
 * Technical dimension line: extension lines, a measurement line and end ticks.
 * The numeric label lives in the DOM (see annotations) anchored at `labelAnchor`.
 */
export class DimensionLine extends Group {
  readonly labelAnchor = new Group();
  private readonly geo = new BufferGeometry();
  private readonly mat: LineBasicMaterial;

  constructor(color = 0x17181a) {
    super();
    this.mat = new LineBasicMaterial({ color, transparent: true, opacity: 0.85 });
    this.geo.setAttribute('position', new Float32BufferAttribute(new Float32Array(3 * 12), 3));
    this.add(new LineSegments(this.geo, this.mat));
    this.add(this.labelAnchor);
  }

  /** Measure from a to b, drawn offset by `offset` (perpendicular vector), ticks of `tick` length. */
  set(a: Vector3, b: Vector3, offset: Vector3, tick = 0.02): void {
    const a2 = a.clone().add(offset);
    const b2 = b.clone().add(offset);
    const dir = offset.clone().normalize().multiplyScalar(tick / 2);
    const pts = [
      // extension lines
      a, a2.clone().add(dir), b, b2.clone().add(dir),
      // measurement line
      a2, b2,
      // end ticks
      a2.clone().sub(dir), a2.clone().add(dir), b2.clone().sub(dir), b2.clone().add(dir),
      // centre tick (small)
      a2.clone().lerp(b2, 0.5).sub(dir.clone().multiplyScalar(0.3)),
      a2.clone().lerp(b2, 0.5).add(dir.clone().multiplyScalar(0.3)),
    ];
    const arr = this.geo.getAttribute('position') as Float32BufferAttribute;
    pts.forEach((p, i) => arr.setXYZ(i, p.x, p.y, p.z));
    arr.needsUpdate = true;
    this.geo.computeBoundingSphere();
    this.labelAnchor.position.copy(a2).lerp(b2, 0.5).add(dir);
  }

  setColor(color: number): void {
    this.mat.color.set(color);
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

/** Simple polyline (used for the energy path trace and leader lines inside 3D). */
export class Polyline extends Line<BufferGeometry, LineBasicMaterial> {
  constructor(points: Vector3[], color: number | Color) {
    super(new BufferGeometry().setFromPoints(points), new LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
  }
  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
