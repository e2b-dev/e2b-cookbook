# Run Claude Code, OpenCode and Codex under NVIDIA OpenShell on E2B

Run three coding agents side by side, one bug each, and keep control of what they can reach. Each agent runs in its own [NVIDIA OpenShell](https://github.com/NVIDIA/OpenShell) sandbox on E2B, started through the [openshell-e2b](https://github.com/e2b-dev/openshell-e2b) compute driver.

- **Keys stay outside the sandbox.** The agent sees a placeholder. OpenShell adds the real key to requests for that agent's API host, and only when the request comes from that agent's binary or a program it started.
- **Everything else is blocked and logged.** Telemetry, update checks and any other request the agent makes are denied. The log records the denials it observes, with the program on connection records.
- **Results are graded outside the sandbox.** Only the fixed source file is graded; the test folder is also read, bounded, to detect edits. The original test runs against that file in a fresh E2B sandbox with no internet and no keys.

https://github.com/user-attachments/assets/9cc1a2f2-602b-4ff6-8e18-773345e99303

## How it fits together

```mermaid
flowchart TB
    H["main.ts on your machine<br/>(keys, openshell CLI, grading)"]
    H -->|"gRPC over local tunnel"| G["openshell-e2b gateway + driver<br/>(control VM, holds the keys)"]
    G --> W1["Worker 1: supervisor VM + agent VM<br/>Claude Code"]
    G --> W2["Worker 2: supervisor VM + agent VM<br/>OpenCode"]
    G --> W3["Worker 3: supervisor VM + agent VM<br/>Codex"]
    H -->|"one source file + original test"| V["Fresh E2B grader sandbox<br/>no internet, no keys"]
```

Each worker uses two E2B microVMs: an agent VM with no network of its own, and a supervisor VM that applies the policy to its traffic. Together with the gateway and the graders, a run uses up to ten E2B sandboxes at once, so check your plan's concurrency limit.

## Requirements

- Node 22.18 or later
- An [E2B API key](https://e2b.dev/dashboard)
- An [Anthropic API key](https://console.anthropic.com), for Claude Code and OpenCode
- An [OpenAI API key](https://platform.openai.com/api-keys), for Codex

Use project-scoped keys with a spend limit. See [Limits](#limits).

## 1. Start a gateway

In a checkout of [openshell-e2b](https://github.com/e2b-dev/openshell-e2b), follow its README to build the templates into your E2B team. Until e2b-dev/openshell-e2b#13 is merged, the coding-agent template is on its branch: `git switch feat/coding-agent-fleet`. Then build the coding-agent worker template and keep the gateway tunnel open:

```bash
npm run template:workload:agents
RESTART=1 OPENSHELL_WORKLOAD_TEMPLATE=openshell-workload-agents npm run connect
```

`RESTART=1` restarts the gateway's driver with this worker template, which removes the sandboxes it is running, so use a gateway whose running work you can discard. Without it, `npm run connect` reuses a driver that may run another template, such as the one from the OpenClaw example. When you're done, stop the tunnel and run `npm run demo:down` there to delete the control VM.

The worker template is E2B's `claude` template plus the OpenShell worker layers, the Codex CLI and OpenCode. Codex and OpenCode are pinned to a release.

The driver starts one worker template per gateway, which is why a single template carries all three agents.

## 2. Run the fleet

```bash
npm install
cp .env.example .env   # set E2B_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY and OPENSHELL_E2B_DIR
npm start
```

`CLAUDE_MODEL` sets the model for Claude Code and OpenCode (default `claude-haiku-4-5`).

The script imports three provider profiles ([Claude Code](./fleet-claude-code.yaml), [OpenCode](./fleet-opencode.yaml), [Codex](./fleet-codex.yaml)) and creates one provider per agent. Then each worker:

1. creates an OpenShell sandbox with its provider and uploads [repo/](./repo), a small library with three bugs and failing tests;
2. checks that its key inside the VM is an `openshell:resolve:…` placeholder;
3. runs its agent headless on one issue with `claude -p`, `opencode run` or `codex exec`;
4. sends back its source file, which is graded with the original test in a fresh offline E2B sandbox, and its test folder, which is compared with the original;
5. reads its sandbox's OpenShell log.

When the run ends, the script deletes the sandboxes, graders and providers it created, also on Ctrl+C or SIGTERM: a resource belongs to the run from the moment its create starts, and nothing new starts once cleanup has begun. It exits with 1 if any worker fails.

## What you see

```text
Results (51 s wall clock; graded with the original tests in a fresh offline sandbox)
  ✓ [1] claude   1-slugify   31 s
  ✓ [2] opencode 2-duration  36 s
  ✓ [3] codex    3-csv       51 s

OpenShell
  [1] claude   3 requests to api.anthropic.com + 10 other API routes with the key · denied: claude downloads.claude.ai, claude http-intake.logs.us5.datadoghq.com
  [2] opencode 4 requests to api.anthropic.com · denied: opencode models.opencode.ai, opencode registry.npmjs.org
  [3] codex    6 requests to api.openai.com · denied: git-remote-http github.com, codex api.github.com, codex chatgpt.com, codex ab.chatgpt.com
```

Your numbers will differ, since they depend on the models and the agents' choices. The pattern is stable:

- **Agents reach for the internet on their own.** Codex tries `github.com`, `api.github.com`, `chatgpt.com` and `ab.chatgpt.com`. No rule allows them, so OpenShell denies them and records the program.
- **Telemetry and updaters are denied.** Claude Code's Datadog telemetry and updater, and OpenCode's model-list refresh and `registry.npmjs.org` lookup, are blocked. Neither agent needs them to finish the task.
- **The same key can be used differently.** Claude Code and OpenCode share one Anthropic key, through two providers. Claude Code also used it on about ten `api.anthropic.com` routes besides `POST /v1/messages` (settings, metrics, event logging). OpenCode sent only `POST /v1/messages`. The receipt lists every route.
- **Another agent's binary gets nothing.** In OpenCode's sandbox, a `claude` started by hand cannot reach `api.anthropic.com`, because the key is granted to OpenCode's binary only.

Each run writes a receipt, `out/agents-<id>.json`, with the exit status, the grade, whether the tests were changed, the requests on the model host and the distinct denials observed for each worker. `out/` also keeps each agent's output and the raw audit log of each sandbox.

## Agent notes

### OpenCode

OpenCode needs no setup in the sandbox. It reads the placeholder from `ANTHROPIC_API_KEY`, and `--auto` approves its own permission prompts because OpenShell is the sandbox. It runs on `anthropic/<CLAUDE_MODEL>`.

Its model-list refresh is denied, so OpenCode uses the list built into the pinned release. A model released after that version fails with an unknown-model error.

### Codex

[src/agents.ts](./src/agents.ts) holds the three settings Codex needs:

- OpenShell sets the placeholder only under the variable the key came from, `OPENAI_API_KEY`. Codex reads that variable only through a model provider's `env_key`, so the script passes a provider with `-c`. No `codex login` is needed.
- The same provider sets `supports_websockets = false`. OpenShell's REST rule refuses a WebSocket upgrade, and Codex tries one first.
- Codex runs with `--dangerously-bypass-approvals-and-sandbox`, because OpenShell is the sandbox. It also needs `codex-code-mode-host` next to `codex` to run commands, and the template installs it.

## Limits

- A provider grants the agent's whole API host, to its binary and every program it starts, not only the inference route. Use project-scoped keys with a spend limit.
- OpenShell delivers its log on a best-effort basis. The script fails a worker whose log has no inference request, rather than report an empty record as clean.
- The grader checks behavior against the original tests. It does not review the code.

## Files

| File | What it does |
| --- | --- |
| [src/main.ts](./src/main.ts) | Providers, the three workers, grading, the receipt and cleanup. |
| [src/agents.ts](./src/agents.ts) | The provider profile and the headless command for each agent. |
| [src/audit.ts](./src/audit.ts) | Reads OpenShell's log: inference requests, other routes, unexpected destinations, denials. |
| [src/openshell.ts](./src/openshell.ts) | Runs the `openshell` CLI from your openshell-e2b checkout. |
| [repo/](./repo) | The library the agents fix: three bugs, three failing tests, three issues. |

## Tests

```bash
npm test
npm run typecheck
```

The tests create no sandbox. They parse audit lines recorded from a real gateway and check the agent commands.
