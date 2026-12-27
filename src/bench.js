// The checker: plays a clip, shows where the light landed, and says what the light proves.
import { colorOf, css, lightAt } from './code.js';
import { COLS, ROWS, FPS, examine, template, toSignals } from './decode.js';
import { readVideo } from './frames.js';
import { plan } from './attacks.js';
import { chips, load, now } from './beacon.js';
import { findSeal, seal } from './seal.js';
import { cell, fit, STEP } from './tape.js';

const $ = (id) => document.getElementById(id);
const time = (t) => new Date(t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const day = (t) => new Date(t * 1000).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
const pos = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const secs = (n) => `${n.toFixed(1)} seconds`;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const REVEAL = 1400; // ms: the room goes dark, the lit face stays, the bands draw across
const WINDOW = 60; // how far around the claimed time we look

const view = $('view');
const g = view.getContext('2d');
const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, loop: false });
const still = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
const mask = Object.assign(document.createElement('canvas'), { width: COLS, height: ROWS });
let clip = null; // { blob, name, frames, claim, base, sample }
let shown = null; // { plan, result, length }
let job = 0;

export async function open({ blob, name, claim, sample = false, sealed = null }) {
  const mine = ++job;
  buttons(true);
  shown = null;
  $('verdict').hidden = true;
  $('busy').textContent = 'Reading the light';
  try {
    if (video.src) URL.revokeObjectURL(video.src);
    video.src = URL.createObjectURL(blob);
    const frames = await readVideo(video.src, (p) => { if (mine === job) $('busy').textContent = `Reading the light, ${Math.round(p * 100)}%`; });
    if (mine !== job) return;
    still.getContext('2d').drawImage(video, 0, 0, 1280, 720);
    clip = { blob, name, frames, claim: claim ?? 0, sample, sealed, base: null };
    if (claim === undefined) { // an outside file: ask, with the file's own date as the first guess
      clip.claim = Math.round(guess(name) ?? blob.lastModified / 1000 - frames.at(-1).t);
      const d = new Date(clip.claim * 1000);
      $('claim').value = new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
      $('claimform').hidden = false;
    } else $('claimform').hidden = true;
    await run('none', mine);
  } catch (e) { if (mine === job) { $('busy').textContent = e.message; buttons(false, !clip); } }
}
const guess = (name) => { const m = /lightstamp-(\d{10})/.exec(name); return m && Number(m[1]); };

$('claimform').onsubmit = (e) => {
  e.preventDefault();
  if (!clip) return;
  clip.claim = new Date($('claim').value).getTime() / 1000;
  clip.base = null;
  run('none', ++job);
};
document.querySelectorAll('[data-attack]').forEach((b) => { b.onclick = () => clip && run(b.dataset.attack, ++job); });

function buttons(off, noAttacks = off) {
  document.querySelectorAll('[data-attack]').forEach((b) => { b.disabled = noAttacks; });
  $('play').disabled = off;
}

