/**
 * Field energy planner — pure calculations.
 *
 * Model: the user picks device types, how many units of each they carry and how many
 * full charges per day each unit needs. Demand is expressed in watt-hours per day and
 * compared against what a 180 W surface harvests under a chosen sky. Power (watts) is
 * checked separately: the chargers that run at the same time must fit the 180 W output
 * and the per-port budgets.
 */

export type Port = 'usbc' | 'xt60';

export interface Device {
  id: string;
  name: string;
  /** Energy stored per unit, watt-hours. */
  wh: number;
  /** Power drawn from the panel while this device charges (charger input), watts. */
  chargeW: number;
  port: Port;
  unit: string;
  note: string;
}

export const DEVICES: readonly Device[] = [
  {
    id: 'laptop',
    name: 'Laptop',
    wh: 70,
    chargeW: 65,
    port: 'usbc',
    unit: 'laptop',
    note: '70 Wh battery, 65 W USB-C PD charging',
  },
  {
    id: 'camera',
    name: 'Camera batteries',
    wh: 16,
    chargeW: 18,
    port: 'usbc',
    unit: 'battery',
    note: '16 Wh mirrorless pack, USB-C dual charger at 18 W',
  },
  {
    id: 'drone',
    name: 'Drone batteries',
    wh: 77,
    chargeW: 65,
    port: 'xt60',
    unit: 'battery',
    note: '77 Wh flight battery via XT60 field charger at 65 W',
  },
  {
    id: 'phone',
    name: 'Phone',
    wh: 18,
    chargeW: 25,
    port: 'usbc',
    unit: 'phone',
    note: '18 Wh, 25 W USB-C PD',
  },
  {
    id: 'light',
    name: 'Field lights',
    wh: 98,
    chargeW: 60,
    port: 'xt60',
    unit: 'V-mount pack',
    note: '98 Wh V-mount pack feeding LED panels, XT60 charger at 60 W',
  },
];

export type SkyId = 'clear' | 'mixed' | 'overcast';

export interface Sky {
  id: SkyId;
  label: string;
  /** Equivalent hours of rated output per day (peak-sun hours). */
  hours: number;
  note: string;
}

export const SKIES: readonly Sky[] = [
  { id: 'clear', label: 'Clear, high sun', hours: 5.5, note: 'Alpine or desert sky, panel re-aimed twice a day' },
  { id: 'mixed', label: 'Mixed cloud', hours: 3.8, note: 'Typical temperate day, some cumulus' },
  { id: 'overcast', label: 'Overcast', hours: 1.8, note: 'Flat grey sky; output drops to 25–35 %' },
];

export const PANEL = {
  peakW: 180,
  usbcMaxW: 140,
  xt60MaxW: 180,
  /** Real-world derating: temperature, angle, soiling, MPPT losses. */
  derate: 0.8,
  /** Charger + battery round-trip efficiency. */
  chargeEfficiency: 0.88,
} as const;

export interface Selection {
  id: string;
  qty: number;
  /** Full charges per unit per day. */
  sessions: number;
}

export type Verdict = 'empty' | 'fits' | 'tight' | 'exceeds';

export interface DeviceLine {
  device: Device;
  qty: number;
  sessions: number;
  /** Watt-hours per day for this line, including charging losses. */
  wh: number;
  /** Watts drawn while one unit of this line charges. */
  w: number;
}

export interface PlanResult {
  lines: DeviceLine[];
  demandWh: number;
  harvestWh: number;
  /** Concurrent charger draw with one unit of every selected type charging together. */
  concurrentW: number;
  usbcW: number;
  xt60W: number;
  /** Share of the 180 W output in use (may exceed 1). */
  loadRatio: number;
  /** Share of the daily harvest consumed (may exceed 1). */
  energyRatio: number;
  /** Hours of rated sun needed to replenish the selection. */
  hoursToReplenish: number;
  verdict: Verdict;
  /** Short, plain-language reasons; the first line is the headline. */
  reasons: string[];
  /** True when the USB-C PD budget (140 W) is exceeded by the USB-C devices alone. */
  usbcOver: boolean;
  usesUsbc: boolean;
  usesXt60: boolean;
}

