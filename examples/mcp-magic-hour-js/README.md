# Magic Hour MCP + E2B Sandbox Example

This example connects an OpenAI Agent to [Magic Hour](https://magichour.ai)'s hosted Streamable HTTP [MCP server](https://magichour.ai/mcp) (`https://mcp.magichour.ai/`) for AI video, image, and audio generation—including image-to-video, text-to-video, face swap, lip sync, dubbing, voice cloning, and sound effects—and downloads/inspects the generated media artifact inside an isolated [E2B Sandbox](https://e2b.dev/docs).

## Features

- Connects directly to Magic Hour's hosted Streamable HTTP MCP server (`https://mcp.magichour.ai/?profile=core` for a compact core toolset; omit `?profile=core` for the full tool catalog) with zero local MCP server setup.
- Authenticates via `MAGIC_HOUR_API_KEY` sent in the `Authorization: Bearer` header.
- Downloads and verifies generated media outputs inside an isolated E2B sandbox rather than writing untrusted remote media to your host filesystem.

## Prerequisites

- Node.js 20+
- An E2B API key ([https://e2b.dev/docs/api-key](https://e2b.dev/docs/api-key))
- An OpenAI API key ([https://platform.openai.com/api-keys](https://platform.openai.com/api-keys))
- A [Magic Hour](https://magichour.ai) API key ([https://magichour.ai/developer?tab=api-keys](https://magichour.ai/developer?tab=api-keys)) — free signup credits are included with no credit card required; generation calls consume credits while account/status checks do not.

## Setup

1. Copy the environment template:
   ```bash
   cp env.template .env
   ```

2. Fill in your API keys in `.env`:
   ```env
   E2B_API_KEY=your_e2b_api_key
   OPENAI_API_KEY=your_openai_api_key
   MAGIC_HOUR_API_KEY=your_magic_hour_api_key
   ```

3. Install dependencies:
   ```bash
   npm install
   ```

4. Run the example:
   ```bash
   npm start
   ```

   To verify connectivity without spending generation credits, set a read-only prompt:
   ```bash
   PROMPT="Check my Magic Hour account credits." npm start
   ```

## Learn More

- [Magic Hour](https://magichour.ai)
- [Magic Hour MCP Overview](https://magichour.ai/mcp)
- [Magic Hour MCP Integration Docs](https://docs.magichour.ai/integration/model-context-protocol)
- [Magic Hour API Keys](https://magichour.ai/developer?tab=api-keys)
- [E2B Documentation](https://e2b.dev/docs)
