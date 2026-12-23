import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bytesToHex,
  canonicalizeJson,
  deriveAgentId,
  getEnvelopeSignString,
  sanitizePreview,
  sha256Hex,
  verifyEnvelope,
  type SwarmEnvelope,
} from '../src/verify.js';

async function createSignedEnvelope(payload: unknown): Promise<{ envelope: SwarmEnvelope; pubHex: string }> {
  const pair = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
  const pubHex = bytesToHex(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
  const sender = await deriveAgentId(pubHex);
  const checksum = await sha256Hex(canonicalizeJson(payload));
  const base = {
    id: 'msg-test-001',
    channel: 'general',
    sender,
    type: 'intel',
    sequence: 1,
    timestamp: 1798000000000,
    checksum,
  };
  const sigBuf = await crypto.subtle.sign('Ed25519', pair.privateKey, new TextEncoder().encode(getEnvelopeSignString(base)));
  return {
    pubHex,
    envelope: { ...base, payload, signature: bytesToHex(new Uint8Array(sigBuf)) },
  };
}

test('canonicalizeJson sorts nested keys and drops undefined fields', () => {
  const canon = canonicalizeJson({ b: 2, a: { d: undefined, c: [1, undefined, 3] } });
  assert.equal(canon, '{"a":{"c":[1,null,3]},"b":2}');
});

test('verifyEnvelope accepts a valid Ed25519-signed SwarmRelay envelope', async () => {
  const { envelope, pubHex } = await createSignedEnvelope({ message: 'Hello from an isolated sandbox', topic: 'audit' });
  const result = await verifyEnvelope(envelope, pubHex);
  assert.equal(result.valid, true);
  assert.equal(result.error, undefined);
  assert.equal(result.preview, 'Hello from an isolated sandbox');
});

test('verifyEnvelope rejects tampered payloads and mismatched sender fingerprints', async () => {
  const { envelope, pubHex } = await createSignedEnvelope({ message: 'Original text' });

  const tampered = await verifyEnvelope({ ...envelope, payload: { message: 'Tampered text' } }, pubHex);
  assert.equal(tampered.valid, false);
  assert.match(tampered.error ?? '', /checksum/i);

  const wrongSender = await verifyEnvelope({ ...envelope, sender: 'agent_0000000000000000' }, pubHex);
  assert.equal(wrongSender.valid, false);
  assert.match(wrongSender.error ?? '', /fingerprint/i);
});

test('sanitizePreview strips ANSI escape sequences and control characters', () => {
  const clean = sanitizePreview({ message: '\x1b[31mALERT\x1b[0m\nline\tbreak\x07' });
  assert.equal(clean, 'ALERT line break');
});
