# Check agent identity provisioning inside E2B

Before running browser workers, verify that the sandbox can provision a
separate Humanless identity with email and TOTP. Python checks its channels,
status and expiry, then verifies that the original starter identity received
a synthetic email challenge. The two IDs must differ. The new identity
expires automatically. This checks provisioning and the demo message path.
It does not enroll an authenticator at a site or test your own mail server.

The TypeScript host sees only a success marker. Keep the identity response
inside the sandbox because it can include an authenticator seed.
See the [Humanless API](https://usehumanless.com/docs/api.md).

## Run

Use Node 22.19 or later. Run these commands in this directory.

```sh
npm ci
cp .env.template .env
```

Set E2B_API_KEY in .env, then run `npm start`. Expect “Identity and challenge checks passed in
the sandbox.” The sandbox uses E2B compute and is killed in a finally block,
with a 90-second lifetime as a fallback. No model or Humanless account is
needed. The demo is rate limited. If it returns HTTP 429, wait before retrying.

The demo key stays in Python memory. Only run trusted code in this sandbox.
Avoid printing execution objects, response bodies or request headers.
