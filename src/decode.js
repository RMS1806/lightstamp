// Finds beacon light in video. Input is a coarse grid of average colours over time; no face model, no ML.
import { lightAt } from './code.js';

export const FPS = 12;
export const COLS = 32;
export const ROWS = 18;
const HOP = FPS / 2; // decisions are made every half second
const RHO = 0.5; // signal strength the detector assumes; weaker light still adds evidence, just less
const ACCEPT = 15; // evidence needed to name a time; on real files wrong codes peak near 3 and right ones pass 100
const INDEP = 3; // neighbouring samples inside one colour step are not independent evidence

// Removes anything slower than about two seconds: white balance, posture, clouds.
export function highpass(x, half = FPS) {
  const n = x.length;
  const sum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + x[i];
  return Float32Array.from(x, (v, i) => {
    const a = Math.max(0, i - half);
    const b = Math.min(n, i + half + 1);
    return v - (sum[b] - sum[a]) / (b - a);
  });
}

function normalise(x) {
  const mad = Float32Array.from(x, Math.abs).sort()[x.length >> 1] * 1.4826 || 1;
  const c = x.map((v) => Math.max(-3, Math.min(3, v / mad)));
  const sd = Math.sqrt(c.reduce((s, v) => s + v * v, 0) / c.length) || 1;
  return c.map((v) => v / sd);
}

// frames: [{ t, rgb: Float32Array(COLS*ROWS*3) in linear light }]. Returns evenly spaced log-chroma per block.
export function toSignals(frames) {
  const t0 = frames[0].t;
  const n = Math.floor((frames.at(-1).t - t0) * FPS) + 1;
  const blocks = COLS * ROWS;
  const u = Array.from({ length: blocks }, () => new Float32Array(n));
  const v = Array.from({ length: blocks }, () => new Float32Array(n));
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = t0 + i / FPS;
    while (j < frames.length - 2 && frames[j + 1].t <= t) j++;
    const a = frames[j];
    const b = frames[j + 1] ?? a;
    const f = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
    for (let k = 0; k < blocks; k++) {
      const at = (c) => Math.log(a.rgb[k * 3 + c] * (1 - f) + b.rgb[k * 3 + c] * f + 0.004);
      const g = at(1);
      u[k][i] = at(0) - g;
      v[k][i] = at(2) - g;
    }
  }
  return { n, t0, u: u.map((x) => highpass(x)), v: v.map((x) => highpass(x)) };
}

// The camera is not mirrored: light from the left of the screen lands on the right of the picture.
const PRIOR = Array.from({ length: COLS * ROWS }, (_, k) => {
  const x = ((k % COLS) + 0.5) / COLS;
  const y = (Math.floor(k / COLS) + 0.5) / ROWS;
  const mid = Math.exp(-(((x - 0.5) / 0.2) ** 2) - ((y - 0.5) / 0.35) ** 2);
  return x > 0.5 ? [mid, 0] : [0, mid];
});

function pool(sig, weights) {
  return [0, 1].flatMap((side) => [sig.u, sig.v].map((ch) => {
    const out = new Float32Array(sig.n);
    weights.forEach((w, k) => {
      if (w[side] > 1e-3) for (let i = 0; i < sig.n; i++) out[i] += w[side] * ch[k][i];
    });
    return normalise(out);
  }));
}

export function template(from, to, rounds) {
  const n = Math.floor((to - from) * FPS);
  const raw = Array.from({ length: 4 }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) {
    const l = lightAt(from + i / FPS, rounds);
    if (l) for (let c = 0; c < 4; c++) raw[c][i] = l[c];
  }
  return { from, n, ch: raw.map((x) => normalise(highpass(x))) };
}

