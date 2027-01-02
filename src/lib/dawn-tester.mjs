// Dawn Tester v1 — the one server-side judge of the fleet tester code (canon: TESTER UNLOCK CODE).
//
// Platform-neutral on purpose: no imports, no storage, no crypto of its own. A product's adapter makes the SHA-256
// (node:crypto or WebCrypto), reads and writes its own store, and asks this file what the answer is:
//   isCode(sha256Hex(normalise(text)))      is this the tester code? Only its hash is written anywhere.
//   claim({ granted, standing })            'already' | 'refuse' | 'grant'
//   revoke({ granted })                     'revoke' | 'refuse'
// Rules both products keep: a tester is never counted as a customer (tierLabel, the note mark), a claim never touches
// a gift code or a payment record, a real standing is never overwritten, and a revoke ends the grant at once.
//
// A server cannot load code by URL, so a product keeps a byte-identical copy and pins it with SHA256SUMS in its own
// suite. v1 is frozen: a changed rule goes into v2/. Suite: node --test lib/dawn-tester/v1/dawn-tester.test.mjs

export const CODE_SHA256 = '565322e5a551ec75203e64873e0c2452eac51dd6aacef20e736216abe23508f5';
export const LABEL = 'tester';
export const NOTE_PREFIX = 'TESTER GRANT';

/** What gets hashed: case and the spaces around a typed code do not matter. */
export function normalise(text) {
  return typeof text === 'string' ? text.trim().toUpperCase() : '';
}

/** Constant-time compare of two SHA-256 hex strings. Anything that is not one never matches. */
export function sameHash(a, b) {
  const hex = /^[0-9a-f]{64}$/;
  if (typeof a !== 'string' || typeof b !== 'string' || !hex.test(a) || !hex.test(b)) return false;
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function isCode(hashHex) {
  return sameHash(hashHex, CODE_SHA256);
}

/** The label for logs, headers and analytics: a tester is never labelled as the tier it was given. */
export function tierLabel(tier, tester) {
  return tester ? LABEL : tier;
}

/** A stored grant carries this mark in its note, so tester rows stay apart from paid rows for ever. */
export function isGrantNote(note) {
  return typeof note === 'string' && note.startsWith(NOTE_PREFIX);
}

/** granted = a tester grant is running; standing = a paid tier, a running gift or an active subscription. */
export function claim({ granted, standing }) {
  return granted ? 'already' : standing ? 'refuse' : 'grant';
}

/** Only a tester grant can be revoked; a paid standing or a gift is refused untouched. */
export function revoke({ granted }) {
  return granted ? 'revoke' : 'refuse';
}
