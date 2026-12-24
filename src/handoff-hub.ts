import { DurableObject } from "cloudflare:workers";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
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
  listGitHubProjectFiles,
} from "./github.js";
import {
  getProjectFilePath,
  getProjectUri,
  normalizeProjectName,
  normalizeRepoPath,
  parseProjectFromUri,
} from "./projects.js";
import {
  DEFAULT_HANDOFFS_DIR,
  DEFAULT_PROJECT,
  HANDOFF_URI,
  type Env,
  type HandoffState,
} from "./types.js";

const DEFAULT_MEMORY_CONTENT = `# handoff.md

No handoff notes yet. Use \`write_handoff\` or \`append_handoff\` to publish an update, or configure \`GITHUB_OWNER\` and \`GITHUB_REPO\` to sync from GitHub.
`;

const DIRECTORY_CACHE_TTL_MS = 30_000;

interface SessionEntry {
  id: string;
  server: McpServer;
  transport: WebStandardStreamableHTTPServerTransport;
  /** Map from exact subscribed URI -> normalized project name */
  subscribedUris: Map<string, string>;
  defaultProject: string;
  authenticatedUser?: string;
}

interface WaiterEntry {
  project: string;
  sinceRevision: number;
  resolve: (updated: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface ProjectRow {
  project: string;
  content: string;
  sha: string | null;
  etag: string | null;
  revision: number;
  updated_at: string;
  source: string;
  html_url: string | null;
}

interface LegacyStateRow {
  content: string;
  sha: string | null;
  etag: string | null;
  revision: number;
  updated_at: string;
  source: string;
  html_url: string | null;
}

interface SyncResult {
  project: string;
  updated: boolean;
  revision: number;
  sha: string | null;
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
  private readonly projects = new Map<string, HandoffState>();
  private readonly syncedProjects = new Set<string>();
  private readonly syncInFlight = new Map<string, Promise<SyncResult>>();
  private cachedGitHubProjects: string[] = [];
  private cachedGitHubProjectsAt = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);

    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS handoff_projects (
        project TEXT PRIMARY KEY,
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

    // Safely migrate legacy single-file handoff_state row into handoff_projects('default')
    const legacyTable = ctx.storage.sql
      .exec<Record<string, SqlStorageValue>>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'handoff_state'",
      )
      .toArray();

    if (legacyTable.length > 0) {
      const hasDefault = ctx.storage.sql
        .exec<Record<string, SqlStorageValue>>(
          "SELECT project FROM handoff_projects WHERE project = ?",
          DEFAULT_PROJECT,
        )
        .toArray();

      if (hasDefault.length === 0) {
        const legacyRows = ctx.storage.sql
          .exec<Record<string, SqlStorageValue>>(
            "SELECT content, sha, etag, revision, updated_at, source, html_url FROM handoff_state WHERE id = 1",
          )
          .toArray();

        if (legacyRows.length > 0) {
          const row = legacyRows[0] as unknown as LegacyStateRow;
          ctx.storage.sql.exec(
            `
            INSERT INTO handoff_projects (project, content, sha, etag, revision, updated_at, source, html_url)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `,
            DEFAULT_PROJECT,
            row.content,
            row.sha ?? null,
            row.etag ?? null,
            Number(row.revision) || 0,
            row.updated_at,
            row.source,
            row.html_url ?? null,
          );
        }
      }
    }

    const rows = ctx.storage.sql
      .exec<Record<string, SqlStorageValue>>(
        "SELECT project, content, sha, etag, revision, updated_at, source, html_url FROM handoff_projects",
      )
      .toArray();

    for (const rawRow of rows) {
      const row = rawRow as unknown as ProjectRow;
      this.projects.set(row.project, {
        project: row.project,
        content: row.content,
        sha: row.sha ?? null,
        etag: row.etag ?? null,
        revision: Number(row.revision) || 0,
        updatedAt: row.updated_at,
        source: row.source,
        htmlUrl: row.html_url ?? null,
        mode,
      });
    }

    // Ensure the default project always exists in memory map
    this.getOrInitState(DEFAULT_PROJECT);
  }

