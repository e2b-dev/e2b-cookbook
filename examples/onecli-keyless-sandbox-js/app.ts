import 'dotenv/config'
import { OneCLI } from '@onecli-sh/sdk'
import { Sandbox } from 'e2b'

// httpbin.org/bearer answers 401 to a call with no key and 200 to a call with one.
// A new OneCLI account's vault holds a "Test key" for httpbin.org.
const TEST_URL = 'https://httpbin.org/bearer'

// How long the sandbox and its session live if this script is stopped half way.
const LIFETIME_SECONDS = 600

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    console.error(`Error: ${name} is not set. Copy .env.template to .env and fill in your keys.`)
    process.exit(1)
  }
  return value
}

requireEnv('E2B_API_KEY')
requireEnv('ONECLI_AUTH_KEY')

const onecli = OneCLI.identity() // reads ONECLI_AUTH_KEY

// For comparison: the same call from this machine, with no key.
const direct = await fetch(TEST_URL)
console.log(`With no key:        ${direct.status}`)

// 1. An agent session for all the vault's services. With a machine's auth key the
//    session starts on that machine's vault; ONECLI_VAULT names another one.
const options = { services: 'all', provider: 'e2b', ttlSeconds: LIFETIME_SECONDS } as const
const vault = process.env.ONECLI_VAULT
const session = await onecli.agentSessions.create(vault ? { ...options, vaultName: vault } : options)

try {
  // 2. The sandbox: the session's settings, and a network that reaches OneCLI only.
  //    E2B allows by domain only when denyOut covers all other traffic.
  const sandbox = await Sandbox.create({
    envs: session.env,
    network: {
      allowOut: session.allowHosts,
      denyOut: ({ allTraffic }) => [allTraffic],
    },
    timeoutMs: LIFETIME_SECONDS * 1000,
  })

  try {
    // 3. Once: write the certificate files that session.env points at.
    await sandbox.commands.run(session.setupCommand)

    // 4. The same call, from inside the sandbox. The OneCLI gateway adds the
    //    vault's key on the way out, so the sandbox never holds it.
    const call = await sandbox.commands.run(`curl -s -o /dev/null -w "%{http_code}" ${TEST_URL}`)
    console.log(`From the sandbox:   ${call.stdout}`)
  } finally {
    await sandbox.kill()
  }
} finally {
  await session.end()
}
