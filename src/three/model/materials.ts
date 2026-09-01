import {
  CanvasTexture,
  Color,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
} from 'three';

export const PALETTE = {
  carbon: 0x17181a,
  fabric: 0x1f2124,
  binding: 0x35383c,
  cell: 0x0b1020,
  cellFinger: '#b8bfc9',
  accent: 0xf2b400,
  accentEmissive: 0xffb000,
  housing: 0x22252a,
  port: 0x0a0a0b,
  offWhite: 0xf3f1eb,
  copper: 0xb87333,
} as const;

/** Small procedural textures keep the bundle asset-free and GPU memory tiny. */
function makeCanvas(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return { canvas, ctx };
}

/** Woven ripstop pattern used as a bump map on the textile core. */
export function makeWeaveBump(): Texture {
  const size = 128;
  const { canvas, ctx } = makeCanvas(size);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const odd = ((x / cell + y / cell) | 0) % 2 === 0;
      ctx.fillStyle = odd ? '#8c8c8c' : '#747474';
      ctx.fillRect(x, y, cell, cell);
      ctx.fillStyle = odd ? '#9a9a9a' : '#6a6a6a';
      ctx.fillRect(x + 1, y + 1, cell - 2, 2);
    }
  }
  // Ripstop reinforcement threads every 32 px.
  ctx.fillStyle = '#a4a4a4';
  for (let i = 0; i < size; i += 32) {
    ctx.fillRect(i, 0, 1, size);
    ctx.fillRect(0, i, size, 1);
  }
  const tex = new CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.repeat.set(14, 11);
  tex.anisotropy = 4;
  return tex;
}

/** Monocrystalline cell face: dark substrate, fine silver fingers, two busbars. */
export function makeCellMap(): Texture {
  const size = 128;
  const { canvas, ctx } = makeCanvas(size);
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#111a3a');
  grad.addColorStop(1, '#080c1c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = 'rgba(190, 200, 214, 0.55)';
  for (let y = 5; y < size; y += 8) ctx.fillRect(4, y, size - 8, 1);
  ctx.fillStyle = '#cfd5dd';
  ctx.fillRect(Math.round(size * 0.33), 2, 2, size - 4);
  ctx.fillRect(Math.round(size * 0.66), 2, 2, size - 4);
  // Chamfered corners typical of mono cells.
  ctx.fillStyle = '#101010';
  const c = 10;
  for (const [x, y] of [
    [0, 0],
    [size, 0],
    [0, size],
    [size, size],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x === 0 ? c : size - c, y);
    ctx.lineTo(x, y === 0 ? c : size - c);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Laser-etched label on the output module. */
export function makeLabelMap(lines: string[]): Texture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.fillStyle = '#22252a';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#c9cdd3';
  ctx.font = '600 22px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'top';
  lines.forEach((line, i) => ctx.fillText(line, 14, 16 + i * 30));
  ctx.fillStyle = '#f2b400';
  ctx.fillRect(14, h - 18, 60, 4);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

export interface MaterialSet {
  fabric: MeshStandardMaterial;
  backing: MeshStandardMaterial;
  binding: MeshStandardMaterial;
  stitch: MeshStandardMaterial;
  cell: MeshPhysicalMaterial;
  conductor: MeshStandardMaterial;
  housing: MeshStandardMaterial;
  port: MeshStandardMaterial;
  xt60: MeshStandardMaterial;
  accent: MeshStandardMaterial;
  /** Factory for the per-panel emissive rail material (energy-flow animation). */
  makeRail: () => MeshStandardMaterial;
  dispose: () => void;
}

export function createMaterials(): MaterialSet {
  const weave = makeWeaveBump();
  const cellMap = makeCellMap();
  const label = makeLabelMap(['NOMAD GRID', '180W · IP67', 'PD 140W · XT60']);

  const fabric = new MeshStandardMaterial({
    color: PALETTE.fabric,
    roughness: 0.96,
    metalness: 0,
    bumpMap: weave,
    bumpScale: 0.6,
  });
  const backing = new MeshStandardMaterial({
    color: 0x2a2d31,
    roughness: 0.55,
    metalness: 0.05,
  });
  const binding = new MeshStandardMaterial({ color: PALETTE.binding, roughness: 0.85 });
  const stitch = new MeshStandardMaterial({ color: PALETTE.accent, roughness: 0.6 });
  const cell = new MeshPhysicalMaterial({
    color: 0xffffff,
    map: cellMap,
    roughness: 0.3,
    metalness: 0.25,
    clearcoat: 0.8,
    clearcoatRoughness: 0.12,
    envMapIntensity: 0.9,
  });
  const conductor = new MeshStandardMaterial({
    color: PALETTE.copper,
    roughness: 0.35,
    metalness: 0.9,
  });
  const housing = new MeshStandardMaterial({
    color: PALETTE.housing,
    roughness: 0.5,
    metalness: 0.2,
    map: label,
  });
  const port = new MeshStandardMaterial({ color: PALETTE.port, roughness: 0.4, metalness: 0.6 });
  const xt60 = new MeshStandardMaterial({ color: PALETTE.accent, roughness: 0.55 });
  const accent = new MeshStandardMaterial({
    color: PALETTE.accent,
    emissive: new Color(PALETTE.accentEmissive),
    emissiveIntensity: 0,
    roughness: 0.5,
  });

  const rails: MeshStandardMaterial[] = [];
  const makeRail = (): MeshStandardMaterial => {
    const m = new MeshStandardMaterial({
      color: 0x6d7480,
      emissive: new Color(PALETTE.accentEmissive),
      emissiveIntensity: 0,
      roughness: 0.4,
      metalness: 0.7,
    });
    rails.push(m);
    return m;
  };

  const all = [fabric, backing, binding, stitch, cell, conductor, housing, port, xt60, accent];
  return {
    fabric,
    backing,
    binding,
    stitch,
    cell,
    conductor,
    housing,
    port,
    xt60,
    accent,
    makeRail,
    dispose: () => {
      for (const m of [...all, ...rails]) m.dispose();
      weave.dispose();
      cellMap.dispose();
      label.dispose();
    },
  };
}
