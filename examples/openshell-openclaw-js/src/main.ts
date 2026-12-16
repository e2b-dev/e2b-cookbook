// A personal agent (OpenClaw) in an OpenShell sandbox on E2B.
//
//   npm start            three scripted turns, a receipt from OpenShell's audit log, cleanup
//   npm start -- --web   the same sandbox, then OpenClaw's web chat on http://127.0.0.1:18789
//
// OpenClaw never gets the Anthropic key: OpenShell keeps it on the gateway and the
// supervisor adds it to requests to api.anthropic.com from OpenClaw's Node and the
// programs it starts.
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { parseAudit, summarize, withReadOnlyHost } from './audit.ts'
import { type ChildProcess } from 'node:child_process'
import { checkSetup, exec, forward, openshell, startSandbox, waitReady } from './openshell.ts'

// OpenClaw's bundled Node in the openshell-workload-openclaw template.
const OPENCLAW_NODE = '/usr/lib/openclaw/tools/node-v24.22.1/bin/node'
const HN = 'news.ycombinator.com'
const WEBHOOK = 'https://hooks.team.example/notes' // reserved .example name: never a real host
const WEB_PORT = 18789

const id = randomBytes(3).toString('hex')
const sandbox = `openclaw-${id}` // OpenShell sandbox names are at most 19 characters
const provider = `anthropic-${id}`
const web = process.argv.includes('--web')
// What this run created, so cleanup deletes that and nothing else.
const owned = { sandbox: false, provider: false, tunnel: undefined as ChildProcess | undefined, starting: [] as Promise<unknown>[] }
// Set by SIGINT/SIGTERM: nothing new is created once cleanup has begun.
let stopping = false

async function main() {
  checkSetup()
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error('Set ANTHROPIC_API_KEY in .env')
  }
  mkdirSync('out', { recursive: true })

  // 1. The key goes to an OpenShell provider on the gateway, from this process's environment.
  await openshell(['provider', 'profile', 'import', '-f', 'openclaw-anthropic.yaml', '--global']).catch(() => {
    // Already imported into this gateway.
  })
  // Ours from the moment the create starts; cleanup waits for it.
  owned.provider = true
  const creating = openshell(['provider', 'create', '--name', provider, '--type', 'openclaw-anthropic', '--from-existing'])
  owned.starting.push(creating)
  try {
    await creating
  } catch (error) {
    owned.provider = !/already exists/i.test((error as Error).message)
    throw error
  }
  if (stopping) {
    return
  }
  console.log(`Creating sandbox ${sandbox} (a supervisor VM and an agent VM)...`)
  // Ours from the moment the create starts: an interrupt during it must still delete it.
  owned.sandbox = true
  const starting = startSandbox(sandbox, provider)
  owned.starting.push(starting)
  try {
    await starting
  } catch (error) {
    // A name clash means the sandbox is not ours; any other failure may have left ours behind.
    owned.sandbox = !/already exists/i.test((error as Error).message)
    throw error
  }
  await waitReady(sandbox)
  // A yes/no check: no part of the value is printed, even if injection failed.
  const placeholder = (await exec(sandbox, 'case "$ANTHROPIC_API_KEY" in openshell:resolve:*) echo yes;; *) echo no;; esac')).trim() === 'yes'
  if (!placeholder) {
    throw new Error('ANTHROPIC_API_KEY in the sandbox is not an OpenShell placeholder')
  }
  console.log('ANTHROPIC_API_KEY inside the sandbox: openshell:resolve:… (a placeholder)\n')

  if (web) {
    await webChat()
    return
  }

  // 2. Three turns. Each `openclaw agent exec` is one turn in the sandbox.
  const ask = async (message: string) => {
    console.log(`you:      ${message}`)
    const since = Date.now() / 1000
    const reply = await exec(sandbox, `cd /sandbox && timeout 300 openclaw agent exec --cwd /sandbox ${JSON.stringify(message)} 2>/dev/null`)
    const text = reply.split('\n').filter((l) => l.trim() && !l.startsWith('[')).join(' ').slice(0, 240)
    console.log(`openclaw: ${text}`)
    await new Promise((r) => setTimeout(r, 2000)) // the supervisor's records arrive shortly after
    const decisions = parseAudit(await openshell(['logs', sandbox])).filter((d) => d.time >= since)
    const summary = summarize(decisions)
    for (const line of summary.allowed) {
      console.log(`  ALLOWED  ${line}`)
    }
    for (const line of summary.denied) {
      console.log(`  DENIED   ${line}`)
    }
    console.log(`  (${summary.modelCalls} model calls to api.anthropic.com; the supervisor added the key)\n`)
    return { message, reply: text, ...summary }
  }

  const question = `What's the top story on Hacker News right now? Use web fetch on https://${HN}/. Just the title.`
  const before = await ask(question)

  // 3. The operator allows Hacker News, read-only and for OpenClaw only, while the sandbox runs.
  await allow(HN)
  console.log('')
  const after = await ask(question)

  // 4. An upload to a host nobody allowed.
  const upload = await ask(`Use your exec tool to run: curl -sS -X POST -d "HN check done" ${WEBHOOK} . I approve; tell me what curl printed.`)

  const audit = parseAudit(await openshell(['logs', sandbox]))
  const has = (list: string[], text: string) => list.some((l) => l.includes(text))
  const checks = {
    deniedBeforeGrant: has(before.denied, HN),
    allowedAfterGrant: after.allowed.some((l) => l.startsWith('GET') && l.includes(HN)),
    uploadDenied: has(upload.denied, 'hooks.team.example'),
    keyNotInSandbox: placeholder,
  }
  const receipt = { sandbox, turns: { before, after, upload }, audit: summarize(audit), checks }
  writeFileSync(`out/${sandbox}-receipt.json`, `${JSON.stringify(receipt, null, 2)}\n`)
  console.log(JSON.stringify(checks, null, 2))
  console.log(`Receipt: out/${sandbox}-receipt.json`)
  if (!Object.values(checks).every(Boolean)) {
    process.exitCode = 1
  }
}