// Best explanation of every half second: a clock offset into the beacon, or "no code here" (-1).
// Viterbi over all offsets; changing offset costs enough that chance matches do not pay for it.
function align(x, n, tpl) {
  const hops = Math.floor(n / HOP);
  const offsets = tpl.n - n;
  if (offsets < 1 || hops < 1) return { path: new Int32Array(hops).fill(-1), score: 0 };
  const cost = Math.log(offsets) + 6;
  const back = Array.from({ length: hops }, () => new Int32Array(offsets + 1));
  // The first guess must pay as well. Without this any video could start at some time for free.
  let prev = new Float32Array(offsets + 1).fill(-cost);
  prev[offsets] = 0;
  for (let h = 0; h < hops; h++) {
    const next = new Float32Array(offsets + 1);
    let best = 0;
    for (let o = 1; o <= offsets; o++) if (prev[o] > prev[best]) best = o;
    for (let o = 0; o <= offsets; o++) {
      const jump = h && prev[best] - cost > prev[o];
      back[h][o] = jump ? best : o;
      let s = jump ? prev[best] - cost : prev[o];
      if (o < offsets) {
        for (let c = 0; c < 4; c++) {
          const a = x[c];
          const b = tpl.ch[c];
          for (let i = h * HOP; i < (h + 1) * HOP; i++) {
            const e = b[i + o];
            s += (RHO * a[i] * e - (RHO * RHO * e * e) / 2) / (1 - RHO * RHO) / INDEP;
          }
        }
      }
      next[o] = s;
    }
    prev = next;
  }
  let o = offsets;
  for (let i = 0; i < offsets; i++) if (prev[i] > prev[o]) o = i;
  const score = prev[o]; // evidence over "no code anywhere", which scores 0
  const path = new Int32Array(hops).fill(-1);
  if (score < ACCEPT) return { path, score };
  for (let h = hops - 1; h >= 0; h--) {
    path[h] = o === offsets ? -1 : o;
    o = back[h][o];
  }
  return { path, score };
}

const corr = (a, b, from, to, shift) => {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = from; i < to; i++) {
    ab += a[i] * b[i + shift];
    aa += a[i] * a[i];
    bb += b[i + shift] ** 2;
  }
  return ab / (Math.sqrt(aa * bb) || 1);
};

// How strongly each block follows the left and right codes between two samples.
export function lightMap(sig, tpl, path, from = 0, to = sig.n) {
  const out = Array.from({ length: COLS * ROWS }, () => [0, 0]);
  let total = 0;
  for (let h = Math.floor(from / HOP); h < Math.min(path.length, Math.ceil(to / HOP));) {
    let e = h;
    while (e < path.length && path[e] === path[h] && e * HOP < to) e++;
    if (path[h] >= 0) {
      const a = h * HOP;
      const b = e * HOP;
      total += b - a;
      out.forEach((m, k) => {
        for (const s of [0, 1]) {
          m[s] += (b - a) / 2 * (corr(sig.u[k], tpl.ch[s * 2], a, b, path[h]) + corr(sig.v[k], tpl.ch[s * 2 + 1], a, b, path[h]));
        }
      });
    }
    h = e;
  }
  return out.map((m) => m.map((x) => (total ? Math.max(0, x / total) : 0)));
}

// The search would rather ride over a short insert than pay for leaving and coming back. This looks again:
// three seconds in a row that do not follow the light are not part of the take.
function dropInserts(x, tpl, path) {
  const W = 6; // hops
  const out = path.slice();
  const fits = [];
  for (let h = 0; h + W <= path.length; h++) {
    if (path[h] < 0 || path.subarray(h, h + W).some((o) => Math.abs(o - path[h]) > 2)) continue;
    fits.push({ h, r: x.reduce((s, ch, c) => s + corr(ch, tpl.ch[c], h * HOP, (h + W) * HOP, path[h]), 0) / 4 });
  }
  const quality = median(fits.map((f) => f.r));
  // In weak light an honest three seconds can look this bad, so only judge when the light is good.
  if (quality > 0.55) for (const f of fits) if (f.r < 0.3) out.fill(-1, f.h, f.h + W);
  return { path: out, quality };
}

