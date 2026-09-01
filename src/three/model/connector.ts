import { BoxGeometry, CylinderGeometry, Group, Mesh, Object3D } from 'three';
import type { MaterialSet } from './materials';
import { GRID } from './fold';

export interface EnergyState {
  /** 0..1+ share of the 180 W output in use (may exceed 1 when over capacity). */
  load: number;
  usbc: boolean;
  xt60: boolean;
  over: boolean;
}

/**
 * Output module on the underside of the west-edge centre panel: USB-C PD and XT60
 * ports face outward from the sheet edge, status LED and etched label on the outer face.
 */
export class ConnectorModule extends Group {
  readonly anchors: { usbc: Object3D; xt60: Object3D; led: Object3D; module: Object3D };
  private readonly usbcRing: Mesh;
  private readonly xt60Ring: Mesh;
  private readonly led: Mesh;
  private readonly plain;
  private readonly geometries: (BoxGeometry | CylinderGeometry)[] = [];
  private readonly ringMats;

  constructor(mats: MaterialSet) {
    super();
    const W = 0.072;
    const H = GRID.moduleHeight;
    const D = 0.046;
    const box = new BoxGeometry(W, H, D);
    this.geometries.push(box);
    // Label only on the outer (−Y) face; plain housing elsewhere.
    const plain = mats.housing.clone();
    plain.map = null;
    this.plain = plain;
    const body = new Mesh(box, [plain, plain, plain, mats.housing, plain, plain]);
    body.position.y = -H / 2;
    body.castShadow = true;
    this.add(body);

    // Chamfered bezel plate around the port face so the housing reads as machined, not boxy.
    const bezel = new BoxGeometry(0.002, H + 0.0016, D + 0.003);
    this.geometries.push(bezel);
    const bezelMesh = new Mesh(bezel, mats.binding);
    bezelMesh.position.set(-W / 2 - 0.0005, -H / 2, 0);
    this.add(bezelMesh);

    const faceX = -W / 2 - 0.0016;
    const portY = -H / 2;

    // USB-C: 9 × 3.2 mm slot with an illuminated ring.
    const usbSlot = new BoxGeometry(0.0025, 0.0032, 0.009);
    const usbRing = new BoxGeometry(0.0006, 0.0048, 0.0112);
    this.geometries.push(usbSlot, usbRing);
    const usbRingMat = mats.accent.clone();
    const usb = new Mesh(usbSlot, mats.port);
    usb.position.set(faceX - 0.0004, portY, -0.011);
    this.usbcRing = new Mesh(usbRing, usbRingMat);
    this.usbcRing.position.set(faceX - 0.0002, portY, -0.011);
    this.add(usb, this.usbcRing);

    // XT60: yellow shell with two pin cavities.
    const xtShell = new BoxGeometry(0.004, 0.0064, 0.0148);
    const xtPin = new CylinderGeometry(0.0011, 0.0011, 0.003, 12);
    const xtRing = new BoxGeometry(0.0006, 0.0078, 0.0166);
    this.geometries.push(xtShell, xtPin, xtRing);
    const xtRingMat = mats.accent.clone();
    const xt = new Mesh(xtShell, mats.xt60);
    xt.position.set(faceX - 0.0012, portY, 0.011);
    const pinA = new Mesh(xtPin, mats.port);
    pinA.rotation.z = Math.PI / 2;
    pinA.position.set(faceX - 0.0026, portY, 0.011 - 0.0036);
    const pinB = pinA.clone();
    pinB.position.z = 0.011 + 0.0036;
    this.xt60Ring = new Mesh(xtRing, xtRingMat);
    this.xt60Ring.position.set(faceX - 0.0002, portY, 0.011);
    this.add(xt, pinA, pinB, this.xt60Ring);

    // Status LED on the outer face.
    const ledGeo = new CylinderGeometry(0.0016, 0.0016, 0.0006, 16);
    this.geometries.push(ledGeo);
    this.led = new Mesh(ledGeo, mats.accent.clone());
    this.led.position.set(W / 2 - 0.008, -H - 0.0002, -D / 2 + 0.007);
    this.add(this.led);

    this.ringMats = [usbRingMat, xtRingMat, this.led.material as typeof usbRingMat];

    const mk = (x: number, y: number, z: number): Object3D => {
      const o = new Object3D();
      o.position.set(x, y, z);
      this.add(o);
      return o;
    };
    this.anchors = {
      usbc: mk(faceX - 0.002, portY, -0.011),
      xt60: mk(faceX - 0.003, portY, 0.011),
      led: mk(W / 2 - 0.008, -H - 0.001, -D / 2 + 0.007),
      module: mk(0, -H / 2, 0),
    };
  }

  setEnergy(e: EnergyState, pulse: number): void {
    const [usb, xt, led] = this.ringMats;
    if (!usb || !xt || !led) return;
    usb.emissiveIntensity = e.usbc ? 1.4 + pulse * 0.8 : 0;
    xt.emissiveIntensity = e.xt60 ? 1.4 + pulse * 0.8 : 0;
    // LED: steady when active, breathing when overloaded; colour is not the only cue (UI text/labels carry state).
    led.emissiveIntensity = e.load > 0 ? (e.over ? 1 + pulse * 2 : 1.6) : 0.25;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.ringMats) m.dispose();
    this.plain.dispose();
  }
}
