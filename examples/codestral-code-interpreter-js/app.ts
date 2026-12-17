import fs from 'node:fs'
import { Sandbox, Result, OutputMessage } from '@e2b/code-interpreter'
import * as dotenv from 'dotenv'
import { Mistral } from '@mistralai/mistralai'
import type { ChatCompletionRequest } from '@mistralai/mistralai/models/components'

dotenv.config()

const MODEL_NAME = 'codestral-latest'
const SYSTEM_PROMPT = `Read /home/user/city_temperature.csv with pandas. The columns include Country, City, Year, Month, Day and AvgTemperature.
AvgTemperature is in Fahrenheit. Treat -99 as missing. Use one reading per city and date.
Plot the yearly means of available daily readings in degrees Fahrenheit, with the unit on the y-axis.
Use only 1995 through 2019 because the Algeria series ends in May 2020.
Return one complete Python code block fenced with triple backticks and the python language tag. Use Matplotlib in Jupyter and display the chart with plt.show().`

const client = new Mistral({ apiKey: process.env.MISTRAL_API_KEY ?? '' })

async function codeInterpret(codeInterpreter: Sandbox, code: string): Promise<Result[]> {
    console.log('Running code interpreter...')

    const exec = await codeInterpreter.runCode(code, {
        onStderr: (msg: OutputMessage) => console.log('[Code Interpreter stderr]', msg),
        onStdout: (stdout: OutputMessage) => console.log('[Code Interpreter stdout]', stdout),
    })

    if (exec.error) {
        console.log('[Code Interpreter ERROR]', exec.error)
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

    const messages: ChatCompletionRequest['messages'] = [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userMessage }
    ]

    try {
        const response = await client.chat.complete({
            model: MODEL_NAME,
            messages,
        })

        // v1 renamed chat() to chat.complete() and content is now string | ContentChunk[].
        const content = response.choices?.[0]?.message?.content
        const responseMessage = typeof content === 'string'
            ? content
            : (content ?? []).map(chunk => (chunk.type === 'text' ? chunk.text : '')).join('')
        const code = extractPython(responseMessage ?? '')
        return codeInterpret(codeInterpreter, code)
    } catch (error) {
        console.error('Error during API call:', error)
        throw error
    }
}

async function uploadDataset(codeInterpreter: Sandbox): Promise<string> {
    console.log('Uploading dataset to Code Interpreter sandbox...')
    const datasetPath = './city_temperature.csv'

    if (!fs.existsSync(datasetPath)) {
        throw new Error('Dataset file not found')
    }

    // Read the file into a buffer
    const fileContent = fs.readFileSync(datasetPath, 'utf-8')

    try {
        const { path: remotePath } = await codeInterpreter.files.write('city_temperature.csv', fileContent)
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
            'Plot average temperature over the years in Algeria'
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
