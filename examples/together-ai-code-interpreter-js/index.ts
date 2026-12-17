import fs from 'node:fs'
import { Sandbox, Result, OutputMessage } from '@e2b/code-interpreter'
import * as dotenv from 'dotenv'
import Together from 'together-ai/index.mjs'
import type { ChatCompletionMessageParam } from 'together-ai/resources/chat/completions.mjs'

dotenv.config()

const TOGETHER_API_KEY = process.env.TOGETHER_API_KEY || ''
const E2B_API_KEY = process.env.E2B_API_KEY || ''

if (!TOGETHER_API_KEY) {
    console.error('Error: TOGETHER_API_KEY is not provided. Please set the TOGETHER_API_KEY in your environment variables.')
    process.exit(1)
}

if (!E2B_API_KEY) {
    console.error('Error: E2B_API_KEY is not provided. Please set the E2B_API_KEY in your environment variables.')
    process.exit(1)
}

// Choose from the codegen models:

const MODEL_NAME = 'Qwen/Qwen3.7-Plus'
// const MODEL_NAME = 'Qwen/Qwen3.6-Plus'
// const MODEL_NAME = 'Qwen/Qwen3.8-Flash'
// const MODEL_NAME = 'deepseek-ai/DeepSeek-V4.1-Flash'

// See the complete list of Together AI models here: https://api.together.ai/models.


const SYSTEM_PROMPT = `Read /home/user/data.csv with pandas. Use the exact columns "GDP per capita (current US$)" and "Life expectancy at birth, total (years)".
Convert both to numeric, drop invalid pairs, then plot the observations and a linear regression line on labeled axes.
Return one complete Python code block fenced with triple backticks and the python language tag. Use Matplotlib in Jupyter and display the chart with plt.show().`

const together = new Together()

async function codeInterpret(codeInterpreter: Sandbox, code: string): Promise<Result[]> {
    console.log('Running code interpreter...')

    const exec = await codeInterpreter.runCode(code, {
        onStderr: (msg: OutputMessage) => console.log('[Code Interpreter stderr]', msg),
        onStdout: (stdout: OutputMessage) => console.log('[Code Interpreter stdout]', stdout)
    })

    if (exec.error) {
        console.error('[Code Interpreter ERROR]', exec.error)
        throw new Error(exec.error.value)
    }

    return exec.results
}

function extractPython(content: string): string {
    const blocks = content.matchAll(/^ {0,3}(`{3,})([^`\r\n]*)\r?\n([\s\S]*?)^ {0,3}\1`*[ \t]*\r?$/gm)
    const snippets: string[] = []
    for (const [, , language, body] of blocks) {
        if (!/^(python|py)$/i.test(language.trim()) || !body.trim()) continue
        const lines = body.split(/\r?\n/)
        const indent = Math.min(...lines.filter(line => line.trim()).map(line => line.search(/\S/)))
        snippets.push(lines.map(line => line.slice(indent)).join('\n'))
    }
    if (!snippets.length) throw new Error('The model returned no Python code blocks')
    return snippets.join('\n\n')
}

async function chat(codeInterpreter: Sandbox, userMessage: string): Promise<Result[]> {
    console.log(`\n${'='.repeat(50)}\nUser Message: ${userMessage}\n${'='.repeat(50)}`)

    const messages: ChatCompletionMessageParam[] = [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userMessage }
    ]

    try {
        const response = await together.chat.completions.create({
            model: MODEL_NAME,
            messages: messages
        })

        const responseMessage = response.choices[0].message.content
        const code = extractPython(responseMessage ?? '')
        return codeInterpret(codeInterpreter, code)
    } catch (error) {
        console.error('Error during API call:', error)
        throw error
    }
}

async function uploadDataset(codeInterpreter: Sandbox): Promise<string> {
    console.log('Uploading dataset to Code Interpreter sandbox...')
    const datasetPath = './data.csv'

    if (!fs.existsSync(datasetPath)) {
        throw new Error('Dataset file not found')
    }

    const fileContent = fs.readFileSync(datasetPath, 'utf-8')

    try {
        const { path: remotePath } = await codeInterpreter.files.write('data.csv', fileContent)
        if (!remotePath) {
            throw new Error('Failed to upload dataset')
        }
        console.log('Uploaded at', remotePath)
        return remotePath
    } catch (error) {
        console.error('Error during file upload:', error)
        throw error
    }
}

async function run() {
    const codeInterpreter = await Sandbox.create()

    try {
        const remotePath = await uploadDataset(codeInterpreter)
        console.log('Remote path of the uploaded dataset:', remotePath)

        const codeInterpreterResults = await chat(
            codeInterpreter,
            // Task for the model
            'Make a chart showing linear regression of the relationship between GDP per capita and life expectancy from the data. Filter out any missing values or values in wrong format.'
        )
        const png = codeInterpreterResults.find(result => result.png)?.png
        if (!png) throw new Error('The code ran without producing a PNG chart')
        fs.writeFileSync('image_1.png', Buffer.from(png, 'base64'))
        console.log('Saved image_1.png')
    } finally {
        await codeInterpreter.kill()
    }
}

run()
