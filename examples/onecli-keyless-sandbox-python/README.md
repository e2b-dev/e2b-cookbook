# Call an API from an E2B sandbox that holds no key, with OneCLI

This example calls an API that needs a key from an [E2B](https://e2b.dev) sandbox that has none. The key stays in a [OneCLI](https://onecli.sh) vault. The sandbox's HTTPS calls go through the OneCLI gateway, which adds the key on the way out.

It follows the [E2B guide](https://onecli.sh/docs/guides/sandboxes/e2b) in the OneCLI docs. The same example in TypeScript: [onecli-keyless-sandbox-js](../onecli-keyless-sandbox-js).

## What it does

1. Calls `https://httpbin.org/bearer` from your machine with no key. It answers `401`.
2. Starts a OneCLI agent session on your vault, and an E2B sandbox with that session's settings. The sandbox's network is limited to OneCLI: every other host is denied.
3. Runs the session's setup command in the sandbox once. It writes the certificate files the session's settings point at.
4. Makes the same call from inside the sandbox. It answers `200`, because the gateway added the vault's key.
5. Kills the sandbox and ends the session.

## Setup

1. Get your keys:

   - [E2B API key](https://e2b.dev/dashboard)
   - `ONECLI_AUTH_KEY`: the auth key of a machine identity on your vault. Make one on the vault's **Access** page, under **Machines**. See [Make a machine identity](https://onecli.sh/docs/guides/access#make-a-machine-identity). The auth key starts agent sessions and manages nothing. It stays with your code and never goes into the sandbox.

   The session starts on that machine's vault. The vault needs a service for `httpbin.org`. A new OneCLI account's vault holds one, the **Test key**.

2. Copy the environment template and fill in your keys:

   ```bash
   cp .env.template .env
   ```

3. Install dependencies and run the example:

   ```bash
   uv run main.py
   ```

You should see:

```text
With no key:        401
From the sandbox:   200
```

## Options

| Variable | Default | Effect |
| --- | --- | --- |
| `ONECLI_VAULT` | The machine's own vault | The name of another vault the key can use. `onecli vaults list` prints yours. |

## Use your own APIs

Add a service to the vault, such as GitHub or Stripe, and call its own address from the sandbox the same way. `services="all"` gives the session every service in the vault. To limit it, pass a list of service ids instead.

## Good to know

- **Lifetime.** The example gives the sandbox and the session 10 minutes, and ends both when it finishes. For longer work, raise `LIFETIME_SECONDS`. Keep the session's `ttl_seconds` at least as long as the sandbox's `timeout`, or the sandbox's calls start to fail with `407`.
- **Node clients in the sandbox.** Behind the allow list, Node's `http` and `https` modules and axios fail, because they send no host name to the gateway. Give them `session.base_url(host)` instead. See the [SDK reference](https://onecli.sh/docs/sdks/python#a-client-that-cannot-use-a-proxy).
- **Requires** Python 3.11 or later and [uv](https://docs.astral.sh/uv/).
