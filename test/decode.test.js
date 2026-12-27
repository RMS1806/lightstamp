import test from 'node:test';
import assert from 'node:assert/strict';
import { chipsOf, colorOf, roundAt, roundTime } from '../src/code.js';
import { decode, template, toSignals } from '../src/decode.js';
import { beacon, cut, film } from './sim.js';

const START = 1798390000.4;
const rounds = beacon(START - 130, START + 200);
const tpl = template(START - 90, START + 150, rounds);
const run = (frames, t = tpl) => decode(toSignals(frames), t);
const coded = (r) => r.segments.filter((s) => s.filmedAt !== null);
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

test('the four colours carry equal luminance and rounds map to time', () => {
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const [r, g, bl] = colorOf(a, b);
    near(0.2126 * r + 0.7152 * g + 0.0722 * bl, 0.55, 0.03);
  }
  assert.equal(roundAt(roundTime(35197332)), 35197332);
  assert.throws(() => chipsOf('nope'));
});
test('reads the filming time from an untouched clip', () => {
  const s = coded(run(film({ start: START, seconds: 30, rounds })));
  assert.equal(s.length, 1);
  near(s[0].filmedAt - s[0].start, START, 0.2);
  assert.ok(s[0].end - s[0].start > 28);
});
test('finds a cut, where it is and how much is missing', () => {
  const s = coded(run(cut(film({ start: START, seconds: 40, rounds }), 15, 22)));
  assert.equal(s.length, 2);
  near(s[1].start, 15, 1);
  near(s[1].filmedAt - s[1].start - (s[0].filmedAt - s[0].start), 7, 0.25);
});
test('ordinary video never earns a time', () => {
  for (let seed = 1; seed <= 6; seed++) assert.equal(coded(run(film({ start: START, seconds: 30, rounds: null, seed }))).length, 0);
});
test('light from another day does not match this claim', () => {
  const other = beacon(START - 130, START + 200, 'another day');
  assert.equal(coded(run(film({ start: START, seconds: 30, rounds: other }))).length, 0);
});
test('a repeating pattern no screen ever lit is refused', () => {
  // Regression: a camera test card once earned a filming time because the first guess was free.
  const card = film({ start: START, seconds: 20, rounds: null, noise: 0, sway: 0 }).map((f) => {
    const rgb = f.rgb.slice();
    for (let k = 0; k < 576; k++) if ((k + Math.floor(f.t * 5)) % 40 < 4) rgb[k * 3] *= 0.3;
    return { t: f.t, rgb };
  });
  assert.equal(coded(run(card)).length, 0);
});