const round = (v: number, d = 0): number => {
  const f = 10 ** d;
  return Math.round(v * f) / f;
};

export function plan(selection: readonly Selection[], skyId: SkyId): PlanResult {
  const sky = SKIES.find((s) => s.id === skyId) ?? SKIES[0]!;
  const lines: DeviceLine[] = [];
  for (const sel of selection) {
    const device = DEVICES.find((d) => d.id === sel.id);
    if (!device || sel.qty <= 0 || sel.sessions <= 0) continue;
    const wh = (sel.qty * sel.sessions * device.wh) / PANEL.chargeEfficiency;
    lines.push({ device, qty: sel.qty, sessions: sel.sessions, wh, w: device.chargeW });
  }

  const demandWh = round(lines.reduce((a, l) => a + l.wh, 0));
  const harvestWh = round(PANEL.peakW * sky.hours * PANEL.derate);
  const usbcW = lines.filter((l) => l.device.port === 'usbc').reduce((a, l) => a + l.w, 0);
  const xt60W = lines.filter((l) => l.device.port === 'xt60').reduce((a, l) => a + l.w, 0);
  const concurrentW = usbcW + xt60W;
  const loadRatio = concurrentW / PANEL.peakW;
  const energyRatio = harvestWh > 0 ? demandWh / harvestWh : 0;
  const effectiveW = Math.min(PANEL.peakW, Math.max(concurrentW, 1));
  const hoursToReplenish = demandWh > 0 ? round(demandWh / (effectiveW * PANEL.derate), 1) : 0;
  const usbcOver = usbcW > PANEL.usbcMaxW;

  let verdict: Verdict;
  const reasons: string[] = [];
  if (lines.length === 0) {
    verdict = 'empty';
    reasons.push('Add devices to see whether a day of sun covers them.');
  } else if (loadRatio > 1) {
    verdict = 'exceeds';
    reasons.push(
      `Charging everything at once asks for ${Math.round(concurrentW)} W — ${Math.round((loadRatio - 1) * 100)} % over the 180 W output. Devices will charge in rotation or at reduced rate.`,
    );
  } else if (energyRatio > 1) {
    verdict = 'exceeds';
    reasons.push(
      `A ${sky.label.toLowerCase()} day harvests about ${harvestWh} Wh; this kit needs ${demandWh} Wh. Expect a ${Math.round((energyRatio - 1) * 100)} % shortfall without a battery buffer or a second surface.`,
    );
  } else if (energyRatio > 0.8 || loadRatio > 0.85) {
    verdict = 'tight';
    reasons.push(
      `Within budget, but close: ${Math.round(energyRatio * 100)} % of the day's harvest and ${Math.round(loadRatio * 100)} % of peak output. Cloud cover or a shaded site will leave something uncharged.`,
    );
  } else {
    verdict = 'fits';
    reasons.push(
      `Comfortable. This kit uses ${Math.round(energyRatio * 100)} % of a ${sky.label.toLowerCase()} day and ${Math.round(loadRatio * 100)} % of peak output.`,
    );
  }
  if (usbcOver) {
    reasons.push(
      `USB-C devices alone draw ${Math.round(usbcW)} W; the PD port delivers up to 140 W, so USB-C loads will share or queue.`,
    );
  }
  if (lines.length > 0) {
    reasons.push(`Replenishing the full set needs about ${hoursToReplenish} h of rated sun at the current draw.`);
  }

  return {
    lines,
    demandWh,
    harvestWh,
    concurrentW,
    usbcW,
    xt60W,
    loadRatio,
    energyRatio,
    hoursToReplenish,
    verdict,
    reasons,
    usbcOver,
    usesUsbc: usbcW > 0,
    usesXt60: xt60W > 0,
  };
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  empty: 'No devices selected',
  fits: 'Fits the surface',
  tight: 'Near capacity',
  exceeds: 'Exceeds capacity',
};
