# Transcribe a video or podcast link from an E2B sandbox with Importly

Code running in a sandbox often can't fetch media from YouTube and similar sites: cloud IPs get bot checks and blocks, and many videos have no captions to begin with. This example runs the kind of code an agent would generate inside an E2B sandbox, which sends a link to [Importly](https://www.importly.io) and gets back a timestamped transcript (captions when the video has them, speech-to-text when it doesn't).

The script:

1. creates an E2B sandbox;
2. runs code in it that POSTs a link to the Importly `/transcribe` endpoint and waits for the result;
3. prints the source, language, duration and the first transcript segments, then kills the sandbox.

I built Importly, so this is my own API. It's free to try, no card required.

## Setup and run

Use Python 3.11 or newer and [uv](https://docs.astral.sh/uv/getting-started/installation/). From this directory:

```bash
uv sync --locked
cp .env.example .env
```

Set `E2B_API_KEY` ([get one](https://e2b.dev/docs/getting-started/api-key)) and `IMPORTLY_API_KEY` ([get one](https://www.importly.io/dashboard/api-key)) in `.env`.

```bash
uv run main.py
# or pass your own link:
uv run main.py "https://www.youtube.com/watch?v=UNP03fDSj1U"
```

The `/transcribe` endpoint is documented at https://www.importly.io/docs/endpoints/transcribe. For long media, the request returns a `jobId` instead of the transcript; poll [`/transcribe/status`](https://www.importly.io/docs/endpoints/transcribe-status) or use a webhook.
