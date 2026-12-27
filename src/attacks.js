// Five ways to cheat, applied to the same frames the decoder reads.
import { colorOf, lightAt } from './code.js';
import { COLS, ROWS } from './decode.js';

const edit = (frames, fn) => frames.map((f) => {
  const rgb = f.rgb.slice();
  for (let k = 0; k < COLS * ROWS; k++) fn(rgb, k, f.t);
  return { t: f.t, rgb };
});
// A rough guess at the mouth: the lit shape starts at the top of the head, and a face is about a third taller than wide.
const mouth = (map) => {
  const rows = Array.from({ length: ROWS }, (_, y) => Array.from({ length: COLS }, (_, x) => x).filter((x) => Math.max(...map[y * COLS + x]) > 0.5));
  const top = Math.max(0, rows.findIndex((r) => r.length > 2));
  const face = rows.slice(top + 2, top + 6).filter((r) => r.length);
  const width = face.length ? face.reduce((n, r) => n + r.length, 0) / face.length : 6;
  const xs = face.flat();
  return [Math.round(xs.length ? xs.reduce((n, x) => n + x, 0) / xs.length : COLS / 2), Math.round(top + Math.min(width, 9) * 1.15)];
};
// How far a tint pulls each channel: 1 leaves it alone.
const pull = (c, amount) => 1 + amount * (c / 0.55 - 1);

export function plan(id, { frames, map, rounds, claim, now }) {
  const length = frames.at(-1).t;
  const a = length * 0.4;
  if (id === 'cut') {
    const b = a + 4;
    return { claim, skip: [a, b], frames: frames.filter((f) => f.t < a || f.t >= b).map((f) => ({ t: f.t < a ? f.t : f.t - 4, rgb: f.rgb })) };
  }
  if (id === 'paste') {
    const [cx, cy] = mouth(map);
    const box = { x: Math.min(COLS - 7, Math.max(0, cx - 3)), y: Math.min(ROWS - 4, Math.max(0, cy - 2)), w: 7, h: 4, from: a, to: a + 8 };
    const still = frames[0].rgb;
    const inside = (k) => k % COLS >= box.x && k % COLS < box.x + box.w && Math.floor(k / COLS) >= box.y && Math.floor(k / COLS) < box.y + box.h;
    return { claim, box, frames: edit(frames, (rgb, k, t) => { if (t >= box.from && t < box.to && inside(k)) for (let c = 0; c < 3; c++) rgb[k * 3 + c] = still[k * 3 + c]; }) };
  }
  if (id === 'redate') return { claim: claim - 86400, frames };
  // Both relights take old footage and give it the light of the last few seconds.
  const fresh = now - length - 6;
  const colours = (t) => { const l = lightAt(fresh + t, rounds) ?? [0, 0, 0, 0]; return [colorOf(l[0], l[1]), colorOf(l[2], l[3])]; };
  let at = -1; let L; let R;
  const mask = id === 'tint' ? null : map.map(([l, r]) => [l, r].map((x) => Math.min(1, Math.max(0, x - 0.25) * 1.8)));
  return {
    claim: fresh, colours, mask,
    frames: edit(frames, (rgb, k, t) => {
      if (t !== at) { [L, R] = colours(t); at = t; }
      const [wl, wr] = mask ? mask[k] : [0.5, 0.5];
      for (let c = 0; c < 3; c++) rgb[k * 3 + c] *= pull(L[c], wl) * pull(R[c], wr);
    }),
  };
}
