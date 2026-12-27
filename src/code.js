// The light code: turns public drand beacon rounds into two slowly shifting colour fields.
export const GENESIS = 1692803367; // drand quicknet, unix seconds
export const PERIOD = 3; // seconds per beacon round
export const CHIPS = 12; // colour steps per round: 4 a second, so at most 2 back-and-forth changes a second
const FADE = 0.4; // share of each step spent cross-fading

// A round is shown one full period after it is published, so slow networks still have it in time.
export const LAG = PERIOD;
export const roundAt = (t) => Math.floor((t - GENESIS) / PERIOD) + 1;
export const roundTime = (r) => GENESIS + (r - 1) * PERIOD;
export const roundShownAt = (t) => roundAt(t - LAG);

// 48 signs per round: [step][leftA, leftB, rightA, rightB]. A drives red/green, B drives blue/green.
export function chipsOf(randomness) {
  if (!/^[0-9a-f]{64}$/.test(randomness)) throw new Error('Not a beacon value');
  return Array.from({ length: CHIPS }, (_, i) => {
    const n = parseInt(randomness[i], 16);
    return [n & 8, n & 4, n & 2, n & 1].map((b) => (b ? 1 : -1));
  });
}

// rounds: Map<round, chips>. Returns the four channel values in [-1, 1], or null when the round is unknown.
export function lightAt(t, rounds) {
  const step = PERIOD / CHIPS;
  const k = Math.floor((t - LAG - GENESIS) / step);
  const chip = (j) => rounds.get(Math.floor(j / CHIPS) + 1)?.[((j % CHIPS) + CHIPS) % CHIPS];
  const now = chip(k);
  if (!now) return null;
  const f = Math.min(1, ((t - LAG - GENESIS) / step - k) / FADE);
  if (f === 1) return now;
  const prev = chip(k - 1) ?? now;
  const e = f * f * (3 - 2 * f);
  return now.map((v, c) => prev[c] + (v - prev[c]) * e);
}

// Four colours of equal luminance (linear Y = 0.55), one per sign pair, as linear RGB.
const Y = 0.55;
const level = ([r, g, b]) => {
  const s = Y / (0.2126 * r + 0.7152 * g + 0.0722 * b);
  return [r * s, g * s, b * s];
};
const PINK = level([0.98, 0.4, 0.75]); // A+ B+
const AMBER = level([1, 0.5, 0.12]); // A+ B-
const SKY = level([0.2, 0.6, 1]); // A- B+
const MINT = level([0.26, 0.7, 0.28]); // A- B-

export function colorOf(a, b) {
  const p = (a + 1) / 2;
  const q = (b + 1) / 2;
  return [0, 1, 2].map((i) =>
    Math.min(1, p * (q * PINK[i] + (1 - q) * AMBER[i]) + (1 - p) * (q * SKY[i] + (1 - q) * MINT[i])));
}
export const toSrgb = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
export const toLinear = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
export const css = (rgb) => `rgb(${rgb.map((x) => Math.round(255 * toSrgb(x))).join(' ')})`;