async function run(id, mine) {
  buttons(true);
  document.querySelectorAll('[data-attack]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.attack === id));
  $('busy').textContent = 'Comparing with the beacon';
  try {
    const at = now();
    if (id === 'tint' || id === 'relight') await load(at - clip.frames.at(-1).t - 10, at);
    const p = id === 'none' ? { claim: clip.claim, frames: clip.frames } : plan(id, { frames: clip.frames, map: clip.base.map, rounds: chips, claim: clip.claim, now: at });
    const length = p.frames.at(-1).t;
    const from = p.claim - WINDOW;
    const to = p.claim + length + WINDOW;
    await load(from, to);
    if (mine !== job) return;
    await new Promise((ok) => setTimeout(ok, 30)); // lets the status paint before the decoder takes the thread
    const result = examine(toSignals(p.frames), template(from, to, chips));
    if (id === 'none') {
      clip.base = result;
      if (!clip.sealed && !clip.sample) clip.sealed = await findSeal(await clip.blob.arrayBuffer()).catch(() => ({ unreachable: true }));
      if (mine !== job) return;
    }
    shown = { id, plan: p, result, length, at: performance.now() };
    $('busy').textContent = '';
    $('seek').max = length;
    video.currentTime = 0;
    say();
    // Without any light in the original there is nothing to attack.
    buttons(false, clip.base.verdict === 'none');
    if (!calm.matches) play();
  } catch (e) {
    if (mine === job) { $('busy').textContent = e.name === 'TimeoutError' || e instanceof TypeError ? 'The beacon did not answer. Check your connection and try again.' : e.message; buttons(false, !clip?.base); }
  }
}

function words({ id, plan: p, result: r }) {
  const first = r.segments.find((s) => s.filmedAt !== null);
  if (r.verdict === 'none') return [`No light from ${day(p.claim)}, ${time(p.claim)}`, id === 'redate' ? 'The beacon published different numbers at that moment, and none of them are in this video.' : `Nothing in this video follows the beacon within a minute of that time. Either it was filmed without Lightstamp, the claimed time is wrong, or the room was too bright.`];
  if (r.verdict === 'wash') return ['This light was painted on', `The colours match ${time(first.filmedAt)}, but the wall behind changes as much as the face. A real screen lights what is near it. This is a colour wash over a finished video.`];
  if (r.verdict === 'patched') return [`Something was pasted in at ${pos(r.holes[0].start)}`, `The rest of the picture follows the beacon from ${time(first.filmedAt)}. One area stops following it for about ${Math.round(r.holes[0].end - r.holes[0].start)} seconds, so that area was not lit by the same screen.`];
  if (r.verdict === 'cut') {
    const c = r.cuts[0];
    const more = r.cuts.length > 1 ? ` There are ${r.cuts.length} breaks in all.` : '';
    if (c.before.filmedAt === null || c.after.filmedAt === null) return [`Part of this clip carries no light`, `The code ${c.after.filmedAt === null ? 'stops' : 'starts'} at ${pos(c.at)}. Footage from another source could have been joined there, or the light was too weak to read.${more}`];
    const gap = c.after.filmedAt - (c.before.filmedAt + c.before.end - c.before.start);
    return [gap > 0 ? `Cut at ${pos(c.at)}. ${secs(gap)} are missing` : `Out of order at ${pos(c.at)}`, gap > 0 ? `The clock in the light jumps from ${time(c.after.filmedAt - gap)} to ${time(c.after.filmedAt)}.${more}` : `The clock in the light jumps back ${secs(-gap)}.${more}`];
  }
  const last = r.segments.at(-1);
  if (id === 'relight') return ['This one gets through', `The light alone says ${time(first.filmedAt)}, and that is false. Someone who relights only the face, using numbers that are already public, can beat the light. That is what the seal is for: it shows how soon after the light the file existed. A real clip can be sealed within seconds, so a forger would have to finish in that time.`];
  return [`Filmed at ${time(first.filmedAt)}`, `On ${day(first.filmedAt)}, in one take. The light runs unbroken for ${Math.round(last.end - first.start)} seconds and nothing covers it.`];
}

function sealWords() {
  if (shown.id !== 'none') return '';
  if (clip.sample) return '';
  const s = clip.sealed;
  if (!s) return 'Not sealed, so the light shows the earliest it could have been filmed, not the latest.';
  if (s.unreachable) return 'The public log did not answer, so we could not look for a seal.';
  const lit = shown.result.segments.filter((x) => x.filmedAt !== null).at(-1);
  if (!lit) return `Sealed on ${day(s.time)} at ${time(s.time)}. That shows the file existed by then.`;
  const after = Math.max(0, Math.round(s.time - (lit.filmedAt + lit.end - lit.start)));
  return `Sealed at ${time(s.time)}, ${after < 120 ? `${after} seconds` : `${Math.round(after / 60)} minutes`} after the last frame. Public log entry ${s.index}.`;
}

function say() {
  const box = $('verdict');
  const [head, body] = words(shown);
  box.hidden = false;
  box.querySelector('h3').textContent = head;
  box.querySelector('p').textContent = body;
  box.querySelector('.sealline').textContent = sealWords();
  const own = shown.id === 'none' && !clip.sample;
  $('save').hidden = !own || !/^lightstamp-/.test(clip.name) || clip.blob instanceof File;
  $('sealnow').hidden = !own || Boolean(clip.sealed) || shown.result.verdict === 'none';
}
$('save').onclick = () => {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(clip.blob), download: clip.name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('sealnow').onclick = async () => {
  const target = clip;
  $('sealnow').disabled = true;
  try {
    target.sealed = await seal(await target.blob.arrayBuffer());
    if (clip === target) say();
  } catch { document.querySelector('.sealline').textContent = 'The public log did not answer. The clip is not sealed. Try again.'; }
  $('sealnow').disabled = false;
};

// Edited time (what a viewer sees) against source time (where the footage sits in the file).
const toSource = (t) => (shown.plan.skip && t >= shown.plan.skip[0] ? t + shown.plan.skip[1] - shown.plan.skip[0] : t);
const toEdited = (t) => {
  const s = shown.plan.skip;
  if (!s || t < s[0]) return t;
  return t < s[1] ? s[0] : t - s[1] + s[0];
};
function play() { video.play().catch(() => {}); }
$('play').onclick = () => {
  if (!shown) return;
  if (!video.paused) video.pause();
  else { if (video.ended || toEdited(video.currentTime) >= shown.length - 0.1) video.currentTime = 0; play(); }
};
const icon = () => {
  $('play').setAttribute('aria-label', video.paused ? 'Play' : 'Pause');
  $('play').querySelector('path').setAttribute('d', video.paused ? 'M7 4l14 8-14 8z' : 'M6 4h4v16H6zM14 4h4v16h-4z');
};
video.onplay = icon;
video.onpause = icon;
video.onended = icon;
$('seek').oninput = (e) => { if (shown) video.currentTime = toSource(Number(e.target.value)); };

export function draw() {
  if (!shown || !video.videoWidth) return;
  const { plan: p, result: r } = shown;
  if (p.skip && video.currentTime >= p.skip[0] && video.currentTime < p.skip[1] && !video.seeking) video.currentTime = p.skip[1] + 0.02;
  const t = toEdited(video.currentTime);
  const reveal = calm.matches ? 1 : 1 - (1 - Math.min(1, (performance.now() - shown.at) / REVEAL)) ** 3;
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  g.drawImage(video, 0, 0, 1280, 720);
  if (p.colours) { // on-screen likeness of the relight; the decoder reads the exact version in attacks.js
    const [L, R] = p.colours(t);
    g.globalCompositeOperation = 'overlay';
    for (const [s, c] of [[0, L], [1, R]]) {
      if (!p.mask) { g.globalAlpha = 0.4; g.fillStyle = css(c); g.fillRect(0, 0, 1280, 720); continue; }
      paint((k) => [...c, p.mask[k][s] * 0.75]);
      g.drawImage(mask, 0, 0, 1280, 720);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }
  const bw = 1280 / COLS;
  const bh = 720 / ROWS;
  if (p.box && t >= p.box.from && t < p.box.to) {
    const { x, y, w, h } = p.box;
    g.drawImage(still, x * bw, y * bh, w * bw, h * bh, x * bw, y * bh, w * bw, h * bh);
  }
  if ($('only').checked) {
    const seg = r.segments.find((s) => t < s.end) ?? r.segments.at(-1);
    const holes = new Set(r.holes.filter((h) => t >= h.start && t < h.end).flatMap((h) => h.blocks));
    paint((k) => [0.004, 0.003, 0.007, holes.has(k) ? 1 : seg.filmedAt === null ? 0.94 : 0.94 * (1 - Math.min(1, Math.max(0, Math.max(...r.map[k]) - 0.3) / 0.35))]);
    g.imageSmoothingQuality = 'high';
    g.globalAlpha = reveal;
    g.drawImage(mask, 0, 0, 1280, 720);
    g.globalAlpha = 1;
  }
  $('seek').value = t;
  bands(t, reveal);
}
function paint(fn) {
  const m = mask.getContext('2d');
  const img = m.createImageData(COLS, ROWS);
  for (let k = 0; k < COLS * ROWS; k++) {
    const [r, gr, b, a] = fn(k);
    img.data.set([r ** (1 / 2.2) * 255, gr ** (1 / 2.2) * 255, b ** (1 / 2.2) * 255, a * 255], k * 4);
  }
  m.putImageData(img, 0, 0);
}

function bands(t, reveal) {
  const { result: r, length } = shown;
  const { g: c, w, h } = fit($('read'));
  c.save();
  c.beginPath();
  c.rect(0, 0, w * reveal, h);
  c.clip();
  const px = w / length;
  const band = (h - 34) / 2;
  const clamp = (x) => Math.max(-1, Math.min(1, x));
  for (const s of r.segments) {
    for (let x = s.start; x < s.end; x += STEP) {
      const width = Math.min(STEP, s.end - x) * px;
      if (s.filmedAt !== null) cell(c, x * px, 24, width, band, lightAt(s.filmedAt + x - s.start + STEP / 2, chips));
      const i = Math.min(r.read[0].length - 1, Math.round((x + STEP / 2) * FPS));
      cell(c, x * px, 30 + band, width, band, r.read.map((ch) => clamp(ch[i])));
    }
    c.font = "500 15px 'Special Gothic Variable', sans-serif";
    c.fillStyle = '#cfc9da';
    const label = s.filmedAt === null ? 'No beacon light' : time(s.filmedAt);
    if ((s.end - s.start) * px > c.measureText(label).width + 12) c.fillText(label, s.start * px + (s.start ? 9 : 0), 15);
    if (s.start) { c.fillStyle = '#fff'; c.fillRect(s.start * px - 2, 0, 4, h); }
  }
  for (const x of r.holes) { c.strokeStyle = '#fff'; c.lineWidth = 3; c.strokeRect(x.start * px, 28 + band, (x.end - x.start) * px, band + 4); }
  c.fillStyle = '#15121c';
  c.fillRect(t * px - 3, 20, 6, h);
  c.fillStyle = '#fff';
  c.fillRect(t * px - 1, 20, 2, h);
  c.restore();
}