// Joins equal neighbours of the path into segments on the video's own timeline.
function toSegments(path, tpl) {
  const segs = [];
  for (let h = 0; h < path.length; h++) {
    const last = segs.at(-1);
    // One sample of offset wobble is frame timing, not a cut.
    if (last && (last.o === path[h] || (last.o >= 0 && path[h] >= 0 && Math.abs(last.o - path[h]) <= 2))) last.end = (h + 1) * HOP / FPS;
    else segs.push({ o: path[h], start: h * HOP / FPS, end: (h + 1) * HOP / FPS });
  }
  // A second or so at either end is too short to judge on its own, so it follows its neighbour.
  if (segs.length > 1 && segs[0].o < 0 && segs[0].end <= 1.5) segs.splice(0, 2, { o: segs[1].o, start: 0, end: segs[1].end });
  const z = segs.length - 1;
  if (z > 0 && segs[z].o < 0 && segs[z].end - segs[z].start <= 1.5) segs.splice(z - 1, 2, { o: segs[z - 1].o, start: segs[z - 1].start, end: segs[z].end });
  return segs.map(({ o, start, end }) => ({ start, end, filmedAt: o < 0 ? null : tpl.from + o / FPS + start }));
}

export function decode(sig, tpl) {
  // Some apps save selfies mirrored, so try both ways round and keep the better one.
  let [{ weights, fit }] = [PRIOR, PRIOR.map(([l, r]) => [r, l])]
    .map((w) => ({ weights: w, fit: align(pool(sig, w), sig.n, tpl) }))
    .sort((a, b) => b.fit.score - a.fit.score);
  if (fit.path.some((o) => o >= 0)) {
    // Second pass listens to the blocks where the light actually landed.
    const map = lightMap(sig, tpl, fit.path);
    const heard = map.map(([l, r]) => [Math.max(0, l - 0.15) ** 2, Math.max(0, r - 0.15) ** 2]);
    const again = align(pool(sig, heard), sig.n, tpl);
    if (again.score > fit.score) [weights, fit] = [heard, again];
  }
  const read = pool(sig, weights);
  const { path, quality } = dropInserts(read, tpl, fit.path);
  return { path, score: fit.score, quality, segments: toSegments(path, tpl), map: lightMap(sig, tpl, path), read };
}

// Live meter: how well the last few seconds of camera follow the light now on screen, 0 to 1. t is clock time.
export function strength(frames, rounds) {
  const sig = toSignals(frames);
  const x = pool(sig, PRIOR);
  let best = 0;
  // Cameras lag the screen by up to a third of a second.
  for (let lag = 0; lag <= 4; lag++) {
    const tpl = template(sig.t0 - lag / FPS, sig.t0 - lag / FPS + (sig.n + 1) / FPS, rounds);
    best = Math.max(best, tpl.ch.reduce((s, c, i) => s + corr(x[i], c, 0, sig.n, 0), 0) / 4);
  }
  return best;
}

// Size of the colour swing per block for the left and right codes, used to see where the light falls.
function gainMap(sig, tpl, path) {
  return Array.from({ length: COLS * ROWS }, (_, k) => {
    return [0, 1].map((s) => {
      let ab = 0;
      let bb = 0;
      for (let h = 0; h < path.length; h++) {
        if (path[h] < 0) continue;
        for (let i = h * HOP; i < (h + 1) * HOP; i++) {
          for (const [x, c] of [[sig.u[k], s * 2], [sig.v[k], s * 2 + 1]]) {
            const e = tpl.ch[c][i + path[h]];
            ab += x[i] * e;
            bb += e * e;
          }
        }
      }
      return bb ? ab / bb : 0;
    });
  });
}
const median = (a) => (a.length ? Float64Array.from(a).sort()[a.length >> 1] : 0);

// A real screen lights a near face far more than the wall behind it. A colour wash laid over a finished
// video lights everything alike. Returns background swing / face swing: near 0 is natural, near 1 is a wash.
export function wash(gains, map) {
  const gain = gains.map((g) => Math.max(0, ...g));
  const face = gain.filter((_, k) => Math.max(...map[k]) > 0.45 && PRIOR[k][0] + PRIOR[k][1] > 0.4);
  const corners = gain.filter((_, k) => Math.floor(k / COLS) < 5 && (k % COLS < 5 || k % COLS >= COLS - 5));
  const f = median(face);
  return f ? Math.min(1, median(corners) / f) : 0;
}

