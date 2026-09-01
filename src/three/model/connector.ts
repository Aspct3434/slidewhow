import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Object3D } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { MaterialSet } from './materials';
import { GRID } from './fold';

export interface EnergyState {
  /** 0..1+ share of the 180 W output in use (may exceed 1 when over capacity). */
  load: number;
  usbc: boolean;
  xt60: boolean;
  over: boolean;
}

/** Bar footprint (metres): along the edge (z), proud of the edge (x), tall (y). */
export const MODULE = { length: 0.072, depth: 0.022, height: GRID.moduleHeight, plate: 0.03, plateT: 0.0015 } as const;

/**
 * Output module: a machined bar that wraps the west edge of the sheet. A thin plate is bonded
 * to the underside; the bar sits proud of the edge with USB-C PD and XT60 facing outward, and
 * a status LED plus etched label on top. It lands on the outer face of the packed stack.
 *
 * Local origin: the west slab edge at the underside plane of the host panel (x = 0 is the edge,
 * −x is outward, y = 0 is the underside).
 */
export class ConnectorModule extends Group {
  readonly anchors: { usbc: Object3D; xt60: Object3D; led: Object3D; module: Object3D };
  private readonly ringMats: MeshStandardMaterial[];
  private readonly plain: MeshStandardMaterial;
  private readonly geometries: (BoxGeometry | CylinderGeometry | RoundedBoxGeometry)[] = [];

  constructor(mats: MaterialSet) {
    super();
    const { length: L, depth: D, height: H, plate: P, plateT: PT } = MODULE;

    // Bond plate under the sheet.
    const plateGeo = new BoxGeometry(P, PT, L);
    this.geometries.push(plateGeo);
    const plain = mats.housing.clone();
    plain.map = null;
    this.plain = plain;
    const plate = new Mesh(plateGeo, plain);
    plate.position.set(P / 2, -PT / 2, 0);
    this.add(plate);

    // Bar proud of the edge: label on the top (+y) face only.
    const barGeo = new BoxGeometry(D, H, L);
    this.geometries.push(barGeo);
    const bar = new Mesh(barGeo, [plain, plain, mats.housing, plain, plain, plain]);
    bar.position.set(-D / 2 - 0.0005, -PT + H / 2, 0);
    bar.castShadow = true;
    this.add(bar);
    // Soft chamfer read: a rounded shell slightly larger than the bar on the outer face.
    const shellGeo = new RoundedBoxGeometry(0.0024, H + 0.0012, L + 0.0016, 2, 0.0009);
    this.geometries.push(shellGeo);
    const shell = new Mesh(shellGeo, mats.binding);
    shell.position.set(-D - 0.0005, -PT + H / 2, 0);
    this.add(shell);

    const faceX = -D - 0.0022; // outer port face
    const portY = -PT + H / 2;

    // USB-C: 9 × 3.2 mm slot with an illuminated ring.
    const usbSlot = new BoxGeometry(0.0025, 0.0032, 0.009);
    const usbRing = new BoxGeometry(0.0006, 0.0052, 0.0116);
    this.geometries.push(usbSlot, usbRing);
    const usbRingMat = mats.accent.clone();
    const usb = new Mesh(usbSlot, mats.port);
    usb.position.set(faceX - 0.0004, portY, -0.016);
    const usbcRing = new Mesh(usbRing, usbRingMat);
    usbcRing.position.set(faceX - 0.0001, portY, -0.016);
    this.add(usb, usbcRing);

    // XT60: yellow shell with two pin cavities and its own ring.
    const xtShell = new BoxGeometry(0.004, 0.0068, 0.0152);
    const xtPin = new CylinderGeometry(0.0011, 0.0011, 0.003, 12);
    const xtRing = new BoxGeometry(0.0006, 0.0082, 0.0172);
    this.geometries.push(xtShell, xtPin, xtRing);
    const xtRingMat = mats.accent.clone();
    const xt = new Mesh(xtShell, mats.xt60);
    xt.position.set(faceX - 0.0012, portY, 0.012);
    const pinA = new Mesh(xtPin, mats.port);
    pinA.rotation.z = Math.PI / 2;
    pinA.position.set(faceX - 0.0026, portY, 0.012 - 0.0036);
    const pinB = pinA.clone();
    pinB.position.z = 0.012 + 0.0036;
    const xt60Ring = new Mesh(xtRing, xtRingMat);
    xt60Ring.position.set(faceX - 0.0001, portY, 0.012);
    this.add(xt, pinA, pinB, xt60Ring);

    // Status LED on the top face, toward the −z end.
    const ledGeo = new CylinderGeometry(0.0016, 0.0016, 0.0006, 16);
    this.geometries.push(ledGeo);
    const ledMat = mats.accent.clone();
    const led = new Mesh(ledGeo, ledMat);
    led.position.set(-D / 2 - 0.0005, -PT + H + 0.0002, -L / 2 + 0.008);
    this.add(led);

    this.ringMats = [usbRingMat, xtRingMat, ledMat];

    const mk = (x: number, y: number, z: number): Object3D => {
      const o = new Object3D();
      o.position.set(x, y, z);
      this.add(o);
      return o;
    };
    this.anchors = {
      usbc: mk(faceX - 0.002, portY, -0.016),
      xt60: mk(faceX - 0.003, portY, 0.012),
      led: mk(-D / 2 - 0.0005, -PT + H + 0.001, -L / 2 + 0.008),
      module: mk(-D / 2, -PT + H / 2, 0),
    };
  }

  setEnergy(e: EnergyState, pulse: number): void {
    const [usb, xt, led] = this.ringMats;
    if (!usb || !xt || !led) return;
    usb.emissiveIntensity = e.usbc ? 1.4 + pulse * 0.8 : 0;
    xt.emissiveIntensity = e.xt60 ? 1.4 + pulse * 0.8 : 0;
    // LED: steady when active, breathing when overloaded; colour is never the only cue (UI text carries state).
    led.emissiveIntensity = e.load > 0 ? (e.over ? 1 + pulse * 2 : 1.6) : 0.25;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.ringMats) m.dispose();
    this.plain.dispose();
  }
}
