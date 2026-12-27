// Real webcams push back: white balance and exposure try to cancel coloured light, and frames arrive unevenly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toLinear, toSrgb } from '../src/code.js';
import { plan } from '../src/attacks.js';
import { examine, template, toSignals } from '../src/decode.js';
import { beacon, film, rng } from './sim.js';

const START = 1798390000.4;
const rounds = beacon(START - 130, START + 200);
const tpl = template(START - 60, START + 90, rounds);

test('a tint is caught in a room too dark for the wall to help', () => {
  // Regression: on the first real clip the wall was nearly black and a tinted copy passed.
  const frames = film({ start: START - 40, seconds: 25, rounds, screen: 0.5 }).map((f) => {
    const rgb = f.rgb.slice();
    for (let k = 0; k < 576; k++) {
      const face = (((k % 32) + 0.5) / 32 - 0.5) ** 2 / 0.0256 + ((Math.floor(k / 32) + 0.5) / 18 - 0.52) ** 2 / 0.13 < 1.1;
      if (!face) for (let c = 0; c < 3; c++) rgb[k * 3 + c] *= 0.004;
    }
    return { t: f.t, rgb };
  });
  const old = examine(toSignals(frames), template(START - 100, START + 45, rounds));
  assert.equal(old.verdict, 'whole');
  const fresh = beacon(START + 4900, START + 5100);
  const p = plan('tint', { frames, map: old.map, rounds: fresh, claim: START - 40, now: START + 5000 });
  const r = examine(toSignals(p.frames), template(p.claim - 60, p.claim + 85, fresh));
  assert.ok(r.wash < 0.7);
  assert.equal(r.verdict, 'wash');
});

export function webcam(frames, { wb = 1, seconds = 1, jitter = true, blur = 0.35, seed = 3 }) {
  const rand = rng(seed);
  const gain = [1, 1, 1];
  let prev = null; let last = 0;
  const out = [];
  for (const f of frames) {
    if (jitter && rand() < 0.35) continue; // dropped frames in low light
    const dt = f.t - last; last = f.t;
    const rgb = f.rgb.slice();
    const mean = [0, 0, 0];
    for (let k = 0; k < rgb.length; k++) mean[k % 3] += rgb[k] / (rgb.length / 3);
    const grey = (mean[0] + mean[1] + mean[2]) / 3;
    const rate = 1 - Math.exp(-dt / seconds);
    for (let c = 0; c < 3; c++) gain[c] += (((grey / mean[c]) ** wb) * (0.18 / grey) ** 0.8 - gain[c]) * rate;
    for (let k = 0; k < rgb.length; k++) {
      let v = rgb[k] * gain[k % 3];
      if (prev) v = v * (1 - blur) + prev[k] * blur; // temporal noise reduction
      rgb[k] = v;
    }
    prev = rgb;
    out.push({ t: f.t, rgb: rgb.map((v) => toLinear(Math.round(255 * toSrgb(Math.min(1, v))) / 255)) });
  }
  return out;
}
for (const [name, o] of Object.entries({ slow: { seconds: 2 }, quick: { seconds: 0.7 }, aggressive: { seconds: 0.3 } })) {
  test(`${name} white balance and exposure do not hide the time`, () => {
    for (let seed = 1; seed <= 3; seed++) {
      const r = examine(toSignals(webcam(film({ start: START, seconds: 25, rounds, screen: 0.25, seed, sway: 0.05, skin: [0.32, 0.19, 0.13] }), { ...o, seed })), tpl);
      if (process.env.SHOW) console.log(name, seed, r.verdict, r.score.toFixed(0), 'wash', r.wash.toFixed(2), JSON.stringify(r.segments.map((s) => [s.start, s.end, s.filmedAt && +(s.filmedAt - s.start - START).toFixed(2)])));
      assert.equal(r.verdict, 'whole');
    }
  });
}