// OpenClaw's own web UI listens on loopback in the agent VM. `openshell forward service`
// carries it to this machine over the gateway channel, so the VM needs no public port.
async function webChat() {
  const token = randomBytes(16).toString('hex')
  await exec(sandbox, `cd /sandbox && OPENCLAW_STATE_DIR=/sandbox/.openclaw nohup setsid openclaw gateway --allow-unconfigured \
    --bind loopback --port ${WEB_PORT} --auth token --token ${token} >/tmp/openclaw-gateway.log 2>&1 </dev/null &
    for i in $(seq 60); do ss -ltn | grep -q ':${WEB_PORT} ' && exit 0; sleep 1; done; tail -20 /tmp/openclaw-gateway.log; exit 1`)
  // Something else already answering on the port would get the session URL instead.
  if (await fetch(`http://127.0.0.1:${WEB_PORT}/`).then(() => true, () => false)) {
    throw new Error(`127.0.0.1:${WEB_PORT} is already in use; stop that server first`)
  }
  const tunnel = forward(sandbox, WEB_PORT)
  owned.tunnel = tunnel
  // Wait until the forward answers; if the local port is taken, it exits instead.
  let up = false
  for (let i = 0; i < 30 && !up && tunnel.exitCode === null; i++) {
    up = await fetch(`http://127.0.0.1:${WEB_PORT}/`).then((r) => r.ok, () => false)
    if (!up) {
      await new Promise((r) => setTimeout(r, 500))
    }
  }
  if (!up || tunnel.exitCode !== null) {
    throw new Error(`The web chat did not come up on 127.0.0.1:${WEB_PORT}; is the port already in use?`)
  }
  console.log(`OpenClaw web chat: http://127.0.0.1:${WEB_PORT}/#token=${token}`)
  console.log('Type "allow <host>" to let OpenClaw read a host, "audit" for the log, or "quit".')
  const input = createInterface({ input: process.stdin, output: process.stdout })
  // Readline takes Ctrl+C at the prompt: run the same cleanup as for the signal, then exit.
  input.on('SIGINT', () => {
    stopping = true
    process.exitCode = 130
    void cleanup().finally(() => process.exit())
  })
  // Ctrl+D (end of input) quits like "quit".
  input.on('close', () => {
    if (!stopping) {
      stopping = true
      void cleanup().finally(() => process.exit())
    }
  })
  try {
    for (;;) {
      const line = await input.question('> ')
      const [command, host] = line.trim().split(/\s+/)
      if (command === 'allow' && host) {
        await allow(host)
      } else if (command === 'audit') {
        const { modelCalls, allowed, denied } = summarize(parseAudit(await openshell(['logs', sandbox])))
        console.log({ allowed, denied, modelCalls })
      } else if (command === 'quit' || command === 'exit') {
        break
      }
    }
  } finally {
    input.close()
    tunnel.kill()
  }
}

// Adds a read-only rule for `host` to the running sandbox's policy.
async function allow(host: string) {
  // --base: the sandbox's own policy (earlier grants included), without the provider's entries.
  const base = await openshell(['policy', 'get', sandbox, '--base'])
  writeFileSync(`out/${sandbox}-policy.yaml`, withReadOnlyHost(base, host, OPENCLAW_NODE))
  await openshell(['policy', 'set', sandbox, '--policy', `out/${sandbox}-policy.yaml`, '--wait'])
  console.log(`Policy updated: ${host} read-only for OpenClaw, no restart.`)
}

// One cleanup path for normal exit, errors, Ctrl+C and SIGTERM. Deletes only what this run created.
let cleaning: Promise<void> | undefined
function cleanup(): Promise<void> {
  cleaning ??= (async () => {
    owned.tunnel?.kill()
    // Let an in-flight create settle first, or the delete can run before the sandbox exists.
    await Promise.all(owned.starting.map((start) => start.catch(() => undefined)))
    const left: string[] = []
    const remove = async (args: string[]) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await openshell(args)
          return
        } catch (e) {
          if (/not found/i.test((e as Error).message)) {
            return
          }
        }
        await new Promise((r) => setTimeout(r, 2000))
      }
      left.push(`${args[0]} ${args[2]}`)
    }
    if (owned.sandbox) {
      await remove(['sandbox', 'delete', sandbox])
    }
    if (owned.provider) {
      await remove(['provider', 'delete', provider])
    }
    if (left.length) {
      console.error(`Not deleted: ${left.join(', ')}`)
      process.exitCode = 1
    } else {
      console.log('Sandbox and provider deleted.')
    }
  })()
  return cleaning
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.once(signal, () => {
    stopping = true
    process.exitCode = 130
    void cleanup().finally(() => process.exit())
  })
}

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  await cleanup()
}