// Each half of a real screen is nearer to one side of the face. A plain tint reaches both sides alike.
// Pools each half of the middle of the picture, because in weak light no single block is reliable.
export function sides(gains) {
  const sum = [[0, 0], [0, 0]];
  gains.forEach((g, k) => {
    const w = PRIOR[k][0] + PRIOR[k][1];
    for (const s of [0, 1]) sum[k % COLS < COLS / 2 ? 0 : 1][s] += w * g[s];
  });
  const [a, b] = sum.map(([l, r]) => (l - r) / (Math.abs(l) + Math.abs(r) || 1));
  return Math.abs(a - b);
}

const FLAT = 0.08; // untouched clips measured 0.22 or more, evenly tinted ones 0.05 or less
const SPAN = 4; // seconds of light needed to judge a single block

// Areas that carry the light for most of the clip and then lose it: something was laid over them.
export function findHoles(sig, tpl, path) {
  const secs = Math.floor(sig.n / FPS);
  const views = [];
  for (let s = 0; s + SPAN <= secs; s++) {
    views.push(lightMap(sig, tpl, path, s * FPS, (s + SPAN) * FPS).map((m) => Math.max(...m)));
  }
  if (views.length < 3) return [];
  // Upper quartile, so an overlay lasting up to three quarters of the clip still stands out.
  const usual = views[0].map((_, k) => Float64Array.from(views, (v) => v[k]).sort()[Math.floor(views.length * 0.75)]);
  const holes = [];
  views.forEach((v, s) => {
    const mid = (s + SPAN / 2) * 2;
    if (path[mid] < 0) return; // the whole picture lost the code; that is a segment, not a hole
    const dark = new Set();
    v.forEach((x, k) => { if (usual[k] > 0.55 && x < usual[k] * 0.4) dark.add(k); });
    const blocks = largestPatch(dark);
    if (blocks.length < 6 || !enclosed(blocks, v)) return;
    const last = holes.at(-1);
    if (last && s - last.lastView <= 1) {
      last.lastView = s;
      if (blocks.length > last.blocks.length) last.blocks = blocks;
    } else holes.push({ firstView: s, lastView: s, blocks });
  });
  return holes.filter((h) => h.lastView > h.firstView)
    .map((h) => ({ start: h.firstView + 1, end: h.lastView + SPAN - 1, blocks: h.blocks }));
}

// Someone who moves leaves a gap that is open to the unlit background. A patch laid over them has lit skin around it.
function enclosed(blocks, view) {
  const inside = new Set(blocks);
  const ring = new Set();
  for (const k of blocks) {
    const x = k % COLS;
    for (const n of [x > 0 && k - 1, x < COLS - 1 && k + 1, k - COLS, k + COLS]) if (n !== false && n >= 0 && n < COLS * ROWS && !inside.has(n)) ring.add(n);
  }
  return [...ring].filter((k) => view[k] > 0.45).length >= ring.size * 0.6;
}

function largestPatch(set) {
  let best = [];
  const left = new Set(set);
  for (const seed of set) {
    if (!left.delete(seed)) continue;
    const patch = [seed];
    for (let i = 0; i < patch.length; i++) {
      const k = patch[i];
      const x = k % COLS;
      for (const n of [x > 0 && k - 1, x < COLS - 1 && k + 1, k - COLS, k + COLS]) if (n !== false && left.delete(n)) patch.push(n);
    }
    if (patch.length > best.length) best = patch;
  }
  return best;
}

// The whole judgement, in one place for the page, the attack lab and the tests.
export function examine(sig, tpl) {
  const r = decode(sig, tpl);
  const lit = r.segments.filter((s) => s.filmedAt !== null);
  if (!lit.length) return { ...r, verdict: 'none', holes: [], wash: 0, cuts: [] };
  const holes = findHoles(sig, tpl, r.path);
  const gains = gainMap(sig, tpl, r.path);
  const w = wash(gains, r.map);
  const lean = sides(gains);
  const flat = lean < FLAT;
  const cuts = r.segments.slice(1).map((s, i) => ({ at: s.start, before: r.segments[i], after: s }));
  const verdict = flat || w > 0.7 ? 'wash' : holes.length ? 'patched' : cuts.length ? 'cut' : 'whole';
  return { ...r, verdict, holes, wash: w, lean, flat, cuts };
}
