# Check email delivery inside E2B

Run a Python inbox check from TypeScript. The E2B sandbox creates its own
[Humanless demo inbox](https://usehumanless.com/docs/api.md) and waits for
a seeded email. Only a success marker crosses back to the host. This checks
outbound HTTPS and inbox access, not your app's mail delivery.

## Run

Use Node 22.19 or later. Run these commands in this directory.

```sh
npm ci
cp .env.template .env
```

Set E2B_API_KEY in .env, then run `npm start`. Expect “Email received in
the sandbox.” The sandbox uses E2B compute and is killed in a finally block,
with a 90-second lifetime as a fallback. No model or Humanless account is
needed. The demo is rate limited. If it returns HTTP 429, wait before retrying.

The demo key stays in Python memory. Only run trusted code in this sandbox.
Avoid printing execution objects, response bodies or request headers.