  private getFilePathForProject(project: string): string {
    const ghConfig = getGitHubConfig(this.env);
    const defaultFilePath =
      ghConfig?.filePath ??
      (normalizeRepoPath(this.env.GITHUB_FILE_PATH?.trim() || "handoff.md") ||
        "handoff.md");
    const handoffsDir =
      ghConfig?.handoffsDir ??
      normalizeRepoPath(
        this.env.GITHUB_HANDOFFS_DIR?.trim() ?? DEFAULT_HANDOFFS_DIR,
      );
    return getProjectFilePath(project, defaultFilePath, handoffsDir);
  }

  private getOrInitState(project: string): HandoffState {
    const normalized = normalizeProjectName(project);
    let state = this.projects.get(normalized);
    if (!state) {
      const mode = getGitHubConfig(this.env) ? "github" : "memory";
      state = {
        project: normalized,
        content:
          mode === "memory" && normalized === DEFAULT_PROJECT
            ? DEFAULT_MEMORY_CONTENT
            : "",
        sha: null,
        etag: null,
        revision: 0,
        updatedAt: new Date(0).toISOString(),
        source: mode === "memory" ? "memory" : "uninitialized",
        htmlUrl: null,
        mode,
      };
      this.projects.set(normalized, state);
    }
    return state;
  }

  private getPollIntervalMs(): number {
    const raw = Number(this.env.POLL_INTERVAL_SECONDS ?? "15");
    const seconds = Number.isFinite(raw) ? Math.max(5, raw) : 15;
    return seconds * 1000;
  }

  private countSubscribers(project?: string): number {
    let count = 0;
    for (const session of this.sessions.values()) {
      for (const subscribedProject of session.subscribedUris.values()) {
        if (project === undefined || subscribedProject === project) {
          count++;
        }
      }
    }
    return count;
  }

  private getActiveProjects(): string[] {
    const active = new Set<string>();
    for (const session of this.sessions.values()) {
      for (const project of session.subscribedUris.values()) {
        active.add(project);
      }
    }
    for (const waiter of this.waiters) {
      active.add(waiter.project);
    }
    return Array.from(active);
  }

