// The Pi coding agent driving an E2B sandbox via the AI SDK harness. Pi runs
// as an in-process library (no bridge to set up); every tool it uses — bash,
// read, write, grep — executes inside the E2B sandbox, never on your machine.
import 'dotenv/config'
import { HarnessAgent } from '@ai-sdk/harness/agent'
import { createPi } from '@ai-sdk/harness-pi'
import {
  createE2BNetworkSandboxSession,
  resumeE2BNetworkSandboxSession,
} from '@e2b/ai-sdk-sandbox'

// Pick the provider from whichever key is set; Pi reads the key from the env.
const model = process.env.ANTHROPIC_API_KEY
  ? 'anthropic/claude-sonnet-5'
  : 'openai/gpt-5.6-luna'

const agent = new HarnessAgent({
  harness: createPi(),
  model,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    resumeE2BNetworkSandboxSession({ sandboxId, abortSignal }),
})

const sandboxSession = await createE2BNetworkSandboxSession({ timeoutMs: 10 * 60 * 1000 })
try {
  const session = await agent.createSession({ sandboxSession })
  const result = await agent.generate({
    session,
    prompt: 'Write fizzbuzz.js and run it with node. Show me the output.',
  })
  console.log('\n' + result.text)
} finally {
  await sandboxSession.destroy()
}
