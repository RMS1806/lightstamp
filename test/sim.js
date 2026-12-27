// A deliberately unkind webcam: skin, ambient light, sway, drifting white balance, sensor noise, 8-bit gamma.
import { createHash } from 'node:crypto';
import { chipsOf, colorOf, lightAt, roundAt, toLinear, toSrgb } from '../src/code.js';
import { COLS, ROWS } from '../src/decode.js';

export function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function beacon(from, to, salt = '') {
  const m = new Map();
  for (let r = roundAt(from) - 3; r <= roundAt(to) + 1; r++) m.set(r, chipsOf(createHash('sha256').update(salt + r).digest('hex')));
  return m;
}
// screen: screen light relative to ambient. 0.3 is a bright room, 1 is a dim one.
export function film({ start, seconds, rounds, screen = 0.5, noise = 0.012, seed = 1, skin = [0.6, 0.38, 0.28], fps = 24, sway = 0.02 }) {
  const rand = rng(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
  const frames = [];
  for (let f = 0; f < seconds * fps; f++) {
    const t = f / fps;
    const l = rounds ? lightAt(start + t, rounds) : [0, 0, 0, 0];
    const left = colorOf(l[0], l[1]);
    const right = colorOf(l[2], l[3]);
    const cx = 0.5 + sway * Math.sin(t * 0.9 + seed) + sway * 0.5 * Math.sin(t * 2.3);
    const cy = 0.52 + sway * 0.6 * Math.sin(t * 1.4);
    const wb = [1 + 0.05 * Math.sin(t / 7), 1, 1 + 0.07 * Math.sin(t / 9 + 1)];
    const rgb = new Float32Array(COLS * ROWS * 3);
    for (let k = 0; k < COLS * ROWS; k++) {
      const x = ((k % COLS) + 0.5) / COLS;
      const y = (Math.floor(k / COLS) + 0.5) / ROWS;
      const d = ((x - cx) / 0.16) ** 2 + ((y - cy) / 0.36) ** 2;
      const face = d < 1;
      const albedo = face ? skin : [0.3 + 0.2 * Math.sin(k), 0.35, 0.3 + 0.1 * Math.cos(k * 3)];
      const side = Math.max(-1, Math.min(1, (x - cx) / 0.16));
      const reach = (face ? 1 : 0.06) * screen;
      for (let c = 0; c < 3; c++) {
        const lit = 0.55 + reach * (left[c] * (0.5 + 0.4 * side) + right[c] * (0.5 - 0.4 * side));
        const v = Math.max(0, albedo[c] * lit * wb[c] * 0.6 + noise * gauss() * 0.3);
        rgb[k * 3 + c] = toLinear(Math.round(255 * toSrgb(Math.min(1, v))) / 255);
      }
    }
    frames.push({ t, rgb });
  }
  return frames;
}
export const cut = (frames, a, b) => {
  const keep = frames.filter((f) => f.t < a || f.t >= b);
  return keep.map((f) => ({ t: f.t < a ? f.t : f.t - (b - a), rgb: f.rgb }));
};
