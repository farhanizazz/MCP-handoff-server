import { DurableObject } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  SubscribeRequestSchema,
  UnsubscribeRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  GitHubConflictError,
  commitHandoffToGitHub,
  fetchHandoffFromGitHub,
  getGitHubConfig,
} from "./github.js";
import { HANDOFF_URI, type Env, type HandoffState } from "./types.js";

const DEFAULT_MEMORY_CONTENT = `# handoff.md

No handoff notes yet. Use \`write_handoff\` or \`append_handoff\` to publish an update, or configure \`GITHUB_OWNER\` and \`GITHUB_REPO\` to sync from GitHub.
`;

interface SessionEntry {
  id: string;
  server: McpServer;
  transport: WebStandardStreamableHTTPServerTransport;
  subscribedUris: Set<string>;
}

interface WaiterEntry {
  sinceRevision: number;
  resolve: (updated: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface StateRow {
  content: string;
  sha: string | null;
  etag: string | null;
  revision: number;
  updated_at: string;
  source: string;
  html_url: string | null;
}

const textEncoder = new TextEncoder();

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    textEncoder.encode(input),
  );
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function jsonRpcError(
  status: number,
  code: number,
  message: string,
): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code, message },
      id: null,
    }),
    {
      status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    },
  );
}

function formatAppend(existing: string, section: string, author?: string): string {
  const trimmedSection = section.trim();
  const timestamp = new Date().toISOString();
  const header = author?.trim()
    ? `<!-- handoff: ${author.trim()} @ ${timestamp} -->`
    : `<!-- handoff: ${timestamp} -->`;

  const base = existing.trimEnd();
  if (!base) {
    return `${header}\n\n${trimmedSection}\n`;
  }
  return `${base}\n\n---\n\n${header}\n\n${trimmedSection}\n`;
}

