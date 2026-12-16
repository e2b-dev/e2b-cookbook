# Claude Code with Rein runtime security in an E2B sandbox

This example runs [Claude Code](https://docs.anthropic.com/en/docs/claude-code) in an [E2B](https://e2b.dev) sandbox with the [Rein](https://reinsec.io) sensor switched on. Rein runs inside the agent's process and records each run in its **Execution Feed**: the prompt, every tool call and command, the files the agent touched and the response.

It uses the public `rein-claude` template, which has Claude Code and the Rein sensor pre-installed. See the [Rein guide](https://e2b.dev/docs/security/rein) in the E2B docs.

## What it does

1. Creates a sandbox from `rein-claude` with your `REIN_API_KEY`. Your Anthropic key stays outside the sandbox: E2B injects it into Claude Code's requests to `api.anthropic.com`.
2. Writes a small project with a `.env` file holding fake database and Stripe credentials.
3. Asks Claude Code which external services the app connects to. To answer, the agent reads the code and the `.env` file.
4. Prints the answer and kills the sandbox.

Then open the Execution Feed in the Rein portal. The run is there with the prompt, the files Claude Code read and the commands it ran. The **API calls reading secrets files** search in the feed finds the `.env` read.

## Setup

1. Get your keys:

   - [E2B API key](https://e2b.dev/dashboard)
   - `REIN_API_KEY`: in the Rein portal, open **Applications** and click **Copy API Key**. No Rein account yet? [Book a demo](https://reinsec.io/book-a-demo/) or write to info@reinsec.io.
   - An [Anthropic API key](https://console.anthropic.com/settings/keys), stored as an [E2B secret](https://e2b.dev/docs/secrets) named `anthropic-api-key`: enter that name in the **Label** field in the [E2B Console](https://e2b.dev/dashboard), in the same project as your E2B API key.

2. Copy the environment template and fill in your keys:

   ```bash
   cp .env.template .env
   ```

3. Install dependencies and run the example:

   ```bash
   npm install
   npm start
   ```

You should see Claude Code's list of services (PostgreSQL and Stripe), then the run in the Rein Execution Feed.

## Options

| Variable | Default | Effect |
| --- | --- | --- |
| `REIN_APP_NAME` | `e2b-claude-code` | Rein application the runs are reported under. |
| `ANTHROPIC_SECRET_NAME` | `anthropic-api-key` | Name of the E2B secret that holds your Anthropic key. |

## Egress

The sensor sends its events to `reinsec.app` and `*.reinsec.app` over HTTPS (443). If you restrict the sandbox's outbound traffic, allow those hosts and `api.anthropic.com`.
