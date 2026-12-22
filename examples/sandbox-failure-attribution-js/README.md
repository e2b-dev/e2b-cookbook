# Sandbox failure attribution (JS/TS)

When `Sandbox.create()` fails, agents usually retry blindly. This example
classifies the failure first, then only retries signatures that can actually
recover (timeouts, control-plane 5xx, network resets). Auth, quota, and
template errors fail fast with an actionable hint.

## Run

```bash
npx tsx examples/sandbox-failure-attribution-js/index.ts
```

No API key and no network are needed: the demo feeds five representative error
signatures through `attribute()`, then runs a deterministic three-attempt
`runWithAttribution()` with a stubbed start function.

## What it gives you

- `attribute(error)` -> `{ kind, retryable, reason, hint }`, ordered rules so
  specific signatures beat generic `timeout` matches.
- `backoffMs(attempt)` -> full-jitter bounded backoff (cap 8s), so parallel
  tool calls do not retry in lockstep.
- `runWithAttribution(start)` -> a `RunReport` with every attempt, its
  attribution, and total wait time.
- `formatReport(report)` -> a compact structured string an agent loop can log
  instead of parsing a stack trace.

`start` is injected, so the classifier works with any E2B client version and
can be tested without creating sandboxes.
