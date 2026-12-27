import test from 'node:test';
import assert from 'node:assert/strict';
import { examine, template, toSignals } from '../src/decode.js';
import { plan } from '../src/attacks.js';
import { beacon, film } from './sim.js';

const claim = 1798390000.4;
const now = claim + 5000;
const rounds = new Map([...beacon(claim - 90, claim + 120), ...beacon(now - 150, now + 60), ...beacon(claim - 86490, claim - 86280)]);
const frames = film({ start: claim, seconds: 30, rounds });
const look = (p) => examine(toSignals(p.frames), template(p.claim - 60, p.claim + 90, rounds));
const base = look({ frames, claim });
const expected = { cut: 'cut', paste: 'patched', tint: 'wash', redate: 'none', relight: 'whole' };
for (const [id, verdict] of Object.entries(expected)) {
  test(`attack "${id}" ends in "${verdict}"`, () => assert.equal(look(plan(id, { frames, map: base.map, rounds, claim, now })).verdict, verdict));
}
