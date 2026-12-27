import './style.css';
import { colorOf, css, roundShownAt } from './code.js';
import { chips, hexOf, lightNow, now, preload, start, status } from './beacon.js';
import { createHead } from './head.js';
import { liveTape } from './tape.js';
import { draw, hasClip, headline, open, replay } from './bench.js';
import { openRecorder } from './record.js';

const $ = (id) => document.getElementById(id);
const root = document.documentElement.style;
start();

let held = matchMedia('(prefers-reduced-motion: reduce)').matches;
const hold = $('hold');
const label = () => { hold.setAttribute('aria-pressed', held); hold.textContent = held ? 'Let the light move' : 'Hold the light still'; };
hold.onclick = () => { held = !held; label(); };
label();

let head;
createHead($('head')).then((h) => { head = h; }).catch(() => { $('head').hidden = true; }); // no WebGL: the page still works
addEventListener('pointermove', (e) => { if (head && !held) { head.look.x = (e.clientX / innerWidth) * 2 - 1.3; head.look.y = (e.clientY / innerHeight) * 2 - 1; } });

const seen = new Set();
const watch = new IntersectionObserver((es) => es.forEach((e) => (e.isIntersecting ? seen.add(e.target.className) : seen.delete(e.target.className))));
document.querySelectorAll('main > section').forEach((s) => watch.observe(s));

// The page itself drifts slowly towards the round's first colours; only the head wears the fast code.
const ground = [colorOf(1, -0.4), colorOf(-1, 0.6)];
let last = 0; let round = 0; let still = null; let ease = 1; let frozen = false;
function frame() {
  requestAnimationFrame(frame);
  if ($('rec').open) return;
  if (seen.has('hero')) {
    const l = held ? (still ??= lightNow()) : (still = null, lightNow());
    const [a, b] = l ? [colorOf(l[0], l[1]), colorOf(l[2], l[3])] : ground;
    head?.render(a, b, 0);
  }
  if (seen.has('bench')) draw();
  if (performance.now() - last < 100) return;
  last = performance.now();
  const t = now();
  const r = roundShownAt(t);
  const c = chips.get(r);
  const slow = chips.get(r - (r % 4)) ?? c; // the page changes colour every 12 seconds
  if (c && (!held || !frozen)) {
    frozen = held;
    [[slow[0][0], slow[0][1]], [slow[0][2], slow[0][3]]].forEach(([p, q], i) => {
      const to = colorOf(p, q);
      ground[i] = ground[i].map((v, k) => v + (to[k] - v) * ease);
    });
    ease = 0.035; // the first colours arrive at once, later ones drift in
    root.setProperty('--l', css(ground[0]));
    root.setProperty('--r', css(ground[1]));
    liveTape($('tape'), t, chips);
    const l = lightNow();
    $('swl').style.background = css(colorOf(l[0], l[1]));
    $('swr').style.background = css(colorOf(l[2], l[3]));
  }
  if (held && frozen && round) {
    if (!$('clock').textContent.startsWith('Held')) $('clock').textContent = `Held at ${new Date(t * 1000).toLocaleTimeString()}`;
    return;
  }
  if (c && r !== round) {
    round = r;
    $('hex').textContent = `${hexOf(r).slice(0, 16)}`;
    $('round').textContent = `Public random number ${r.toLocaleString()}`;
  }
  $('clock').textContent = status.live ? `The light right now, ${new Date(t * 1000).toLocaleTimeString()}` : status.failed ? 'Cannot reach the random number network. Retrying' : 'Reaching the random number network';
}
frame();

document.querySelectorAll('[data-record]').forEach((b) => { b.onclick = openRecorder; });
const take = (file) => {
  if (!file) return;
  $('source').textContent = `Checking ${file.name}. It stays on this computer.`;
  open({ blob: file, name: file.name });
};
$('file').onchange = (e) => { take(e.target.files[0]); e.target.value = ''; };
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); if (!$('rec').open && e.dataTransfer.files[0]) { $('bench').scrollIntoView(); take(e.dataTransfer.files[0]); } });

// The sample loads early so it is ready by the time someone scrolls down, unless they brought their own clip first.
async function loadSample() {
  if (hasClip()) return;
  try {
    headline('Loading the sample');
    const meta = await (await fetch('/sample.json')).json();
    preload(meta.rounds);
    const blob = await (await fetch('/sample.mp4')).blob();
    if (hasClip()) return;
    if (meta.about) $('source').textContent = meta.about;
    open({ blob, name: 'sample', claim: meta.claim, sample: true });
  } catch { if (!hasClip()) headline('The sample did not load. Record a clip or check a video instead.'); }
}
setTimeout(loadSample, 1500);
new IntersectionObserver(([e], o) => { if (e.isIntersecting) { o.disconnect(); replay(); } }, { threshold: 0.4 }).observe(document.querySelector('.work'));
