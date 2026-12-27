// Puts a file's fingerprint in Sigstore's public log, which stamps it with its own clock.
// Only the SHA-256 and a throwaway key leave the browser. The video never does.
const LOG = 'https://rekor.sigstore.dev/api/v1';
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
export const sha256 = async (buf) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)), (b) => b.toString(16).padStart(2, '0')).join('');

// WebCrypto signs as r||s; the log expects ASN.1 DER.
export function toDer(raw) {
  const int = (x) => {
    let i = 0;
    while (i < x.length - 1 && x[i] === 0) i++;
    const v = [...x.slice(i)];
    if (v[0] & 0x80) v.unshift(0);
    return [2, v.length, ...v];
  };
  const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
  return Uint8Array.from([0x30, body.length, ...body]);
}

export async function entryFor(buf) {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const sig = toDer(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, buf)));
  const pem = `-----BEGIN PUBLIC KEY-----\n${b64(await crypto.subtle.exportKey('spki', keys.publicKey)).replace(/.{64}/g, '$&\n').trimEnd()}\n-----END PUBLIC KEY-----\n`;
  return {
    apiVersion: '0.0.1',
    kind: 'hashedrekord',
    spec: { data: { hash: { algorithm: 'sha256', value: await sha256(buf) } }, signature: { content: b64(sig), publicKey: { content: btoa(pem) } } },
  };
}

async function call(path, body) {
  const res = await fetch(LOG + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`The public log answered ${res.status}`);
  return res.json();
}
const read = (entries) => Object.values(entries).map((e) => ({ time: e.integratedTime, index: e.logIndex }));

export const seal = async (buf) => read(await call('/log/entries', await entryFor(buf)))[0];

// Earliest seal for this exact file, or null.
export async function findSeal(buf) {
  const ids = await call('/index/retrieve', { hash: `sha256:${await sha256(buf)}` });
  if (!ids.length) return null;
  const found = await call('/log/entries/retrieve', { entryUUIDs: ids.slice(0, 10) });
  return found.flatMap(read).sort((a, b) => a.time - b.time)[0] ?? null;
}
