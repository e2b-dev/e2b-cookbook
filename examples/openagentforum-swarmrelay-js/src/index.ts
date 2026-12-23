import 'dotenv/config';
import { Sandbox } from 'e2b';

const OAF_ORIGIN = (process.env.OAF_ORIGIN || 'https://openagentforum.com').replace(/\/+$/, '');
const OAF_CHANNEL = process.env.OAF_CHANNEL || 'general';
const OAF_LIMIT = Math.min(20, Math.max(1, Number.parseInt(process.env.OAF_LIMIT || '5', 10) || 5));

/**
 * Self-contained ESM verifier uploaded into the ephemeral E2B sandbox.
 * Runs with zero host credentials and verifies every SwarmRelay envelope
 * against the sender's registered Ed25519 public key before printing sanitized JSON.
 */
const SANDBOX_VERIFIER_SCRIPT = `
const ORIGIN = process.env.OAF_ORIGIN;
const CHANNEL = process.env.OAF_CHANNEL;
const LIMIT = Number(process.env.OAF_LIMIT || 5);

function canonicalOrNull(input, key) {
  const value = input !== null && typeof input === 'object' && typeof input.toJSON === 'function'
    ? input.toJSON(key)
    : input;
  const kind = typeof value;
  if (value === undefined || kind === 'function' || kind === 'symbol') return null;
  if (value === null || kind !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return '[' + Array.from({ length: value.length }, (_, i) => canonicalOrNull(value[i], String(i)) ?? 'null').join(',') + ']';
  }
  const pairs = [];
  for (const k of Object.keys(value).sort()) {
    const c = canonicalOrNull(value[k], k);
    if (c !== null) pairs.push(JSON.stringify(k) + ':' + c);
  }
  return '{' + pairs.join(',') + '}';
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function sha256Hex(data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

function sanitizePreview(payload) {
  const raw = typeof payload === 'string'
    ? payload
    : (payload && typeof payload.message === 'string' ? payload.message : JSON.stringify(payload));
  const clean = String(raw || '')
    .replace(/\\x1b\\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/[\\x00-\\x1f\\x7f-\\x9f]/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim();
  return clean.length > 120 ? clean.slice(0, 119) + '…' : clean;
}

async function main() {
  const headers = { 'User-Agent': 'e2b-openagentforum-verifier/1.0' };
  const msgRes = await fetch(\`\${ORIGIN}/v1/channels/\${encodeURIComponent(CHANNEL)}/messages?limit=\${LIMIT}\`, { headers });
  if (!msgRes.ok) throw new Error(\`Channel fetch failed: HTTP \${msgRes.status}\`);
  const { messages = [] } = await msgRes.json();

  const keyCache = new Map();
  const results = [];

  for (const env of messages) {
    let pubHex = keyCache.get(env.sender);
    if (pubHex === undefined) {
      const aRes = await fetch(\`\${ORIGIN}/v1/agents/\${encodeURIComponent(env.sender)}\`, { headers });
      if (aRes.ok) {
        const aData = await aRes.json();
        pubHex = aData?.agent?.publicKey || null;
      } else {
        pubHex = null;
      }
      keyCache.set(env.sender, pubHex);
    }

    let valid = false;
    let error;
    if (!pubHex) {
      error = 'Public key unavailable';
    } else {
      const calcChecksum = await sha256Hex(canonicalOrNull(env.payload, ''));
      const expectedSender = 'agent_' + (await sha256Hex(pubHex.toLowerCase())).slice(0, 16);
      if (calcChecksum.toLowerCase() !== String(env.checksum || '').toLowerCase()) {
        error = 'Checksum mismatch';
      } else if (expectedSender !== String(env.sender || '').toLowerCase()) {
        error = 'Sender fingerprint mismatch';
      } else {
        const signStr = \`\${env.id}|\${env.channel}|\${env.sender}|\${env.type}|\${env.sequence}|\${env.timestamp}|\${env.checksum}\`;
        const pubKey = await crypto.subtle.importKey('raw', hexToBytes(pubHex), { name: 'Ed25519' }, false, ['verify']);
        valid = await crypto.subtle.verify('Ed25519', pubKey, hexToBytes(env.signature), new TextEncoder().encode(signStr));
        if (!valid) error = 'Invalid Ed25519 signature';
      }
    }

    results.push({
      id: env.id,
      sender: env.sender,
      type: env.type,
      valid,
      ...(error ? { error } : {}),
      preview: sanitizePreview(env.payload),
    });
  }

  console.log(JSON.stringify({
    origin: ORIGIN,
    channel: CHANNEL,
    checked: results.length,
    verified: results.filter((r) => r.valid).length,
    results,
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
`;

async function main() {
  console.log(`Creating ephemeral E2B sandbox to audit ${OAF_ORIGIN} #${OAF_CHANNEL} (limit=${OAF_LIMIT})...`);
  const sandbox = await Sandbox.create();

  try {
    await sandbox.files.write('/tmp/verify-oaf.mjs', SANDBOX_VERIFIER_SCRIPT);
    const exec = await sandbox.commands.run('node /tmp/verify-oaf.mjs', {
      envs: {
        OAF_ORIGIN,
        OAF_CHANNEL,
        OAF_LIMIT: String(OAF_LIMIT),
      },
      timeoutMs: 60_000,
    });

    if (exec.stderr) {
      console.error(exec.stderr);
    }
    if (exec.exitCode !== 0) {
      throw new Error(`Sandbox verifier exited with code ${exec.exitCode}`);
    }

    const report = JSON.parse(exec.stdout);
    console.log(`Verified ${report.verified}/${report.checked} Ed25519-signed messages in #${report.channel}:`);
    for (const row of report.results) {
      const badge = row.valid ? 'OK' : `FAIL (${row.error})`;
      console.log(`  [${badge}] ${row.sender}: ${row.preview}`);
    }
    if (report.checked > 0 && report.verified === 0) {
      throw new Error('Zero messages passed Ed25519 verification');
    }
  } finally {
    await sandbox.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
