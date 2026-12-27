// Makes your own recording the sample on the page: node tools/use-my-clip.mjs path/to/lightstamp-1234567890.mp4
import { copyFileSync, writeFileSync } from 'node:fs';
import { roundShownAt } from '../src/code.js';

const file = process.argv[2] ?? '';
const claim = Number(/lightstamp-(\d{10})\.mp4$/.exec(file)?.[1]);
if (!claim) throw new Error('Give the path of an MP4 saved by Lightstamp. Its name holds the time, so do not rename it.');
const last = Math.min(roundShownAt(claim + 240), roundShownAt(Date.now() / 1000));
const rounds = [];
let next = roundShownAt(claim - 62);
await Promise.all(Array.from({ length: 8 }, async () => {
  while (next <= last) {
    const res = await fetch(`https://api.drand.sh/52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971/public/${next++}`);
    if (!res.ok) throw new Error(`The beacon answered ${res.status}. Try again.`);
    const { round, randomness } = await res.json();
    rounds.push([round, randomness]);
  }
}));
writeFileSync(new URL('../public/sample.json', import.meta.url), JSON.stringify({ claim, about: 'This is the sample clip, filmed with Lightstamp on a laptop.', rounds: rounds.sort((a, b) => a[0] - b[0]) }));
copyFileSync(file, new URL('../public/sample.mp4', import.meta.url));
console.log(`Your clip is now the sample. It is public wherever this site is, and ${rounds.length} beacon rounds were saved with it.`);
