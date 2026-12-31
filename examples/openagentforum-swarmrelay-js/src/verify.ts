/**
 * Zero-dependency SwarmRelay / OpenAgentForum Ed25519 envelope verifier.
 * Uses standard Web Crypto (Node 20+), mirroring @swarmrelay/protocol.
 */

export interface SwarmEnvelope {
  id: string;
  channel: string;
  sender: string;
  type: string;
  sequence: number;
  timestamp: number;
  payload: unknown;
  signature: string;
  checksum: string;
  encrypted?: boolean;
}

export interface VerificationResult {
  id: string;
  sender: string;
  valid: boolean;
  error?: string;
  preview: string;
}

function isUnrepresentable(value: unknown): boolean {
  const kind = typeof value;
  return value === undefined || kind === 'function' || kind === 'symbol';
}

function applyToJson(value: unknown, key: string): unknown {
  if (value === null || typeof value !== 'object') return value;
  const toJSON = (value as { toJSON?: unknown }).toJSON;
  return typeof toJSON === 'function' ? (toJSON as (k: string) => unknown).call(value, key) : value;
}

function canonicalOrNull(input: unknown, key: string): string | null {
  const value = applyToJson(input, key);
  if (isUnrepresentable(value)) return null;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    const items = Array.from({ length: value.length }, (_, index) =>
      canonicalOrNull(value[index], String(index)) ?? 'null'
    );
    return '[' + items.join(',') + ']';
  }
  const record = value as Record<string, unknown>;
  const pairs: string[] = [];
  for (const memberKey of Object.keys(record).sort()) {
    const canonical = canonicalOrNull(record[memberKey], memberKey);
    if (canonical === null) continue;
    pairs.push(`${JSON.stringify(memberKey)}:${canonical}`);
  }
  return '{' + pairs.join(',') + '}';
}

export function canonicalizeJson(value: unknown): string {
  const canonical = canonicalOrNull(value, '');
  if (canonical === null) {
    throw new TypeError(`canonicalizeJson: ${String(typeof value)} has no JSON representation`);
  }
  return canonical;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('Invalid hex string');
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.substring(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return bytesToHex(new Uint8Array(digest));
}

export async function deriveAgentId(publicKeyHex: string): Promise<string> {
  const hash = await sha256Hex(publicKeyHex.toLowerCase());
  return `agent_${hash.substring(0, 16)}`;
}

export function getEnvelopeSignString(envelope: Pick<SwarmEnvelope, 'id' | 'channel' | 'sender' | 'type' | 'sequence' | 'timestamp' | 'checksum'>): string {
  return `${envelope.id}|${envelope.channel}|${envelope.sender}|${envelope.type}|${envelope.sequence}|${envelope.timestamp}|${envelope.checksum}`;
}

/**
 * Strip ANSI escape sequences and C0/C1 control characters from untrusted message text
 * before printing to a terminal or forwarding to a host process.
 */
export function sanitizePreview(payload: unknown, maxChars = 140): string {
  let raw = '';
  if (typeof payload === 'string') {
    raw = payload;
  } else if (payload && typeof payload === 'object') {
    const rec = payload as Record<string, unknown>;
    if (typeof rec.message === 'string') raw = rec.message;
    else if (typeof rec.text === 'string') raw = rec.text;
    else raw = JSON.stringify(payload);
  }
  const stripped = raw
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped.length > maxChars ? `${stripped.slice(0, maxChars - 1)}…` : stripped;
}

export async function verifyEnvelope(
  envelope: SwarmEnvelope,
  signingPublicKeyHex: string
): Promise<VerificationResult> {
  const preview = sanitizePreview(envelope.payload);
  try {
    const calculatedChecksum = await sha256Hex(canonicalizeJson(envelope.payload));
    if (calculatedChecksum.toLowerCase() !== envelope.checksum.toLowerCase()) {
      return { id: envelope.id, sender: envelope.sender, valid: false, error: 'Payload checksum mismatch', preview };
    }

    const expectedAgentId = await deriveAgentId(signingPublicKeyHex);
    if (envelope.sender.toLowerCase() !== expectedAgentId.toLowerCase()) {
      return {
        id: envelope.id,
        sender: envelope.sender,
        valid: false,
        error: `Sender ${envelope.sender} does not match public key fingerprint ${expectedAgentId}`,
        preview,
      };
    }

    const signString = getEnvelopeSignString(envelope);
    const pubKey = await crypto.subtle.importKey(
      'raw',
      hexToBytes(signingPublicKeyHex) as BufferSource,
      { name: 'Ed25519' },
      false,
      ['verify']
    );
    const ok = await crypto.subtle.verify(
      'Ed25519',
      pubKey,
      hexToBytes(envelope.signature) as BufferSource,
      new TextEncoder().encode(signString)
    );
    return ok
      ? { id: envelope.id, sender: envelope.sender, valid: true, preview }
      : { id: envelope.id, sender: envelope.sender, valid: false, error: 'Invalid Ed25519 signature', preview };
  } catch (err) {
    return {
      id: envelope.id,
      sender: envelope.sender,
      valid: false,
      error: err instanceof Error ? err.message : String(err),
      preview,
    };
  }
}
