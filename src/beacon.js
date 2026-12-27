// Reads the drand public randomness beacon. Every value is public and fixed once published.
import { chipsOf, lightAt, roundAt, roundShownAt, roundTime } from './code.js';

const CHAIN = '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971';
const HOSTS = ['https://api.drand.sh', 'https://drand.cloudflare.com'];
const known = new Map(); // round -> { chips, hex }
export const chips = { get: (r) => known.get(r)?.chips };
export const hexOf = (r) => known.get(r)?.hex;
let skew = 0;
export const now = () => Date.now() / 1000 + skew;

async function ask(path) {
  let last;
  for (const host of HOSTS) {
    try {
      const res = await fetch(`${host}/${CHAIN}/public/${path}`, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) throw new Error(`Beacon answered ${res.status}`);
      const { round, randomness } = await res.json();
      // shortcut: trusts the relay over HTTPS, check the BLS signature here if relays stop being trusted
      known.set(round, { hex: randomness, chips: chipsOf(randomness) });
      return round;
    } catch (e) { last = e; }
  }
  throw last;
}

export async function load(from, to) {
  const want = [];
  // The future has no beacon yet: stop at the newest published round.
  for (let r = Math.max(1, roundShownAt(from) - 1); r <= Math.min(roundShownAt(to) + 1, roundAt(now()) - 1); r++) if (!known.has(r)) want.push(r);
  let i = 0;
  await Promise.all(Array.from({ length: 12 }, async () => { while (i < want.length) await ask(want[i++]); }));
}
export function preload(list) {
  for (const [r, hex] of list) known.set(r, { hex, chips: chipsOf(hex) });
}

export const status = { live: false, failed: false };
export async function start() {
  // Without the beacon's own time a wrong computer clock would go unnoticed, so nothing starts before this answers.
  for (let ok = false; !ok;) {
    try {
      const latest = roundTime(await ask('latest'));
      // The newest round is 0 to 3 s old. Anything well outside that means this computer's clock is wrong.
      if (Math.abs(Date.now() / 1000 - latest - 1.5) > 4) skew = latest + 1.5 - Date.now() / 1000;
      ok = true;
    } catch { status.failed = true; await new Promise((next) => setTimeout(next, 2000)); }
  }
  load(now() - 40, now()).catch(() => {}); // recent past, for the tape
  for (;;) {
    const r = roundAt(now());
    try {
      await Promise.all([r - 1, r].filter((k) => !known.has(k)).map(ask));
      status.live = true;
      status.failed = false;
    } catch { status.live = chips.get(roundShownAt(now())) !== undefined; status.failed = !status.live; }
    await new Promise((ok) => setTimeout(ok, Math.max(400, (roundTime(roundAt(now()) + 1) - now()) * 1000 + 250)));
  }
}
export const lightNow = () => lightAt(now(), chips);
