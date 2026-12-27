import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import { entryFor } from '../src/seal.js';
import { strength } from '../src/decode.js';
import { beacon, film } from './sim.js';

test('the log entry holds a signature any verifier accepts', async () => {
  const file = crypto.getRandomValues(new Uint8Array(5000));
  for (let i = 0; i < 20; i++) { // DER padding depends on random leading bytes
    const { spec } = await entryFor(file);
    const key = createPublicKey(Buffer.from(spec.signature.publicKey.content, 'base64').toString());
    assert.ok(verify('sha256', file, key, Buffer.from(spec.signature.content, 'base64')));
  }
});
test('the live meter separates a lit face from an unlit one', () => {
  const start = 1798390000.4;
  const rounds = beacon(start - 30, start + 30);
  const shift = (fr) => fr.map((f) => ({ t: f.t + start, rgb: f.rgb }));
  assert.ok(strength(shift(film({ start, seconds: 6, rounds })), rounds) > 0.6);
  assert.ok(strength(shift(film({ start, seconds: 6, rounds: null })), rounds) < 0.35);
});
