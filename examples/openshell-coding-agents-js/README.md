# Run a fleet of coding agents under NVIDIA OpenShell on E2B: Claude Code, OpenCode and Codex

This example starts three coding agents in parallel, one bug each: Claude Code, OpenCode and Codex. Each worker runs in its own [NVIDIA OpenShell](https://github.com/NVIDIA/OpenShell) sandbox on E2B, through the [openshell-e2b](https://github.com/e2b-dev/openshell-e2b) compute driver.

- **The keys stay outside.** The Anthropic and OpenAI keys go into OpenShell providers on the gateway. Claude Code and OpenCode share the Anthropic key, through two providers. Inside each sandbox, the key is a placeholder. The supervisor adds the real key only to that agent's API host, for requests from that agent's binary or a program it starts.
- **Nothing else is reachable.** The sandboxes get no other network rule. Every other request the agents make is denied and recorded.
- **The script does not trust the agents.** Only the assigned source file comes back from a worker. The original test runs against it in a fresh E2B sandbox with no internet and no keys.

https://github.com/user-attachments/assets/b5acbb8b-c4c8-4635-bd40-0a2536d5e405

## Where the components run

```mermaid
flowchart TB
    H["main.ts on your machine<br/>(keys, openshell CLI, grading)"]
    H -->|"gRPC over local tunnel"| G["openshell-e2b gateway + driver<br/>(control VM, holds the keys)"]
    G --> W1["Worker 1: supervisor VM + agent VM<br/>Claude Code"]
    G --> W2["Worker 2: supervisor VM + agent VM<br/>OpenCode"]
    G --> W3["Worker 3: supervisor VM + agent VM<br/>Codex"]
    H -->|"one source file + original test"| V["Fresh E2B grader sandbox<br/>no internet, no keys"]
```

Each worker uses two E2B microVMs, the gateway one more, and each grader one. A run uses up to ten E2B sandboxes at once. Check your plan's concurrency limit.

## Set up the gateway (once)

Requires Node 22.18 or later, an [E2B API key](https://e2b.dev/dashboard), an [Anthropic API key](https://console.anthropic.com) and an [OpenAI API key](https://platform.openai.com/api-keys).

In a checkout of [openshell-e2b](https://github.com/e2b-dev/openshell-e2b) (OpenShell v0.1.9, with the agent template from e2b-dev/openshell-e2b#13), follow its README to build its templates into your E2B team, plus the agent worker template. Then keep the gateway tunnel open with that worker:

```bash
npm run template:workload:agents
OPENSHELL_WORKLOAD_TEMPLATE=openshell-workload-agents npm run connect
```

The worker template is E2B's `claude` template plus the OpenShell worker layers, OpenCode, the Codex CLI and its `codex-code-mode-host`, all pinned and SHA-256 verified.

## Run the fleet

```bash
npm install
cp .env.example .env   # set E2B_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY and OPENSHELL_E2B_DIR
npm start
```

The script imports three provider profiles, [fleet-claude-code.yaml](./fleet-claude-code.yaml), [fleet-opencode.yaml](./fleet-opencode.yaml) and [fleet-codex.yaml](./fleet-codex.yaml), and creates one provider per agent. A profile names the binary that may use the key, which is why Claude Code and OpenCode get separate providers for the same Anthropic key. Then each worker:

1. creates an OpenShell sandbox with its provider, and uploads [repo/](./repo), a tiny library with three real bugs and failing tests;
2. checks that its key inside the VM is an `openshell:resolve:…` placeholder;
3. runs its agent headless on one issue: `claude -p`, `opencode run` or `codex exec`;
4. sends only its source file back, which is graded with the original test in a fresh offline E2B sandbox;
5. reads its sandbox's OpenShell log.

A run on 2026-11-30 took 55 s:

```text
Results (55 s wall clock; graded with the original tests in a fresh offline sandbox)
  ✓ [1] claude   1-slugify   52 s
  ✓ [2] opencode 2-duration  48 s
  ✓ [3] codex    3-csv       55 s

OpenShell
  [1] claude   6 requests to api.anthropic.com + 10 other API routes with the key · denied: claude http-intake.logs.us5.datadoghq.com
  [2] opencode 10 requests to api.anthropic.com · denied: none
  [3] codex    4 requests to api.openai.com · denied: git-remote-http github.com, codex api.github.com, codex chatgpt.com, codex ab.chatgpt.com
```

What the log shows:

- **Codex tries the internet on its own.** It went for `github.com`, `api.github.com`, `chatgpt.com` and `ab.chatgpt.com`. No rule allows them, so OpenShell denied them and recorded the program.
- **Claude Code's telemetry is denied** (`http-intake.logs.us5.datadoghq.com`, and sometimes its updater at `downloads.claude.ai`).
- **The same key, used differently.** OpenCode used the Anthropic key only for inference (`POST /v1/messages`). Claude Code also used it on about ten other `api.anthropic.com` routes (settings, metrics, event logging). The provider grants the whole host. The receipt lists the routes.

The receipt (`out/agents-<id>.json`) has, per worker: the agent's exit status, the grade, whether the tests were changed, the requests on the model host, and every denial. `out/` also keeps each agent's output and each sandbox's raw audit log. The script exits with 1 if a worker fails. It deletes the sandboxes, graders and providers it created, also on Ctrl+C or SIGTERM: a resource counts as the run's from the moment its create starts, and nothing new starts once cleanup has begun.

## OpenCode under OpenShell

[src/agents.ts](./src/agents.ts) runs `opencode run --standalone`, so OpenCode runs in one process with no background server. Edits and shell commands are pre-approved through `OPENCODE_CONFIG_CONTENT`, and OpenCode's update check and model catalog download are off: OpenShell denies those hosts anyway. The variables go through `env`, because `timeout` runs its command as a program.

## Codex under OpenShell

Three things make Codex work in an OpenShell sandbox. [src/agents.ts](./src/agents.ts) has them:

- OpenShell sets the placeholder only under the variable the key came from (`OPENAI_API_KEY`). Codex reads that variable only through a model provider's `env_key`, so the script passes a provider with `-c`. No `codex login` is needed.
- The same provider sets `supports_websockets = false`. OpenShell's REST rule refuses a WebSocket upgrade, and Codex tries one first.
- Codex runs with `--dangerously-bypass-approvals-and-sandbox`, because OpenShell is the sandbox. Codex needs `codex-code-mode-host` next to `codex` to run commands; the template installs it.

## Limits

- The provider grants the whole API host for the agent's binary and every program it starts, not only the inference route. Use project-scoped keys with a spend limit.
- OpenShell delivers its log on a best-effort basis. The script fails a worker whose log has no inference request, rather than report an empty record as clean.
- The grader checks behavior against the original tests. It does not review the code.
- The openshell-e2b driver uses one worker template for all sandboxes on a gateway, selected when the gateway starts. That is why one template carries both agents.

## Files

| File | What it owns |
| --- | --- |
| [src/main.ts](./src/main.ts) | Providers, the three workers, grading, the receipt and cleanup. |
| [src/agents.ts](./src/agents.ts) | The provider profiles in use and the headless command for each agent. |
| [src/audit.ts](./src/audit.ts) | Reading OpenShell's log: inference requests, other routes, unexpected destinations, denials. |
| [src/openshell.ts](./src/openshell.ts) | The `openshell` CLI from your openshell-e2b checkout. |
| [repo/](./repo) | The library the agents fix: three bugs, three failing tests, three issues. |

## Offline checks

```bash
npm test
npm run typecheck
```

The tests create no sandbox. They parse audit lines recorded from a live gateway (Claude Code's inference and other routes, Codex's and git's denials) and check the agent commands (the Codex provider settings, and that shell syntax in an issue name or model id is refused).
