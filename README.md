# mcp-server-handoff

A **Model Context Protocol (MCP)** server running on **Cloudflare Workers** + SQLite-backed **Durable Objects** + **Workers KV** that syncs **multi-project `handoff.md` files** from a central GitHub repository, authenticates agents with **GitHub OAuth 2.1**, and streams live updates to subscribed agents over **Streamable HTTP** (`/mcp`).

## Features

- **Multi-project handoffs (central GitHub repo)**:
  - `default` project → `handoff.md` (`handoff://handoff.md`, alias `handoff://default`)
  - Named projects → `handoffs/<project>.md` (`handoff://<project>`)
  - Switch projects without redeploying: pass `project: "my-app"` to any tool, subscribe to `handoff://my-app`, or connect with `?project=my-app`.
  - One single `GITHUB_TOKEN` and GitHub push webhook cover every project automatically.
- **GitHub OAuth 2.1 + Cloudflare KV**: Powered by `@cloudflare/workers-oauth-provider` with dynamic client registration (`/register`), PKCE, consent screen (`/authorize`), GitHub login (`/callback`), and token issuance (`/token`) stored in `OAUTH_KV`.
- **GitHub allowlist**: Defaults to allowing only `GITHUB_OWNER`. Configure `ALLOWED_GITHUB_USERS` as a comma-separated list of GitHub usernames (or `*` for any GitHub user).
- **Real-time resource subscriptions**: Agents subscribe to `handoff://handoff.md` or `handoff://<project>` and receive targeted `notifications/resources/updated` pushes over their Streamable HTTP SSE stream the moment that project's file changes.
- **Tools**:
  - `list_handoffs` — list all available projects (`default` + files under `GITHUB_HANDOFFS_DIR`).
  - `read_handoff` — read a project's markdown + revision/SHA/mode/subscriber count (`project?`, `refresh?`).
  - `write_handoff` — replace or create a project's file on GitHub (`project?`, `content`, `expectedSha?`).
  - `append_handoff` — append a timestamped section; defaults `author` to authenticated GitHub login and retries once on GitHub `409` conflict.
  - `wait_for_handoff_update` — long-poll fallback (`1..25s`) scoped to a single project.
- **Free-plan compatible**: Uses SQLite-backed Durable Objects (`new_sqlite_classes`) and Workers KV.

## Local Development

```bash
npm install
cp .dev.vars.example .dev.vars
# Edit .dev.vars with GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, etc.
npm run dev
```

Check status with:

```bash
curl http://localhost:8787/health
```

## Deploy to Cloudflare Workers

1. **Create the Workers KV namespace** for OAuth storage:

```bash
npx wrangler kv namespace create OAUTH_KV
```

Copy the returned `id` into `kv_namespaces[0].id` in [`wrangler.jsonc`](wrangler.jsonc).

2. **Create a GitHub OAuth App** (GitHub → Settings → Developer settings → OAuth Apps → New OAuth App):
   - **Homepage URL**: `https://<your-worker>.workers.dev`
   - **Authorization callback URL**: `https://<your-worker>.workers.dev/callback`

3. **Configure `vars` in [`wrangler.jsonc`](wrangler.jsonc)**:
   - `GITHUB_OWNER`: GitHub org or username
   - `GITHUB_REPO`: central handoff repository name
   - `GITHUB_BRANCH`: branch (default `main`)
   - `GITHUB_FILE_PATH`: default project file path (default `handoff.md`)
   - `GITHUB_HANDOFFS_DIR`: directory for named project files (default `handoffs`)
   - `POLL_INTERVAL_SECONDS`: fallback ETag poll interval when subscribers are connected (default `15`)
   - `ALLOWED_GITHUB_USERS`: optional comma-separated GitHub logins (leave empty to allow only `GITHUB_OWNER`, or `*` for any GitHub account)

4. **Set secrets**:

```bash
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put GITHUB_WEBHOOK_SECRET
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET
```

5. **Deploy**:

```bash
npm run deploy
```

6. **Add a GitHub Webhook** on the central repository:
   - **Payload URL**: `https://<your-worker>.workers.dev/webhook/github`
   - **Content type**: `application/json`
   - **Secret**: same value as `GITHUB_WEBHOOK_SECRET`
   - **Events**: **Just the push event**

## Endpoints

| Path | Method | Auth | Purpose |
| --- | --- | --- | --- |
| `/mcp` (`?project=<name>`) | `POST`, `GET`, `DELETE` | GitHub OAuth Bearer token | MCP Streamable HTTP endpoint |
| `/handoff.md` (`?project=<name>`) | `GET` | GitHub OAuth Bearer token | Raw markdown download with `ETag`, `X-Handoff-Project`, `X-Handoff-Revision` |
| `/authorize` | `GET`, `POST` | Public (CSRF-protected) | OAuth 2.1 consent screen |
| `/callback` | `GET` | Public (`state` verified) | GitHub OAuth callback |
| `/token` | `POST` | OAuth 2.1 / PKCE | Access & refresh token endpoint |
| `/register` | `POST` | Public (RFC 7591) | Dynamic Client Registration |
| `/.well-known/oauth-authorization-server` | `GET` | Public | OAuth 2.1 discovery metadata |
| `/webhook/github` | `POST` | `X-Hub-Signature-256` (if set) | GitHub push webhook trigger |
| `/health` | `GET` | Public | Health check & active mode |

## MCP Client Configuration

### Direct Streamable HTTP (clients with built-in OAuth discovery)

```json
{
  "mcpServers": {
    "handoff": {
      "url": "https://<your-worker>.workers.dev/mcp"
    }
  }
}
```

### Antigravity / clients needing `mcp-remote` for OAuth login

If your client throws `Unauthorized` instead of launching the browser login flow, bridge it through `mcp-remote`:

```json
{
  "mcpServers": {
    "handoff": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://<your-worker>.workers.dev/mcp"
      ]
    }
  }
}
```

Append `?project=my-app` to the URL if you want a dedicated connection whose default project is `my-app` — otherwise keep one global connection and pass `project: "my-app"` in tool calls!

## Verification

```bash
npm run typecheck
npm test
```
