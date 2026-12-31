/**
 * Sandbox startup failure attribution + bounded retry for E2B sandboxes.
 *
 * Root cause: when Sandbox.create() fails, the raw error string mixes together
 * quota exhaustion, image/template problems, auth failures, network timeouts
 * and control-plane 5xx. Agent loops treat all of them as "try again", which
 * wastes quota and, worse, turns a deterministic config error into a long
 * non-reproducible tool call. The decision of *what* to retry should live
 * outside the agent's reasoning loop.
 *
 * This example keeps attribution pure and SDK-agnostic: `start` is injected, so
 * the classifier can be unit-tested and reused with any E2B client version.
 * Run: npx tsx examples/sandbox-failure-attribution-js/index.ts
 */

export type FailureClass = 'transient' | 'permanent' | 'auth' | 'quota' | 'unknown';

export interface Attribution {
  readonly kind: FailureClass;
  readonly retryable: boolean;
  readonly reason: string;
  readonly hint: string;
}

export interface Attempt {
  readonly attempt: number;
  readonly waitedMs: number;
  readonly error: string;
  readonly attribution: Attribution;
}

export interface RunReport {
  readonly ok: boolean;
  readonly attempts: readonly Attempt[];
  readonly finalClass: FailureClass | null;
  readonly totalWaitMs: number;
}

/** Ordered: first match wins, so specific signatures beat generic "timeout". */
const RULES: readonly { kind: FailureClass; pattern: RegExp; reason: string; hint: string }[] = [
  { kind: 'auth', pattern: /401|unauthori[sz]ed|invalid api key|forbidden|403/i,
    reason: 'credentials rejected', hint: 'Check E2B_API_KEY; do not retry.' },
  { kind: 'quota', pattern: /quota|rate.?limit|429|concurrent.?sandbox|limit exceeded/i,
    reason: 'account or concurrency quota exhausted', hint: 'Release paused sandboxes; retry only after cooldown.' },
  { kind: 'permanent', pattern: /template|image|not found|404|invalid (argument|config)|400|422/i,
    reason: 'template or argument is invalid', hint: 'Fix the template ID or arguments; retry cannot help.' },
  { kind: 'transient', pattern: /timeout|timed out|econnreset|socket hang up|5\d{2}|unavailable|network/i,
    reason: 'control plane or network temporarily unavailable', hint: 'Bounded backoff with jitter is appropriate.' },
];

const UNKNOWN: Attribution = {
  kind: 'unknown', retryable: false,
  reason: 'error signature not recognised',
  hint: 'Treat as terminal and log the raw error; add a rule once the signature is known.',
};

export function attribute(error: unknown): Attribution {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  for (const r of RULES) {
    if (r.pattern.test(msg)) {
      return { kind: r.kind, retryable: r.kind === 'transient', reason: r.reason, hint: r.hint };
    }
  }
  return UNKNOWN;
}

/** Full jitter keeps parallel agent tool calls from retrying in lockstep. */
export function backoffMs(attempt: number, random: () => number = Math.random): number {
  const ceiling = Math.min(8_000, 400 * 2 ** Math.max(0, attempt - 1));
  return Math.floor(random() * ceiling);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function runWithAttribution<T>(
  start: (attempt: number) => Promise<T>,
  { maxAttempts = 3, random = Math.random, wait = sleep } = {},
): Promise<RunReport & { value?: T }> {
  const attempts: Attempt[] = [];
  for (let n = 1; n <= maxAttempts; n += 1) {
    try {
      const value = await start(n);
      return { ok: true, attempts, finalClass: null, totalWaitMs: attempts.reduce((s, a) => s + a.waitedMs, 0), value };
    } catch (e) {
      const attribution = attribute(e);
      const waitedMs = attribution.retryable && n < maxAttempts ? backoffMs(n, random) : 0;
      attempts.push({ attempt: n, waitedMs, error: e instanceof Error ? e.message : String(e), attribution });
      if (!attribution.retryable || n === maxAttempts) break;
      await wait(waitedMs);
    }
  }
  return {
    ok: false,
    attempts,
    finalClass: attempts.at(-1)?.attribution.kind ?? null,
    totalWaitMs: attempts.reduce((s, a) => s + a.waitedMs, 0),
  };
}

/** Structured report an agent loop can consume without parsing prose. */
export function formatReport(r: RunReport): string {
  const lines = [`ok=${r.ok} attempts=${r.attempts.length} waited=${r.totalWaitMs}ms final=${r.finalClass ?? '-'}`];
  for (const a of r.attempts) {
    lines.push(`  #${a.attempt} [${a.attribution.kind}] retryable=${a.attribution.retryable} wait=${a.waitedMs}ms`);
    lines.push(`     reason: ${a.attribution.reason}`);
    if (a.attempt === r.attempts.length) lines.push(`     hint: ${a.attribution.hint}`);
  }
  return lines.join('\n');
}

if (process.argv[1]?.includes('sandbox-failure-attribution-js')) {
  // Deterministic demo: no network, no API key needed.
  const cases = [
    new Error('429 quota exceeded: concurrent sandbox limit'),
    new Error('401 Unauthorized: invalid api key'),
    new Error('template not found: custom-python-13'),
    new Error('connect ETIMEDOUT to control plane'),
    new Error('503 Service Unavailable'),
  ];
  for (const c of cases) {
    const a = attribute(c);
    console.log(`${c.message}\n  -> ${a.kind} retryable=${a.retryable}: ${a.reason}`);
  }
  void runWithAttribution(
    async (n) => { if (n < 3) throw new Error('504 Gateway Timeout'); return 'sandbox-ready'; },
    { random: () => 0.5, wait: async () => {} },
  ).then((r) => console.log(`\nRun demo:\n${formatReport(r)}\nvalue=${r.value}`));
}
