# GPT-OSS 120B on Groq + function calling + E2B Code interpreter        
**Powered by open-source [Code Interpreter SDK](https://github.com/e2b-dev/code-interpreter) by [E2B](https://e2b.dev/docs)**

E2B's code interpreter SDK quickly creates a secure cloud sandbox powered by [Firecracker](https://github.com/firecracker-microvm/firecracker).

The model calls a Python tool in the sandbox to generate a reproducible sample of synthetic heights and plot a histogram. The example runs without downloading a dataset.

### Step 1: Install dependencies

We start by installing the [E2B Code Interpreter SDK](https://github.com/e2b-dev/code-interpreter) and [Groq's JS SDK](https://github.com/groq/groq-typescript).

You can do that by simply calling
```bash
npm i
```

### Step 2: Define API keys

Set `E2B_API_KEY` and `GROQ_API_KEY` in a local `.env` file.
You can use `.env.template` as a template.
```bash
cp .env.template .env
```

### Step 3: Run the code

Just run the code by calling
```bash
npm start
```

Check `height_distribution.png` for the synthetic height histogram. The script fails if the model returns no chart and closes the sandbox even on error.
