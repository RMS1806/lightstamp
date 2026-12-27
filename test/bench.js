// Where does it break? Prints a table; numbers in the README come from this script. Simulated camera, not real people.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { examine, template, toSignals } from '../src/decode.js';
import { beacon, cut, film } from './sim.js';

const START = 1798390000.4;
const SKINS = { deep: [0.12, 0.065, 0.045], brown: [0.32, 0.19, 0.13], light: [0.66, 0.46, 0.37] };
const jobs = [];
for (const skin of Object.keys(SKINS)) for (const screen of [0.02, 0.04, 0.08, 0.15, 0.3]) jobs.push({ kind: 'whole', skin, screen });
for (const sway of [0.05, 0.1]) jobs.push({ kind: 'whole', skin: 'brown', screen: 0.3, sway });
for (const skin of Object.keys(SKINS)) jobs.push({ kind: 'tint', skin, screen: 0.3 });
jobs.push({ kind: 'none' }, { kind: 'cut', screen: 0.3, skin: 'brown' }, { kind: 'patch', screen: 0.3, skin: 'brown' }, { kind: 'wash', skin: 'brown' });
const RUNS = 20;

export function patch(frames, from, to, x0, x1, y0, y1, src) {
  return frames.map((f, i) => {
    if (f.t < from || f.t >= to) return f;
    const rgb = f.rgb.slice();
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let c = 0; c < 3; c++) rgb[(y * 32 + x) * 3 + c] = src[i].rgb[(y * 32 + x) * 3 + c];
    return { t: f.t, rgb };
  });
}
if (isMainThread) {
  const rows = [];
  let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      rows.push(await new Promise((ok, no) => new Worker(new URL(import.meta.url), { workerData: job }).on('message', ok).on('error', no)));
    }
  }));
  console.table(rows.sort((a, b) => a.test.localeCompare(b.test)));
} else {
  const { colorOf, lightAt } = await import('../src/code.js');
  const j = workerData;
  const res = [];
  for (let i = 0; i < RUNS; i++) {
    const rounds = beacon(START - 130, START + 200, 'k' + i);
    const tpl = template(START - 90, START + 150, rounds);
    const base = { start: START, seconds: 30, rounds, screen: j.screen, sway: j.sway, skin: SKINS[j.skin], seed: i * 7 + 1 };
    let fr;
    if (j.kind === 'none') fr = film({ ...base, skin: SKINS.brown, screen: 0.3, rounds: null });
    else if (j.kind === 'wash') {
      fr = film({ ...base, screen: 0.3, rounds: null });
      for (const f of fr) {
        const l = lightAt(START + f.t, rounds);
        const L = colorOf(l[0], l[1]); const R = colorOf(l[2], l[3]);
        for (let k = 0; k < 576; k++) { const q = (k % 32 + 0.5) / 32; for (let c = 0; c < 3; c++) f.rgb[k * 3 + c] *= 0.7 + 0.5 * (R[c] * (1 - q) + L[c] * q); }
      }
    } else fr = film(base);
    if (j.kind === 'tint') { // old footage under its own old code, tinted evenly
      fr = film({ ...base, rounds: beacon(START - 130, START + 200, 'old' + i) });
      for (const f of fr) { const l = lightAt(START + f.t, rounds); const L = colorOf(l[0], l[1]); const R = colorOf(l[2], l[3]); for (let k = 0; k < 1728; k++) f.rgb[k] *= (1 + 0.5 * (L[k % 3] / 0.55 - 1)) * (1 + 0.5 * (R[k % 3] / 0.55 - 1)); }
    }
    if (j.kind === 'cut') fr = cut(fr, 12, 14);
    if (j.kind === 'patch') fr = patch(fr, 10, 18, 13, 19, 6, 11, film({ ...base, rounds: null, seed: 99 + i }));
    const r = examine(toSignals(fr), tpl);
    const lit = r.segments.filter((s) => s.filmedAt !== null);
    const err = lit.length ? Math.abs(lit[0].filmedAt - lit[0].start - START) : null;
    res.push({ v: r.verdict, err, wash: r.wash, lean: r.lean ?? NaN });
  }
  const tally = {};
  for (const r of res) tally[r.v] = (tally[r.v] ?? 0) + 1;
  const errs = res.filter((r) => r.err !== null).map((r) => r.err);
  parentPort.postMessage({ test: `${j.kind} ${j.skin ?? ''} ${j.screen ?? ''}${j.sway ? ' sway ' + j.sway : ''}`, verdicts: JSON.stringify(tally), worstTimeError: errs.length ? +Math.max(...errs).toFixed(2) : '-', lean: `${Math.min(...res.map((r) => r.lean)).toFixed(2)} to ${Math.max(...res.map((r) => r.lean)).toFixed(2)}` });
}
