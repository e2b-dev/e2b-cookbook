import { Sandbox, Result } from '@e2b/code-interpreter'
import { Groq } from 'groq-sdk'
import type { ChatCompletionTool, ChatCompletionMessageParam } from 'groq-sdk/resources/chat/completions'
import fs from 'node:fs'
import dotenv from 'dotenv'
dotenv.config()

// Define API keys
// TODO: Get your Groq AI API key from https://console.groq.com/
const GROQ_API_KEY = process.env.GROQ_API_KEY

// TODO: Get your E2B API key from https://e2b.dev/docs
const E2B_API_KEY = process.env.E2B_API_KEY

// Choose the model
// You can use the 120b or 20b version
// const MODEL_NAME = "openai/gpt-oss-20b"
const MODEL_NAME = 'openai/gpt-oss-120b'

// Provide system prompt
const SYSTEM_PROMPT = `Call execute_python once with a self-contained Jupyter cell. Use NumPy and Matplotlib, avoid downloads, and display the chart with plt.show().`

// Define the task, feel free to change it
const TASK =
  'Plot a histogram of 1,000 synthetic adult heights in cm using np.random.default_rng(42).normal(170, 10, 1000). Label the chart as synthetic.'

// Define e2b code interpreter as a tool for the model
const tools: Array<ChatCompletionTool> = [
  {
    type: 'function',
    function: {
      name: 'execute_python',
      description:
        'Execute python code in a Jupyter notebook cell and returns any result, stdout, stderr, display_data, and error.',
      parameters: {
        type: 'object',
        properties: {
          code: {
            type: 'string',
            description: 'The python code to execute in a single cell.',
          },
        },
        required: ['code'],
      },
    },
  },
]

// Create Groq client
const client = new Groq({ apiKey: GROQ_API_KEY })

// Here's the main function that use the E2B code interpreter SDK.
// The function is called from the main function, when the model returns a tool call.
async function codeInterpret(
  e2b_code_interpreter: Sandbox,
  code: string,
) {
  console.log('Running code interpreter...')
  const exec = await e2b_code_interpreter.runCode(code, {
    onStderr: (stderr) => console.log('[Code Interpreter]', stderr),
    onStdout: (stdout) => console.log('[Code Interpreter]', stdout),
    // You can also stream code execution results
    // on_result=...
  })

  if (exec.error) throw new Error(exec.error.value)
  return exec.results
}

// Here's the main function that chat with the model.
// We parse the response from the model and call the E2B code interpreter tool, when requested.
async function chatWithGroq(
  e2b_code_interpreter: Sandbox,
  user_message: string,
): Promise<Result[]> {
  console.log(`\n${'='.repeat(50)}\nUser message: ${user_message}\n${'='.repeat(50)}`)

  const messages: ChatCompletionMessageParam[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: user_message },
  ]

  const response = await client.chat.completions.create({
    model: MODEL_NAME,
    messages,
    tools,
    max_tokens: 4096,
  })

  const call = response.choices[0]?.message.tool_calls?.[0]
  if (call?.function.name !== 'execute_python') {
    throw new Error('Expected an execute_python tool call')
  }
  const { code } = JSON.parse(call.function.arguments)
  return codeInterpret(e2b_code_interpreter, code)
}

const sandbox = await Sandbox.create({ apiKey: E2B_API_KEY })
try {
  const results = await chatWithGroq(sandbox, TASK)
  const png = results.find(result => result.png)?.png
  if (!png) throw new Error('The code ran without producing a PNG chart')
  fs.writeFileSync('height_distribution.png', Buffer.from(png, 'base64'))
  console.log('Saved height_distribution.png')
} finally {
  await sandbox.kill()
}
