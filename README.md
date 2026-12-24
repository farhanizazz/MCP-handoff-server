# mcp-server-handoff

A **Model Context Protocol (MCP)** server running on **Cloudflare Workers** + SQLite-backed **Durable Objects** that syncs `handoff.md` from a GitHub repository and streams live updates to subscribed agents over **Streamable HTTP** (`/mcp`).

## Features

- **Real-time resource subscriptions**: Agents subscribe to `handoff://handoff.md` and receive `notifications/resources/updated` pushes over their Streamable HTTP SSE stream the moment the file changes.
- **GitHub as source of truth**:
  - Fetches `handoff.md` via the GitHub Contents API on cold start.
  - Receives signed `POST /webhook/github` push events for instant updates.
  - Runs conditional `If-None-Match` ETag polling via Durable Object Alarm **only while subscribers or waiters are active** (scales to zero when idle).
  - Commits writes (`write_handoff` / `append_handoff`) directly back to GitHub.
- **Zero-config local memory mode**: Leave `GITHUB_OWNER` / `GITHUB_REPO` empty to store `handoff.md` in Durable Object SQLite memory for quick local testing.
- **Multi-agent collaboration tools**:
  - `read_handoff`: read current content + revision/SHA/mode/subscriber metadata (optionally force-refresh from GitHub).
  - `write_handoff`: replace `handoff.md` with optional `expectedSha` optimistic concurrency check.
  - `append_handoff`: append a timestamped section; automatically retries once on GitHub `409` conflict.
  - `wait_for_handoff_update`: long-poll fallback (`1..25s`) for clients that don't handle resource subscription notifications.
- **Free-plan compatible**: Uses SQLite-backed Durable Objects (`new_sqlite_classes`).

## Local Development

```bash
npm install
cp .dev.vars.example .dev.vars
# Edit .dev.vars (and optionally set GITHUB_OWNER / GITHUB_REPO in wrangler.jsonc)
npm run dev
```

When `GITHUB_OWNER` and `GITHUB_REPO` are empty, the server runs in `memory` mode. Check status with:

```bash
curl http://localhost:8787/health
```

## Deploy to Cloudflare Workers

1. Configure `vars` in [`wrangler.jsonc`](wrangler.jsonc):
   - `GITHUB_OWNER`: GitHub org or username
   - `GITHUB_REPO`: repository name
   - `GITHUB_BRANCH`: branch (default `main`)
   - `GITHUB_FILE_PATH`: path to handoff file (default `handoff.md`)
   - `POLL_INTERVAL_SECONDS`: fallback ETag poll interval when subscribers are connected (default `15`)

2. Set secrets:

```bash
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put GITHUB_WEBHOOK_SECRET
npx wrangler secret put MCP_AUTH_TOKEN
```

   - `GITHUB_TOKEN`: fine-grained PAT with **Contents: Read & Write** on the target repo (read-only works if agents only read).
   - `GITHUB_WEBHOOK_SECRET`: random secret used to verify GitHub `X-Hub-Signature-256`.
   - `MCP_AUTH_TOKEN`: shared Bearer token required on `/mcp` and `/handoff.md` (leave unset only for open local dev).

3. Deploy:

```bash
npm run deploy
```

4. Add a GitHub Webhook on the repository:
   - **Payload URL**: `https://<your-worker>.workers.dev/webhook/github`
   - **Content type**: `application/json`
   - **Secret**: same value as `GITHUB_WEBHOOK_SECRET`
   - **Events**: **Just the push event**

## Endpoints

| Path | Method | Auth | Purpose |
| --- | --- | --- | --- |
| `/mcp` | `POST`, `GET`, `DELETE` | Bearer token (if set) | MCP Streamable HTTP endpoint |
| `/handoff.md` | `GET` | Bearer token (if set) | Raw markdown download with `ETag` and `X-Handoff-Revision` |
| `/webhook/github` | `POST` | `X-Hub-Signature-256` (if set) | GitHub push webhook trigger |
| `/health` | `GET` | Public | Health check & active mode |

## MCP Client Configuration

Example Streamable HTTP client config:

```json
{
  "mcpServers": {
    "handoff": {
      "url": "https://<your-worker>.workers.dev/mcp",
      "headers": {
        "Authorization": "Bearer <MCP_AUTH_TOKEN>"
      }
    }
  }
}
```

## Verification

```bash
npm run typecheck
npm test
```
