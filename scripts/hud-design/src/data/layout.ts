/**
 * Measured layout of the blueprint, in reference pixels (1695×928, core at
 * 836,478). Quadrant-symmetric parts are authored once (top-left) and
 * mirrored; asymmetric details are listed explicitly with `m: 'none'`.
 */
import type { Mirror, V2 } from '../core/coords';
import type { Hue } from '../core/palette';

export interface PathDef {
  pts: V2[];
  hue: Hue;
  /** width in reference px */
  w: number;
  /** base intensity */
  i: number;
  m: Mirror;
  /** 0..1 signal likelihood */
  sig?: number;
  /** signal speed multiplier (negative = flows the other way) */
  spd?: number;
  closed?: boolean;
  soft?: boolean;
  z?: number;
}

export type Shape =
  | 'rect'
  | 'frame'
  | 'dot'
  | 'tri'
  | 'capsule'
  | 'bracket'
  | 'bokeh'
  | 'cell'
  | 'cross'
  | 'pill'
  | 'softrect';

export const SHAPE_ID: Record<Shape, number> = {
  rect: 0,
  frame: 1,
  dot: 2,
  tri: 3,
  capsule: 4,
  bracket: 5,
  bokeh: 6,
  cell: 7,
  cross: 8,
  pill: 9,
  softrect: 10,
};

export interface IndicatorDef {
  p: V2;
  /** size in reference px [w, h] */
  s: V2;
  hue: Hue;
  shape: Shape;
  m: Mirror;
  i?: number;
  /** 0 steady, 1 blink, 2 data update, 3 pulse */
  blink?: number;
  /** degrees */
  rot?: number;
  z?: number;
}

