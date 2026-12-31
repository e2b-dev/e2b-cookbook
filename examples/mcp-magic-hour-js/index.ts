import 'dotenv/config'
import { Sandbox } from 'e2b'
import { Agent, MCPServerStreamableHttp, run } from '@openai/agents'

const MAGIC_HOUR_MCP_URL =
  process.env.MAGIC_HOUR_MCP_URL || 'https://mcp.magichour.ai/?profile=core'

const DEFAULT_PROMPT =
  process.env.PROMPT ||
  'Generate a studio product photo of a matte black ceramic coffee mug on a warm oak desk, wait for the project to complete, and return the project ID and exact signed HTTPS download URL.'

function requireEnv(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) {
    throw new Error(
      `${name} is not set. Copy env.template to .env and fill in your API keys.`,
    )
  }
  return value
}

function extractFirstHttpsUrl(text: string): string | null {
  const matches = text.match(/https:\/\/[^\s)\]"'<>]+/g)
  if (!matches) return null
  for (const candidate of matches) {
    try {
      const parsed = new URL(candidate)
      if (parsed.protocol === 'https:') {
        return parsed.toString()
      }
    } catch {
      // Ignore malformed URL candidates in natural-language output
    }
  }
  return null
}

async function runMagicHourExample() {
  requireEnv('E2B_API_KEY')
  requireEnv('OPENAI_API_KEY')
  const magicHourApiKey = requireEnv('MAGIC_HOUR_API_KEY')

  const mcpServer = new MCPServerStreamableHttp({
    url: MAGIC_HOUR_MCP_URL,
    name: 'Magic Hour MCP',
    requestInit: {
      headers: {
        Authorization: `Bearer ${magicHourApiKey}`,
      },
    },
  })

  let sandbox: Sandbox | undefined
  let mcpConnected = false

  try {
    console.log(`Connecting to Magic Hour MCP (${MAGIC_HOUR_MCP_URL})...`)
    await mcpServer.connect()
    mcpConnected = true

    const tools = await mcpServer.listTools()
    if (tools.length === 0) {
      throw new Error(
        `No tools discovered from ${MAGIC_HOUR_MCP_URL}. Verify MAGIC_HOUR_API_KEY and network connectivity.`,
      )
    }
    console.log(`Discovered ${tools.length} Magic Hour MCP tools.`)

    const agent = new Agent({
      name: 'Magic Hour Media Assistant',
      model: 'gpt-4o-mini',
      instructions: [
        'You create and inspect AI images, videos, and audio using Magic Hour MCP tools.',
        'Call each creation tool at most once per user request because generation consumes credits.',
        'Omit resolution unless explicitly requested so each tool uses its default.',
        'Wait for any created project to finish with the matching wait_for_*_project tool and include the exact project ID and signed HTTPS download URL in your final response.',
      ].join(' '),
      mcpServers: [mcpServer],
    })

    console.log('Running media agent...')
    const result = await run(agent, DEFAULT_PROMPT)
    const finalOutput =
      typeof result.finalOutput === 'string'
        ? result.finalOutput
        : JSON.stringify(result.finalOutput, null, 2)

    console.log('\nAgent output:\n', finalOutput)

    const downloadUrl = extractFirstHttpsUrl(finalOutput)
    if (!downloadUrl) {
      console.log('\nNo downloadable HTTPS media URL in output; skipping sandbox inspection.')
      return
    }

    console.log('\nCreating E2B sandbox to download and inspect generated artifact...')
    sandbox = await Sandbox.create({ timeoutMs: 300_000 })

    const inspection = await sandbox.commands.run(
      'curl -fsSL "$MEDIA_URL" -o /tmp/magic-hour-output && ls -lh /tmp/magic-hour-output && file /tmp/magic-hour-output',
      {
        envs: { MEDIA_URL: downloadUrl },
        timeoutMs: 120_000,
      },
    )

    console.log(`Sandbox ${sandbox.sandboxId} artifact inspection:\n${inspection.stdout}`)
  } finally {
    if (sandbox) {
      await sandbox.kill()
    }
    if (mcpConnected) {
      await mcpServer.close()
    }
  }
}

runMagicHourExample().catch((error) => {
  console.error('Magic Hour MCP + E2B example failed:', error)
  process.exitCode = 1
})