export class HandoffHub extends DurableObject<Env> {
  private readonly sessions = new Map<string, SessionEntry>();
  private readonly waiters = new Set<WaiterEntry>();
  private state: HandoffState;
  private hasSyncedFromGitHub = false;
  private syncInFlight: Promise<{ updated: boolean; revision: number; sha: string | null }> | null =
    null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);

    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS handoff_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        content TEXT NOT NULL,
        sha TEXT,
        etag TEXT,
        revision INTEGER NOT NULL,
        updated_at TEXT NOT NULL,
        source TEXT NOT NULL,
        html_url TEXT
      )
    `);

    const ghConfig = getGitHubConfig(env);
    const mode = ghConfig ? "github" : "memory";
    const rows = ctx.storage.sql
      .exec<Record<string, SqlStorageValue>>(
        "SELECT content, sha, etag, revision, updated_at, source, html_url FROM handoff_state WHERE id = 1",
      )
      .toArray();

    if (rows.length > 0) {
      const row = rows[0] as unknown as StateRow;
      this.state = {
        content: row.content,
        sha: row.sha ?? null,
        etag: row.etag ?? null,
        revision: Number(row.revision) || 0,
        updatedAt: row.updated_at,
        source: row.source,
        htmlUrl: row.html_url ?? null,
        mode,
      };
    } else {
      this.state = {
        content: mode === "memory" ? DEFAULT_MEMORY_CONTENT : "",
        sha: null,
        etag: null,
        revision: 0,
        updatedAt: new Date(0).toISOString(),
        source: mode === "memory" ? "memory" : "uninitialized",
        htmlUrl: null,
        mode,
      };
    }
  }

  private getPollIntervalMs(): number {
    const raw = Number(this.env.POLL_INTERVAL_SECONDS ?? "15");
    const seconds = Number.isFinite(raw) ? Math.max(5, raw) : 15;
    return seconds * 1000;
  }

  private countSubscribers(): number {
    let count = 0;
    for (const session of this.sessions.values()) {
      if (session.subscribedUris.has(HANDOFF_URI)) {
        count++;
      }
    }
    return count;
  }

  private hasActiveListeners(): boolean {
    return this.countSubscribers() > 0 || this.waiters.size > 0;
  }

  private async schedulePollIfNeeded(): Promise<void> {
    if (!getGitHubConfig(this.env)) {
      return;
    }
    if (!this.hasActiveListeners()) {
      return;
    }
    const existing = await this.ctx.storage.getAlarm();
    const target = Date.now() + this.getPollIntervalMs();
    if (existing === null || existing > target) {
      await this.ctx.storage.setAlarm(target);
    }
  }

  private persistState(): void {
    this.ctx.storage.sql.exec(
      `
      INSERT INTO handoff_state (id, content, sha, etag, revision, updated_at, source, html_url)
      VALUES (1, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        content = excluded.content,
        sha = excluded.sha,
        etag = excluded.etag,
        revision = excluded.revision,
        updated_at = excluded.updated_at,
        source = excluded.source,
        html_url = excluded.html_url
      `,
      this.state.content,
      this.state.sha,
      this.state.etag,
      this.state.revision,
      this.state.updatedAt,
      this.state.source,
      this.state.htmlUrl,
    );
  }

  private async applyUpdate(update: {
    content: string;
    sha: string | null;
    etag?: string | null;
    source: string;
    htmlUrl?: string | null;
  }): Promise<boolean> {
    const nextSha = update.sha ?? (await sha256Hex(update.content));
    const unchanged =
      this.state.revision > 0 &&
      this.state.content === update.content &&
      this.state.sha === nextSha;

    if (unchanged) {
      let metadataChanged = false;
      if (update.etag !== undefined && update.etag !== this.state.etag) {
        this.state.etag = update.etag;
        metadataChanged = true;
      }
      if (
        update.htmlUrl !== undefined &&
        update.htmlUrl !== this.state.htmlUrl
      ) {
        this.state.htmlUrl = update.htmlUrl;
        metadataChanged = true;
      }
      if (metadataChanged) {
        this.persistState();
      }
      return false;
    }

    this.state = {
      content: update.content,
      sha: nextSha,
      etag: update.etag !== undefined ? update.etag : this.state.etag,
      revision: this.state.revision + 1,
      updatedAt: new Date().toISOString(),
      source: update.source,
      htmlUrl:
        update.htmlUrl !== undefined ? update.htmlUrl : this.state.htmlUrl,
      mode: getGitHubConfig(this.env) ? "github" : "memory",
    };

    this.persistState();
    this.notifyWaiters();
    await this.notifySubscribers();
    return true;
  }

  private notifyWaiters(): void {
    const currentRevision = this.state.revision;
    for (const waiter of Array.from(this.waiters)) {
      if (currentRevision > waiter.sinceRevision) {
        clearTimeout(waiter.timer);
        this.waiters.delete(waiter);
        waiter.resolve(true);
      }
    }
  }

  private async notifySubscribers(): Promise<void> {
    const targets: SessionEntry[] = [];
    for (const entry of this.sessions.values()) {
      if (entry.subscribedUris.has(HANDOFF_URI)) {
        targets.push(entry);
      }
    }
    if (targets.length === 0) {
      return;
    }

    await Promise.allSettled(
      targets.map(async (entry) => {
        try {
          await entry.server.server.sendResourceUpdated({ uri: HANDOFF_URI });
        } catch (err) {
          console.error(
            `Failed to push resource update to session ${entry.id}:`,
            err,
          );
        }
      }),
    );
  }

  private async ensureSynced(force = false): Promise<{
    updated: boolean;
    revision: number;
    sha: string | null;
  }> {
    const ghConfig = getGitHubConfig(this.env);
    if (!ghConfig) {
      if (this.state.sha === null) {
        this.state.sha = await sha256Hex(this.state.content);
        if (this.state.revision === 0) {
          this.state.revision = 1;
          this.state.updatedAt = new Date().toISOString();
        }
        this.persistState();
      }
      return {
        updated: false,
        revision: this.state.revision,
        sha: this.state.sha,
      };
    }

    if (!force && this.hasSyncedFromGitHub) {
      return {
        updated: false,
        revision: this.state.revision,
        sha: this.state.sha,
      };
    }

    if (this.syncInFlight) {
      return this.syncInFlight;
    }

    this.syncInFlight = (async () => {
      try {
        const result = await fetchHandoffFromGitHub(
          ghConfig,
          this.hasSyncedFromGitHub ? this.state.etag : null,
        );
        this.hasSyncedFromGitHub = true;

        if (result.status === "not_modified") {
          return {
            updated: false,
            revision: this.state.revision,
            sha: this.state.sha,
          };
        }

        if (result.status === "not_found") {
          const updated = await this.applyUpdate({
            content: "",
            sha: null,
            etag: null,
            source: "github:missing",
            htmlUrl: null,
          });
          return {
            updated,
            revision: this.state.revision,
            sha: this.state.sha,
          };
        }

        const updated = await this.applyUpdate({
          content: result.content,
          sha: result.sha,
          etag: result.etag,
          source: "github",
          htmlUrl: result.htmlUrl,
        });
        return {
          updated,
          revision: this.state.revision,
          sha: this.state.sha,
        };
      } finally {
        this.syncInFlight = null;
      }
    })();

    return this.syncInFlight;
  }

  private getMetadata() {
    return {
      uri: HANDOFF_URI,
      revision: this.state.revision,
      sha: this.state.sha,
      updatedAt: this.state.updatedAt,
      source: this.state.source,
      htmlUrl: this.state.htmlUrl,
      mode: getGitHubConfig(this.env) ? "github" : "memory",
      subscribers: this.countSubscribers(),
    };
  }

  private async writeContent(params: {
    content: string;
    commitMessage?: string;
    expectedSha?: string;
    source: string;
  }) {
    const ghConfig = getGitHubConfig(this.env);
    await this.ensureSynced(false);

    if (params.expectedSha && params.expectedSha !== this.state.sha) {
      throw new Error(
        `SHA mismatch: expected ${params.expectedSha}, current is ${this.state.sha ?? "none"}. Re-read handoff.md and retry.`,
      );
    }

    if (ghConfig) {
      const committed = await commitHandoffToGitHub(ghConfig, {
        content: params.content,
        sha: this.state.source === "github:missing" ? null : this.state.sha,
        message: params.commitMessage?.trim() || "chore(handoff): update handoff.md",
      });

      await this.applyUpdate({
        content: params.content,
        sha: committed.sha,
        etag: committed.etag,
        source: params.source,
        htmlUrl: committed.htmlUrl,
      });
    } else {
      await this.applyUpdate({
        content: params.content,
        sha: null,
        source: params.source,
      });
    }

    return this.getMetadata();
  }

  private createSession(): {
    server: McpServer;
    transport: WebStandardStreamableHTTPServerTransport;
  } {
    const server = new McpServer(
      {
        name: "mcp-server-handoff",
        version: "0.1.0",
      },
      {
        capabilities: {
          resources: {
            subscribe: true,
            listChanged: false,
          },
          tools: {},
        },
        instructions:
          "Shared handoff.md stream. Subscribe to resource `handoff://handoff.md` for live push updates, or use `read_handoff`, `write_handoff`, `append_handoff`, and `wait_for_handoff_update`.",
      },
    );

    let entry: SessionEntry | null = null;

    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: () => crypto.randomUUID(),
      onsessioninitialized: (sessionId) => {
        entry = {
          id: sessionId,
          server,
          transport,
          subscribedUris: new Set(),
        };
        this.sessions.set(sessionId, entry);
      },
      onsessionclosed: (sessionId) => {
        this.sessions.delete(sessionId);
      },
    });

    transport.onclose = () => {
      if (entry) {
        this.sessions.delete(entry.id);
      } else if (transport.sessionId) {
        this.sessions.delete(transport.sessionId);
      }
    };

    server.registerResource(
      "handoff",
      HANDOFF_URI,
      {
        title: "handoff.md",
        description:
          "Live shared handoff.md document synced with GitHub (or local DO memory mode).",
        mimeType: "text/markdown",
      },
      async (uri) => {
        await this.ensureSynced(false);
        return {
          contents: [
            {
              uri: uri.toString(),
              mimeType: "text/markdown",
              text: this.state.content,
            },
          ],
        };
      },
    );

    server.server.setRequestHandler(SubscribeRequestSchema, async (request) => {
      const uri = request.params.uri;
      if (uri !== HANDOFF_URI) {
        throw new Error(
          `Unknown resource URI "${uri}". Only "${HANDOFF_URI}" is available.`,
        );
      }
      await this.ensureSynced(false);
      if (entry) {
        entry.subscribedUris.add(uri);
        await this.schedulePollIfNeeded();
      }
      return {};
    });

    server.server.setRequestHandler(
      UnsubscribeRequestSchema,
      async (request) => {
        if (entry) {
          entry.subscribedUris.delete(request.params.uri);
        }
        return {};
      },
    );

    server.registerTool(
      "read_handoff",
      {
        title: "Read handoff.md",
        description:
          "Read the current handoff.md contents along with revision, SHA, sync mode, and subscriber count.",
        inputSchema: {
          refresh: z
            .boolean()
            .optional()
            .describe("If true, force a conditional fetch from GitHub before reading."),
        },
      },
      async ({ refresh }) => {
        await this.ensureSynced(Boolean(refresh));
        const meta = this.getMetadata();
        return {
          content: [
            {
              type: "text",
              text: this.state.content,
            },
            {
              type: "text",
              text: JSON.stringify(meta, null, 2),
            },
          ],
        };
      },
    );

    server.registerTool(
      "write_handoff",
      {
        title: "Write handoff.md",
        description:
          "Replace the contents of handoff.md, commit to GitHub when configured, and notify all subscribed agents.",
        inputSchema: {
          content: z.string().describe("Full markdown contents to write."),
          commitMessage: z
            .string()
            .optional()
            .describe("Optional GitHub commit message."),
          expectedSha: z
            .string()
            .optional()
            .describe("Optional SHA for optimistic concurrency control."),
        },
      },
      async ({ content, commitMessage, expectedSha }) => {
        const meta = await this.writeContent({
          content,
          commitMessage,
          expectedSha,
          source: "mcp:write_handoff",
        });
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(meta, null, 2),
            },
          ],
        };
      },
    );

    server.registerTool(
      "append_handoff",
      {
        title: "Append to handoff.md",
        description:
          "Append a timestamped markdown section to handoff.md, commit to GitHub when configured (with one automatic retry on 409 conflict), and notify all subscribed agents.",
        inputSchema: {
          section: z
            .string()
            .min(1)
            .describe("Markdown content to append to handoff.md."),
          author: z
            .string()
            .optional()
            .describe("Optional agent or author label for the section marker."),
          commitMessage: z
            .string()
            .optional()
            .describe("Optional GitHub commit message."),
        },
      },
      async ({ section, author, commitMessage }) => {
        await this.ensureSynced(false);
        const ghConfig = getGitHubConfig(this.env);
        const message =
          commitMessage?.trim() ||
          (author?.trim()
            ? `chore(handoff): append update from ${author.trim()}`
            : "chore(handoff): append update");

        const attemptAppend = async () => {
          const nextContent = formatAppend(this.state.content, section, author);
          return this.writeContent({
            content: nextContent,
            commitMessage: message,
            source: "mcp:append_handoff",
          });
        };

        let meta;
        try {
          meta = await attemptAppend();
        } catch (err) {
          if (err instanceof GitHubConflictError && ghConfig) {
            await this.ensureSynced(true);
            meta = await attemptAppend();
          } else {
            throw err;
          }
        }

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(meta, null, 2),
            },
          ],
        };
      },
    );

    server.registerTool(
      "wait_for_handoff_update",
      {
        title: "Wait for handoff.md update",
        description:
          "Long-poll for a handoff.md update newer than sinceRevision. Useful for clients that do not consume resource update notifications.",
        inputSchema: {
          sinceRevision: z
            .number()
            .int()
            .nonnegative()
            .optional()
            .describe("Return immediately if current revision is greater than this value."),
          timeoutSeconds: z
            .number()
            .min(1)
            .max(25)
            .optional()
            .describe("Maximum seconds to wait (1–25, default 20)."),
        },
      },
      async ({ sinceRevision, timeoutSeconds }) => {
        await this.ensureSynced(false);
        const targetRevision = sinceRevision ?? this.state.revision;
        const clampedSeconds = Math.min(25, Math.max(1, timeoutSeconds ?? 20));

        if (this.state.revision > targetRevision) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  { updated: true, ...this.getMetadata() },
                  null,
                  2,
                ),
              },
              { type: "text", text: this.state.content },
            ],
          };
        }

        const updated = await new Promise<boolean>((resolve) => {
          const waiter: WaiterEntry = {
            sinceRevision: targetRevision,
            resolve,
            timer: setTimeout(() => {
              this.waiters.delete(waiter);
              resolve(false);
            }, clampedSeconds * 1000),
          };
          this.waiters.add(waiter);
          void this.schedulePollIfNeeded();
        });

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                { updated, ...this.getMetadata() },
                null,
                2,
              ),
            },
            ...(updated
              ? [{ type: "text" as const, text: this.state.content }]
              : []),
          ],
        };
      },
    );

    return { server, transport };
  }

  async alarm(): Promise<void> {
    if (!getGitHubConfig(this.env)) {
      return;
    }
    if (!this.hasActiveListeners()) {
      return;
    }

    try {
      await this.ensureSynced(true);
    } catch (err) {
      console.error("Scheduled GitHub sync failed:", err);
    } finally {
      if (this.hasActiveListeners()) {
        await this.ctx.storage.setAlarm(Date.now() + this.getPollIntervalMs());
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/internal/sync" && request.method === "POST") {
      try {
        const result = await this.ensureSynced(true);
        return new Response(JSON.stringify({ ok: true, ...result }), {
          status: 200,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        });
      } catch (err) {
        return new Response(
          JSON.stringify({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          }),
          {
            status: 502,
            headers: { "Content-Type": "application/json; charset=utf-8" },
          },
        );
      }
    }

    if (url.pathname === "/handoff.md" && request.method === "GET") {
      await this.ensureSynced(false);
      const headers = new Headers({
        "Content-Type": "text/markdown; charset=utf-8",
        "X-Handoff-Revision": String(this.state.revision),
      });
      if (this.state.sha) {
        headers.set("ETag", `"${this.state.sha}"`);
      }
      return new Response(this.state.content, { status: 200, headers });
    }

    if (url.pathname === "/mcp") {
      const sessionId = request.headers.get("mcp-session-id");

      if (sessionId) {
        const existing = this.sessions.get(sessionId);
        if (!existing) {
          return jsonRpcError(404, -32001, "Session not found");
        }
        return existing.transport.handleRequest(request);
      }

      if (request.method === "POST") {
        const { server, transport } = this.createSession();
        await server.connect(transport);
        return transport.handleRequest(request);
      }

      return jsonRpcError(
        400,
        -32000,
        "Bad Request: Mcp-Session-Id header is required for non-initialization requests",
      );
    }

    return new Response("Not found", { status: 404 });
  }
}