// ───────────────────────────── circuit paths ─────────────────────────────
export const PATHS: PathDef[] = [
  // big rounded frame brackets (top-left → mirrored into all four corners)
  { pts: [[150, 44], [628, 44], [668, 84], [668, 192]], hue: 'cyan', w: 4, i: 0.85, m: 'xy', sig: 0.6, spd: 1 },
  { pts: [[182, 60], [620, 60], [652, 92], [652, 178]], hue: 'cyan', w: 1.6, i: 0.35, m: 'xy' },
  // vertical channels framing the central bus
  { pts: [[712, 0], [712, 210], [650, 272]], hue: 'cyan', w: 3, i: 0.8, m: 'xy', sig: 0.8, spd: 1.2 },
  { pts: [[742, 0], [742, 150], [764, 172]], hue: 'cyan', w: 1.6, i: 0.4, m: 'xy', sig: 0.3 },
  { pts: [[790, 40], [790, 120]], hue: 'cyan', w: 1.2, i: 0.25, m: 'xy' },
  // long horizontal data bus with stepped bevel
  { pts: [[0, 352], [398, 352], [416, 334], [462, 334], [480, 352], [612, 352]], hue: 'cyan', w: 3, i: 0.85, m: 'xy', sig: 1, spd: 1.4 },
  { pts: [[0, 365], [372, 365]], hue: 'cyan', w: 1.4, i: 0.3, m: 'xy' },
  { pts: [[40, 300], [338, 300], [370, 268], [470, 268]], hue: 'cyan', w: 1.6, i: 0.3, m: 'xy', sig: 0.4 },
  { pts: [[250, 140], [418, 140], [440, 162], [440, 232]], hue: 'cyan', w: 1.6, i: 0.3, m: 'xy', sig: 0.3 },
  { pts: [[592, 398], [640, 398], [662, 420]], hue: 'cyan', w: 2, i: 0.6, m: 'xy' },
  { pts: [[505, 432], [598, 432], [622, 456], [688, 456]], hue: 'cyan', w: 2, i: 0.55, m: 'xy', sig: 0.8, spd: 1.1 },
  { pts: [[260, 412], [330, 412], [350, 432], [420, 432]], hue: 'cyan', w: 1.4, i: 0.3, m: 'xy', sig: 0.3 },
  { pts: [[560, 250], [610, 250], [640, 280]], hue: 'cyan', w: 1.4, i: 0.35, m: 'xy' },
  { pts: [[330, 196], [395, 196], [420, 220], [420, 300]], hue: 'cyan', w: 1.2, i: 0.22, m: 'xy' },
  { pts: [[60, 120], [60, 250], [90, 280]], hue: 'cyan', w: 1.2, i: 0.2, m: 'xy' },

  // red signal network
  { pts: [[170, 0], [170, 432]], hue: 'red', w: 3, i: 0.95, m: 'xy', sig: 0.7, spd: 1 },
  { pts: [[158, 0], [158, 70]], hue: 'red', w: 1.4, i: 0.5, m: 'xy' },
  { pts: [[480, 138], [480, 346], [500, 366], [592, 366], [618, 392]], hue: 'red', w: 3, i: 1, m: 'xy', sig: 1, spd: 1.2 },
  { pts: [[550, 162], [550, 322], [574, 346], [630, 346]], hue: 'red', w: 2.4, i: 0.9, m: 'xy', sig: 0.8 },
  { pts: [[378, 376], [460, 376], [476, 392], [560, 392]], hue: 'red', w: 3, i: 0.95, m: 'xy', sig: 0.7, spd: 1.3 },
  { pts: [[100, 352], [232, 352]], hue: 'red', w: 2.6, i: 1, m: 'xy' },
  { pts: [[125, 478], [125, 432], [225, 432], [225, 478]], hue: 'red', w: 3, i: 1, m: 'xy', sig: 0.5 },
  { pts: [[125, 432], [84, 391]], hue: 'red', w: 2.4, i: 0.9, m: 'xy' },
  { pts: [[225, 432], [268, 389], [305, 389]], hue: 'red', w: 2.4, i: 0.9, m: 'xy', sig: 0.4 },
  { pts: [[430, 120], [430, 92], [455, 70]], hue: 'red', w: 1.6, i: 0.55, m: 'xy' },
  { pts: [[600, 120], [600, 210], [624, 234]], hue: 'red', w: 1.6, i: 0.6, m: 'xy', sig: 0.4 },
  { pts: [[16, 432], [70, 432]], hue: 'red', w: 1.6, i: 0.6, m: 'xy' },

  // central axes
  { pts: [[0, 478], [690, 478]], hue: 'white', w: 2.6, i: 0.85, m: 'x', sig: 1, spd: 1.8 },
  { pts: [[0, 466], [150, 466]], hue: 'cyan', w: 1.6, i: 0.4, m: 'x', sig: 0.4 },
  { pts: [[0, 490], [150, 490]], hue: 'cyan', w: 1.6, i: 0.4, m: 'x', sig: 0.4 },
  { pts: [[0, 478], [70, 478]], hue: 'bright', w: 9, i: 0.5, m: 'x', soft: true },
  { pts: [[836, 0], [836, 178]], hue: 'red', w: 4, i: 1.15, m: 'y', sig: 1, spd: 1.5 },
  { pts: [[836, 258], [836, 330]], hue: 'red', w: 3, i: 0.9, m: 'y' },
  { pts: [[818, 0], [818, 110]], hue: 'red', w: 1.4, i: 0.4, m: 'xy' },

  // asymmetric details
  { pts: [[898, 222], [975, 222]], hue: 'red', w: 4, i: 1, m: 'none' },
  { pts: [[920, 206], [920, 238]], hue: 'red', w: 2, i: 0.8, m: 'none' },
  { pts: [[1100, 700], [1080, 720], [1040, 720]], hue: 'red', w: 1.6, i: 0.6, m: 'none' },
  {
    pts: [[1085, 748], [1130, 738], [1175, 748], [1215, 764], [1255, 746], [1290, 720], [1335, 708]],
    hue: 'red', w: 16, i: 0.55, m: 'none', soft: true,
  },
  { pts: [[1090, 752], [1300, 716]], hue: 'deepRed', w: 30, i: 0.35, m: 'none', soft: true },
  { pts: [[130, 520], [210, 520], [250, 497], [300, 518], [340, 540]], hue: 'red', w: 2.2, i: 0.85, m: 'none', sig: 0.6 },
];