  private hasActiveListeners(): boolean {
    return this.getActiveProjects().length > 0;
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

  private persistState(state: HandoffState): void {
    this.ctx.storage.sql.exec(
      `
      INSERT INTO handoff_projects (project, content, sha, etag, revision, updated_at, source, html_url)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project) DO UPDATE SET
        content = excluded.content,
        sha = excluded.sha,
        etag = excluded.etag,
        revision = excluded.revision,
        updated_at = excluded.updated_at,
        source = excluded.source,
        html_url = excluded.html_url
      `,
      state.project,
      state.content,
      state.sha,
      state.etag,
      state.revision,
      state.updatedAt,
      state.source,
      state.htmlUrl,
    );
  }

  private async applyUpdate(
    project: string,
    update: {
      content: string;
      sha: string | null;
      etag?: string | null;
      source: string;
      htmlUrl?: string | null;
    },
  ): Promise<boolean> {
    const normalized = normalizeProjectName(project);
    const current = this.getOrInitState(normalized);
    const isNewProject =
      normalized !== DEFAULT_PROJECT &&
      current.revision === 0 &&
      update.source !== "github:missing";
    const nextSha = update.sha ?? (await sha256Hex(update.content));
    const unchanged =
      current.revision > 0 &&
      current.content === update.content &&
      current.sha === nextSha;

    if (unchanged) {
      let metadataChanged = false;
      if (update.etag !== undefined && update.etag !== current.etag) {
        current.etag = update.etag;
        metadataChanged = true;
      }
      if (update.htmlUrl !== undefined && update.htmlUrl !== current.htmlUrl) {
        current.htmlUrl = update.htmlUrl;
        metadataChanged = true;
      }
      if (metadataChanged) {
        this.persistState(current);
      }
      return false;
    }

    const nextState: HandoffState = {
      project: normalized,
      content: update.content,
      sha: nextSha,
      etag: update.etag !== undefined ? update.etag : current.etag,
      revision: current.revision + 1,
      updatedAt: new Date().toISOString(),
      source: update.source,
      htmlUrl: update.htmlUrl !== undefined ? update.htmlUrl : current.htmlUrl,
      mode: getGitHubConfig(this.env) ? "github" : "memory",
    };

    this.projects.set(normalized, nextState);
    this.persistState(nextState);

    if (isNewProject) {
      this.cachedGitHubProjectsAt = 0;
      this.notifyResourceListChanged();
    }

    this.notifyWaiters(normalized, nextState.revision);
    await this.notifySubscribers(normalized);
    return true;
  }

  private notifyResourceListChanged(): void {
    for (const entry of this.sessions.values()) {
      try {
        entry.server.sendResourceListChanged();
      } catch {
        // ignore closed sessions
      }
    }
  }

  private notifyWaiters(project: string, currentRevision: number): void {
    for (const waiter of Array.from(this.waiters)) {
      if (waiter.project === project && currentRevision > waiter.sinceRevision) {
        clearTimeout(waiter.timer);
        this.waiters.delete(waiter);
        waiter.resolve(true);
      }
    }
  }

  private async notifySubscribers(project: string): Promise<void> {
    const notifications: Array<{ entry: SessionEntry; uri: string }> = [];
    for (const entry of this.sessions.values()) {
      for (const [uri, subscribedProject] of entry.subscribedUris.entries()) {
        if (subscribedProject === project) {
          notifications.push({ entry, uri });
        }
      }
    }
    if (notifications.length === 0) {
      return;
    }

    await Promise.allSettled(
      notifications.map(async ({ entry, uri }) => {
        try {
          await entry.server.server.sendResourceUpdated({ uri });
        } catch (err) {
          console.error(
            `Failed to push resource update (${uri}) to session ${entry.id}:`,
            err,
          );
        }
      }),
    );
  }

  private async ensureSynced(
    project: string,
    force = false,
  ): Promise<SyncResult> {
    const normalized = normalizeProjectName(project);
    const state = this.getOrInitState(normalized);
    const ghConfig = getGitHubConfig(this.env);

    if (!ghConfig) {
      if (state.sha === null) {
        state.sha = await sha256Hex(state.content);
        if (state.revision === 0) {
          state.revision = 1;
          state.updatedAt = new Date().toISOString();
        }
        this.persistState(state);
      }
      return {
        project: normalized,
        updated: false,
        revision: state.revision,
        sha: state.sha,
      };
    }

    if (!force && this.syncedProjects.has(normalized)) {
      return {
        project: normalized,
        updated: false,
        revision: state.revision,
        sha: state.sha,
      };
    }

    const existing = this.syncInFlight.get(normalized);
    if (existing) {
      return existing;
    }

    const filePath = this.getFilePathForProject(normalized);
    const promise = (async (): Promise<SyncResult> => {
      try {
        const result = await fetchHandoffFromGitHub(
          ghConfig,
          this.syncedProjects.has(normalized) ? state.etag : null,
          filePath,
        );
        this.syncedProjects.add(normalized);

        if (result.status === "not_modified") {
          const latest = this.getOrInitState(normalized);
          return {
            project: normalized,
            updated: false,
            revision: latest.revision,
            sha: latest.sha,
          };
        }

        if (result.status === "not_found") {
          const updated = await this.applyUpdate(normalized, {
            content: "",
            sha: null,
            etag: null,
            source: "github:missing",
            htmlUrl: null,
          });
          const latest = this.getOrInitState(normalized);
          return {
            project: normalized,
            updated,
            revision: latest.revision,
            sha: latest.sha,
          };
        }

        const updated = await this.applyUpdate(normalized, {
          content: result.content,
          sha: result.sha,
          etag: result.etag,
          source: "github",
          htmlUrl: result.htmlUrl,
        });
        const latest = this.getOrInitState(normalized);
        return {
          project: normalized,
          updated,
          revision: latest.revision,
          sha: latest.sha,
        };
      } finally {
        this.syncInFlight.delete(normalized);
      }
    })();

    this.syncInFlight.set(normalized, promise);
    return promise;
  }

  private async discoverProjects(refresh = false): Promise<string[]> {
    const names = new Set<string>([DEFAULT_PROJECT]);
    for (const [project, state] of this.projects.entries()) {
      if (project === DEFAULT_PROJECT || state.revision > 0) {
        names.add(project);
      }
    }

    const ghConfig = getGitHubConfig(this.env);
    if (ghConfig) {
      const stale =
        Date.now() - this.cachedGitHubProjectsAt > DIRECTORY_CACHE_TTL_MS;
      if (refresh || stale || this.cachedGitHubProjectsAt === 0) {
        try {
          this.cachedGitHubProjects = await listGitHubProjectFiles(ghConfig);
          this.cachedGitHubProjectsAt = Date.now();
        } catch (err) {
          console.error("Failed to list GitHub handoffs directory:", err);
        }
      }
      for (const name of this.cachedGitHubProjects) {
        names.add(name);
      }
    }

    const others = Array.from(names)
      .filter((n) => n !== DEFAULT_PROJECT)
      .sort();
    return [DEFAULT_PROJECT, ...others];
  }

  private getMetadata(project: string) {
    const normalized = normalizeProjectName(project);
    const state = this.getOrInitState(normalized);
    return {
      project: normalized,
      uri: getProjectUri(normalized),
      filePath: this.getFilePathForProject(normalized),
      revision: state.revision,
      sha: state.sha,
      updatedAt: state.updatedAt,
      source: state.source,
      htmlUrl: state.htmlUrl,
      mode: getGitHubConfig(this.env) ? "github" : "memory",
      subscribers: this.countSubscribers(normalized),
    };
  }

  private async writeContent(params: {
    project: string;
    content: string;
    commitMessage?: string;
    expectedSha?: string;
    source: string;
  }) {
    const normalized = normalizeProjectName(params.project);
    const ghConfig = getGitHubConfig(this.env);
    await this.ensureSynced(normalized, false);
    const current = this.getOrInitState(normalized);

    if (params.expectedSha && params.expectedSha !== current.sha) {
      throw new Error(
        `SHA mismatch for project "${normalized}": expected ${params.expectedSha}, current is ${current.sha ?? "none"}. Re-read and retry.`,
      );
    }

    const filePath = this.getFilePathForProject(normalized);
    if (ghConfig) {
      const committed = await commitHandoffToGitHub(ghConfig, {
        content: params.content,
        sha: current.source === "github:missing" ? null : current.sha,
        message:
          params.commitMessage?.trim() ||
          `chore(handoff): update ${filePath}`,
        filePath,
      });

      await this.applyUpdate(normalized, {
        content: params.content,
        sha: committed.sha,
        etag: committed.etag,
        source: params.source,
        htmlUrl: committed.htmlUrl,
      });
    } else {
      await this.applyUpdate(normalized, {
        content: params.content,
        sha: null,
        source: params.source,
      });
    }

    return this.getMetadata(normalized);
  }

  private createSession(
    defaultProject: string,
    authenticatedUser?: string,
  ): {
    server: McpServer;
    transport: WebStandardStreamableHTTPServerTransport;
  } {
    const normalizedDefault = normalizeProjectName(defaultProject);

    const server = new McpServer(
      {
        name: "mcp-server-handoff",
        version: "0.2.0",
      },
      {
        capabilities: {
          resources: {
            subscribe: true,
            listChanged: true,
          },
          tools: {},
        },
        instructions:
          `Multi-project handoff.md stream (session default project: "${normalizedDefault}"). Subscribe to \`handoff://handoff.md\` (default) or \`handoff://<project>\` for live push updates. Use \`list_handoffs\` to discover projects, or pass \`project\` to \`read_handoff\`, \`write_handoff\`, \`append_handoff\`, and \`wait_for_handoff_update\`.`,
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
          subscribedUris: new Map(),
          defaultProject: normalizedDefault,
          authenticatedUser,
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

    const resolveProject = (raw?: string): string =>
      raw !== undefined && raw.trim().length > 0
        ? normalizeProjectName(raw)
        : (entry?.defaultProject ?? normalizedDefault);

    // Static default resource: handoff://handoff.md
    server.registerResource(
      "handoff",
      HANDOFF_URI,
      {
        title: "handoff.md (default)",
        description:
          "Live shared default handoff.md document synced with GitHub (or local DO memory mode).",
        mimeType: "text/markdown",
      },
      async (uri) => {
        await this.ensureSynced(DEFAULT_PROJECT, false);
        const state = this.getOrInitState(DEFAULT_PROJECT);
        return {
          contents: [
            {
              uri: uri.toString(),
              mimeType: "text/markdown",
              text: state.content,
            },
          ],
        };
      },
    );

    // Dynamic per-project resources: handoff://{project}
    server.registerResource(
      "handoff-project",
      new ResourceTemplate("handoff://{project}", {
        list: async () => {
          const allProjects = await this.discoverProjects(false);
          const named = allProjects.filter((p) => p !== DEFAULT_PROJECT);
          return {
            resources: named.map((project) => ({
              uri: getProjectUri(project),
              name: project,
              title: `${project} (${this.getFilePathForProject(project)})`,
              description: `Shared handoff document for project "${project}".`,
              mimeType: "text/markdown",
            })),
          };
        },
      }),
      {
        title: "Project handoff.md",
        description:
          "Named project handoff document stored under the configured handoffs directory.",
        mimeType: "text/markdown",
      },
      async (uri, variables) => {
        const rawVar = variables.project;
        const candidate = Array.isArray(rawVar) ? rawVar[0] : rawVar;
        const project = normalizeProjectName(candidate);
        await this.ensureSynced(project, false);
        const state = this.getOrInitState(project);
        return {
          contents: [
            {
              uri: uri.toString(),
              mimeType: "text/markdown",
              text: state.content,
            },
          ],
        };
      },
    );

    server.server.setRequestHandler(SubscribeRequestSchema, async (request) => {
      const uri = request.params.uri;
      const project = parseProjectFromUri(uri);
      if (!project) {
        throw new Error(
          `Invalid resource URI "${uri}". Use "${HANDOFF_URI}" or "handoff://<project>".`,
        );
      }
      await this.ensureSynced(project, false);
      if (entry) {
        entry.subscribedUris.set(uri, project);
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
      "list_handoffs",
      {
        title: "List handoff projects",
        description:
          "List all available handoff.md projects (default + named files under the handoffs directory).",
        inputSchema: {
          refresh: z
            .boolean()
            .optional()
            .describe("If true, re-fetch the handoffs directory listing from GitHub."),
        },
      },
      async ({ refresh }) => {
        const names = await this.discoverProjects(Boolean(refresh));
        const items = names.map((name) => this.getMetadata(name));
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  defaultProject: entry?.defaultProject ?? normalizedDefault,
                  projects: items,
                },
                null,
                2,
              ),
            },
          ],
        };
      },
    );

    server.registerTool(
      "read_handoff",
      {
        title: "Read handoff.md",
        description:
          "Read a project's handoff.md contents along with revision, SHA, sync mode, and subscriber count.",
        inputSchema: {
          project: z
            .string()
            .optional()
            .describe("Project name (defaults to this session's default project)."),
          refresh: z
            .boolean()
            .optional()
            .describe("If true, force a conditional fetch from GitHub before reading."),
        },
      },
      async ({ project, refresh }) => {
        const target = resolveProject(project);
        await this.ensureSynced(target, Boolean(refresh));
        const state = this.getOrInitState(target);
        const meta = this.getMetadata(target);
        return {
          content: [
            {
              type: "text",
              text: state.content,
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
          "Replace a project's handoff.md contents (creating the file on GitHub if new), commit when configured, and notify subscribers of that project.",
        inputSchema: {
          project: z
            .string()
            .optional()
            .describe("Project name (defaults to this session's default project)."),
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
      async ({ project, content, commitMessage, expectedSha }) => {
        const target = resolveProject(project);
        const meta = await this.writeContent({
          project: target,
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
          "Append a timestamped markdown section to a project's handoff.md, commit to GitHub when configured (with one automatic retry on 409 conflict), and notify subscribers of that project.",
        inputSchema: {
          project: z
            .string()
            .optional()
            .describe("Project name (defaults to this session's default project)."),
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
      async ({ project, section, author, commitMessage }) => {
        const target = resolveProject(project);
        await this.ensureSynced(target, false);
        const ghConfig = getGitHubConfig(this.env);
        const effectiveAuthor =
          author?.trim() || entry?.authenticatedUser || undefined;
        const filePath = this.getFilePathForProject(target);
        const message =
          commitMessage?.trim() ||
          (effectiveAuthor
            ? `chore(handoff): append update to ${filePath} from ${effectiveAuthor}`
            : `chore(handoff): append update to ${filePath}`);

        const attemptAppend = async () => {
          const current = this.getOrInitState(target);
          const nextContent = formatAppend(
            current.content,
            section,
            effectiveAuthor,
          );
          return this.writeContent({
            project: target,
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
            await this.ensureSynced(target, true);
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
          "Long-poll for an update to a project's handoff.md newer than sinceRevision. Useful for clients that do not consume resource update notifications.",
        inputSchema: {
          project: z
            .string()
            .optional()
            .describe("Project name (defaults to this session's default project)."),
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
      async ({ project, sinceRevision, timeoutSeconds }) => {
        const target = resolveProject(project);
        await this.ensureSynced(target, false);
        const state = this.getOrInitState(target);
        const targetRevision = sinceRevision ?? state.revision;
        const clampedSeconds = Math.min(25, Math.max(1, timeoutSeconds ?? 20));

        if (state.revision > targetRevision) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  { updated: true, ...this.getMetadata(target) },
                  null,
                  2,
                ),
              },
              { type: "text", text: state.content },
            ],
          };
        }

        const updated = await new Promise<boolean>((resolve) => {
          const waiter: WaiterEntry = {
            project: target,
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

        const latest = this.getOrInitState(target);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                { updated, ...this.getMetadata(target) },
                null,
                2,
              ),
            },
            ...(updated
              ? [{ type: "text" as const, text: latest.content }]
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
    const activeProjects = this.getActiveProjects();
    if (activeProjects.length === 0) {
      return;
    }

    try {
      await Promise.allSettled(
        activeProjects.map((project) => this.ensureSynced(project, true)),
      );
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
        let targets: string[] | null = null;
        try {
          const body = (await request.json()) as {
            projects?: string[] | "all";
          };
          if (Array.isArray(body?.projects)) {
            targets = body.projects.map((p) => normalizeProjectName(p));
          } else if (body?.projects === "all") {
            targets = null;
          }
        } catch {
          // Empty/non-JSON body defaults to syncing all active + known projects
        }

        const uniqueTargets = targets
          ? Array.from(new Set(targets))
          : Array.from(
              new Set([
                DEFAULT_PROJECT,
                ...this.getActiveProjects(),
                ...this.projects.keys(),
              ]),
            );

        // Invalidate directory listing cache when a webhook push arrives
        this.cachedGitHubProjectsAt = 0;

        const results = await Promise.all(
          uniqueTargets.map((project) => this.ensureSynced(project, true)),
        );
        const primary =
          results.length === 1
            ? results[0]
            : (results.find((r) => r.project === DEFAULT_PROJECT) ??
              results[0]);

        return new Response(
          JSON.stringify({
            ok: true,
            results,
            updated: results.some((r) => r.updated),
            revision: primary?.revision ?? 0,
            sha: primary?.sha ?? null,
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json; charset=utf-8" },
          },
        );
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
      let project: string;
      try {
        project = normalizeProjectName(url.searchParams.get("project"));
      } catch (err) {
        return new Response(
          err instanceof Error ? err.message : "Invalid project name",
          { status: 400 },
        );
      }
      await this.ensureSynced(project, false);
      const state = this.getOrInitState(project);
      const headers = new Headers({
        "Content-Type": "text/markdown; charset=utf-8",
        "X-Handoff-Project": project,
        "X-Handoff-Revision": String(state.revision),
      });
      if (state.sha) {
        headers.set("ETag", `"${state.sha}"`);
      }
      return new Response(state.content, { status: 200, headers });
    }

    if (url.pathname === "/mcp") {
      const sessionId = request.headers.get("mcp-session-id");
      const authenticatedUser =
        request.headers.get("X-Authenticated-User")?.trim() || undefined;

      if (sessionId) {
        const existing = this.sessions.get(sessionId);
        if (!existing) {
          return jsonRpcError(404, -32001, "Session not found");
        }
        if (authenticatedUser) {
          existing.authenticatedUser = authenticatedUser;
        }
        return existing.transport.handleRequest(request);
      }

      if (request.method === "POST") {
        let defaultProject: string;
        try {
          defaultProject = normalizeProjectName(url.searchParams.get("project"));
        } catch (err) {
          return jsonRpcError(
            400,
            -32602,
            err instanceof Error ? err.message : "Invalid project parameter",
          );
        }
        const { server, transport } = this.createSession(
          defaultProject,
          authenticatedUser,
        );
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
