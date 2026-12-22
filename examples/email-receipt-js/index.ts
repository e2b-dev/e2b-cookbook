import 'dotenv/config'
import { readFile } from 'node:fs/promises'
import { Sandbox } from '@e2b/code-interpreter'

async function main() {
  const source = await readFile('receipt.py', 'utf8')
  const sandbox = await Sandbox.create({ timeoutMs: 90_000 })
  try {
    const run = await sandbox.runCode(source)
    if (run.error || !run.logs.stdout.join('').includes('Email received')) {
      throw new Error('Receipt check failed. Check outbound HTTPS and the demo request limit.')
    }
    console.log('Email received in the sandbox.')
  } finally {
    await sandbox.kill()
  }
}

main().catch(() => {
  console.error('Check E2B credentials, sandbox access and the Humanless demo rate limit.')
  process.exitCode = 1
})