// ───────────────────────────── indicators ─────────────────────────────
export const INDICATORS: IndicatorDef[] = [
  // red nodes on the red network
  { p: [122, 352], s: [10, 10], hue: 'red', shape: 'rect', m: 'xy', blink: 1, i: 1.3 },
  { p: [230, 352], s: [10, 10], hue: 'red', shape: 'rect', m: 'xy', blink: 1, i: 1.3 },
  { p: [125, 432], s: [12, 12], hue: 'red', shape: 'rect', m: 'xy', blink: 3, i: 1.4 },
  { p: [225, 432], s: [12, 12], hue: 'red', shape: 'rect', m: 'xy', blink: 3, i: 1.4 },
  { p: [84, 391], s: [8, 8], hue: 'red', shape: 'rect', m: 'xy', blink: 1, i: 1.2 },
  { p: [170, 205], s: [13, 13], hue: 'red', shape: 'rect', m: 'xy', blink: 3, i: 1.4 },
  { p: [480, 346], s: [8, 8], hue: 'red', shape: 'rect', m: 'xy', blink: 2, i: 1.2 },
  { p: [592, 366], s: [8, 8], hue: 'red', shape: 'rect', m: 'xy', blink: 2, i: 1.2 },
  { p: [305, 389], s: [8, 8], hue: 'red', shape: 'rect', m: 'xy', blink: 1, i: 1.1 },
  { p: [460, 376], s: [7, 7], hue: 'red', shape: 'rect', m: 'xy', i: 1.1 },
  { p: [360, 262], s: [10, 10], hue: 'red', shape: 'rect', m: 'xy', blink: 2, i: 1.2 },
  { p: [306, 325], s: [9, 9], hue: 'red', shape: 'rect', m: 'xy', blink: 1, i: 1.0 },
  { p: [550, 162], s: [7, 7], hue: 'red', shape: 'rect', m: 'xy', i: 1.1 },
  { p: [480, 138], s: [7, 7], hue: 'red', shape: 'rect', m: 'xy', i: 1.1 },
  { p: [305, 102], s: [6, 18], hue: 'red', shape: 'rect', m: 'xy', blink: 2, i: 1.0 },
  { p: [273, 210], s: [9, 18], hue: 'red', shape: 'frame', m: 'xy', i: 0.9 },
  { p: [42, 318], s: [10, 16], hue: 'red', shape: 'cell', m: 'x', i: 1.0 },
  { p: [58, 198], s: [14, 24], hue: 'red', shape: 'cell', m: 'x', i: 1.0 },
  { p: [16, 432], s: [7, 7], hue: 'red', shape: 'rect', m: 'xy', blink: 1, i: 1.1 },

  // cyan / white nodes
  { p: [500, 222], s: [13, 13], hue: 'cyan', shape: 'frame', m: 'xy', blink: 2, i: 1.0 },
  { p: [668, 192], s: [7, 7], hue: 'bright', shape: 'frame', m: 'xy', i: 1.0 },
  { p: [650, 272], s: [6, 6], hue: 'white', shape: 'dot', m: 'xy', blink: 1, i: 1.4 },
  { p: [440, 232], s: [8, 8], hue: 'cyan', shape: 'frame', m: 'xy', i: 0.8 },
  { p: [398, 352], s: [5, 5], hue: 'white', shape: 'dot', m: 'xy', i: 1.2 },
  { p: [612, 352], s: [5, 5], hue: 'white', shape: 'dot', m: 'xy', blink: 3, i: 1.2 },
  { p: [455, 448], s: [15, 15], hue: 'cyan', shape: 'frame', m: 'xy', rot: 45, i: 0.6 },
  { p: [512, 452], s: [12, 12], hue: 'cyan', shape: 'frame', m: 'xy', rot: 45, i: 0.5 },
  { p: [560, 330], s: [10, 10], hue: 'cyan', shape: 'frame', m: 'xy', rot: 45, i: 0.5 },
  { p: [503, 735], s: [11, 13], hue: 'cyan', shape: 'frame', m: 'x', i: 0.8 },

  // axis markers
  { p: [428, 478], s: [16, 12], hue: 'white', shape: 'tri', m: 'x', rot: 180, i: 1.4 },
  { p: [607, 478], s: [10, 10], hue: 'red', shape: 'dot', m: 'x', blink: 3, i: 1.6 },
  { p: [500, 478], s: [6, 6], hue: 'white', shape: 'dot', m: 'x', blink: 1, i: 1.2 },
  { p: [836, 150], s: [14, 12], hue: 'white', shape: 'tri', m: 'none', rot: 90, i: 1.6 },
  { p: [836, 822], s: [18, 36], hue: 'white', shape: 'capsule', m: 'none', i: 1.2 },
  { p: [781, 230], s: [14, 22], hue: 'white', shape: 'capsule', m: 'xy', i: 1.1 },
  { p: [764, 172], s: [6, 6], hue: 'white', shape: 'dot', m: 'xy', i: 1.0 },

  // brackets framing the core
  { p: [690, 352], s: [22, 22], hue: 'white', shape: 'bracket', m: 'xy', i: 0.95 },
  { p: [603, 298], s: [16, 16], hue: 'bright', shape: 'bracket', m: 'xy', i: 0.9 },
  { p: [648, 412], s: [14, 14], hue: 'white', shape: 'bracket', m: 'xy', i: 0.8 },
  { p: [578, 438], s: [13, 13], hue: 'white', shape: 'bracket', m: 'xy', i: 0.75 },
  { p: [742, 300], s: [10, 10], hue: 'white', shape: 'bracket', m: 'xy', i: 0.7 },

  // red bars around the core (asymmetric, as in the blueprint)
  { p: [652, 302], s: [62, 10], hue: 'red', shape: 'rect', m: 'none', blink: 3, i: 1.35 },
  { p: [662, 388], s: [52, 11], hue: 'red', shape: 'rect', m: 'none', i: 1.35 },
  { p: [668, 442], s: [62, 10], hue: 'red', shape: 'rect', m: 'none', blink: 2, i: 1.3 },
  { p: [660, 460], s: [56, 8], hue: 'red', shape: 'rect', m: 'none', i: 1.25 },
  { p: [1312, 380], s: [48, 13], hue: 'red', shape: 'rect', m: 'none', blink: 3, i: 1.35 },
  { p: [1309, 445], s: [24, 9], hue: 'red', shape: 'rect', m: 'none', i: 1.2 },
  { p: [1232, 262], s: [11, 50], hue: 'red', shape: 'rect', m: 'none', i: 1.3 },
  { p: [987, 668], s: [9, 46], hue: 'red', shape: 'rect', m: 'none', blink: 2, i: 1.3 },
  { p: [740, 735], s: [6, 30], hue: 'red', shape: 'rect', m: 'none', i: 1.1 },
  { p: [930, 735], s: [6, 30], hue: 'red', shape: 'rect', m: 'none', i: 1.1 },
  { p: [570, 608], s: [30, 8], hue: 'red', shape: 'rect', m: 'none', i: 1.2 },
  { p: [1020, 541], s: [24, 10], hue: 'red', shape: 'rect', m: 'none', blink: 1, i: 1.2 },
  { p: [1360, 102], s: [6, 16], hue: 'red', shape: 'rect', m: 'none', i: 1.0 },
  { p: [1498, 205], s: [12, 12], hue: 'red', shape: 'rect', m: 'none', blink: 3, i: 1.4 },

  // defocused red elements (depth-of-field look of the blueprint)
  { p: [105, 262], s: [50, 40], hue: 'red', shape: 'softrect', m: 'none', blink: 3, i: 1.3, z: 0.4 },
  { p: [197, 283], s: [52, 24], hue: 'red', shape: 'softrect', m: 'none', i: 1.25, z: 0.4 },
  { p: [1280, 88], s: [52, 52], hue: 'red', shape: 'bokeh', m: 'none', i: 1.2, z: 0.8 },
  { p: [1266, 140], s: [46, 46], hue: 'red', shape: 'bokeh', m: 'none', i: 1.1, z: 0.8 },
  { p: [318, 708], s: [50, 50], hue: 'red', shape: 'bokeh', m: 'none', i: 1.1, z: 0.8 },
  { p: [352, 700], s: [46, 46], hue: 'red', shape: 'bokeh', m: 'none', i: 1.15, z: 0.8 },
  { p: [1262, 662], s: [54, 44], hue: 'red', shape: 'bokeh', m: 'none', i: 1.0, z: 0.8 },
  { p: [840, 905], s: [46, 46], hue: 'red', shape: 'bokeh', m: 'none', i: 0.9, z: 0.6 },
];

// dot grids (4× via mirroring)
for (let r = 0; r < 3; r++) {
  for (let c = 0; c < 6; c++) {
    INDICATORS.push({
      p: [318 + c * 10, 377 + r * 12],
      s: [4, 4],
      hue: 'white',
      shape: 'dot',
      m: 'xy',
      i: 0.9,
      blink: (r * 6 + c) % 4 === 0 ? 2 : 0,
    });
  }
}
