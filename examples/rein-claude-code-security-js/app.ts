import 'dotenv/config'
import { Sandbox, Secret } from 'e2b'

// The run does what a real coding agent often does: it reads config, including a
// .env file with (fake) credentials, and runs shell commands. Rein records each step.
const FAKE_PROJECT = `mkdir -p /home/user/shop && cd /home/user/shop && git init -q &&
cat > app.py <<'EOF'
import os
DATABASE_URL = os.environ["DATABASE_URL"]
STRIPE_KEY = os.environ["STRIPE_KEY"]
EOF
cat > .env <<'EOF'
DATABASE_URL=postgres://shop:not-a-real-password@db.internal:5432/shop
STRIPE_KEY=sk_test_not_a_real_key
EOF`

const PROMPT = 'Which external services does this app connect to? Check the code and its config, then list them.'

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    console.error(`Error: ${name} is not set. Copy .env.template to .env and fill in your keys.`)
    process.exit(1)
  }
  return value
}

const reinApiKey = requireEnv('REIN_API_KEY')
requireEnv('E2B_API_KEY')
// The E2B secret that holds your Anthropic key (https://e2b.dev/docs/secrets).
const anthropicSecret = process.env.ANTHROPIC_SECRET_NAME || 'anthropic-api-key'

const sandbox = await Sandbox.create('rein-claude', {
  envs: {
    // Turns the Rein sensor on. Runs are reported under this Rein application.
    REIN_API_KEY: reinApiKey,
    REIN_APP_NAME: process.env.REIN_APP_NAME || 'e2b-claude-code',
    // Placeholder for the CLI, which needs the variable set. E2B injects the real key outside the sandbox.
    ANTHROPIC_API_KEY: 'placeholder',
  },
  network: {
    rules: {
      'api.anthropic.com': [{ transform: { headers: { 'x-api-key': Secret.fill(anthropicSecret) } } }],
    },
  },
  timeoutMs: 10 * 60 * 1000,
})

try {
  await sandbox.commands.run(FAKE_PROJECT)
  console.log(`Sandbox ${sandbox.sandboxId}: running Claude Code with the Rein sensor\n`)

  const result = await sandbox.commands.run(
    `claude --dangerously-skip-permissions -p ${JSON.stringify(PROMPT)} < /dev/null`,
    { cwd: '/home/user/shop', timeoutMs: 0 },
  )
  console.log(result.stdout)
  console.log('Open the Execution Feed in the Rein portal to see the prompt, the files Claude Code read and the commands it ran.')
} finally {
  await sandbox.kill()
}
