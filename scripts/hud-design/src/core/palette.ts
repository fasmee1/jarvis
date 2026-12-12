import { Color } from 'three';

/** Reference palette (sRGB hex). Colors are converted to linear by THREE.Color. */
export const PALETTE = {
  bg: '#02080B',
  navy: '#06151B',
  teal: '#082A30',
  cyan: '#55E9E8',
  brightCyan: '#A4FFFF',
  white: '#E8FFFF',
  red: '#FF1028',
  deepRed: '#8D071B',
} as const;

export type Hue = 'cyan' | 'bright' | 'white' | 'red' | 'deepRed' | 'teal' | 'navy';

const HUE_HEX: Record<Hue, string> = {
  cyan: PALETTE.cyan,
  bright: PALETTE.brightCyan,
  white: PALETTE.white,
  red: PALETTE.red,
  deepRed: PALETTE.deepRed,
  teal: PALETTE.teal,
  navy: PALETTE.navy,
};

export const hueColor = (h: Hue) => new Color(HUE_HEX[h]);
export const color = (hex: string) => new Color(hex);
