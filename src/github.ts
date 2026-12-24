import type { Env, GitHubConfig } from "./types.js";

const DEFAULT_API_BASE = "https://api.github.com";
const USER_AGENT = "mcp-server-handoff/0.1.0";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: false, ignoreBOM: false });

export class GitHubConflictError extends Error {
  readonly status = 409;
  constructor(message = "GitHub file conflict: SHA does not match remote HEAD") {
    super(message);
    this.name = "GitHubConflictError";
  }
}

export type FetchHandoffResult =
  | { status: "not_modified" }
  | { status: "not_found" }
  | {
      status: "updated";
      content: string;
      sha: string;
      etag: string | null;
      htmlUrl: string | null;
    };

export interface CommitHandoffResult {
  sha: string;
  etag: string | null;
  htmlUrl: string | null;
}

export function getGitHubConfig(env: Env): GitHubConfig | null {
  const owner = env.GITHUB_OWNER?.trim();
  const repo = env.GITHUB_REPO?.trim();
  if (!owner || !repo) {
    return null;
  }

  const branch = env.GITHUB_BRANCH?.trim() || "main";
  const filePath = (env.GITHUB_FILE_PATH?.trim() || "handoff.md").replace(
    /^\/+/,
    "",
  );
  const apiBase = (env.GITHUB_API_BASE?.trim() || DEFAULT_API_BASE).replace(
    /\/+$/,
    "",
  );
  const token = env.GITHUB_TOKEN?.trim() || undefined;

  return { owner, repo, branch, filePath, token, apiBase };
}

export function utf8ToBase64(text: string): string {
  const bytes = textEncoder.encode(text);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToUtf8(b64: string): string {
  const cleaned = b64.replace(/\s+/g, "");
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return textDecoder.decode(bytes);
}

function encodeRepoPath(filePath: string): string {
  return filePath
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function buildHeaders(config: GitHubConfig): Headers {
  const headers = new Headers({
    Accept: "application/vnd.github+json",
    "User-Agent": USER_AGENT,
    "X-GitHub-Api-Version": "2022-11-28",
  });
  if (config.token) {
    headers.set("Authorization", `Bearer ${config.token}`);
  }
  return headers;
}

export async function fetchHandoffFromGitHub(
  config: GitHubConfig,
  currentEtag?: string | null,
): Promise<FetchHandoffResult> {
  const encodedPath = encodeRepoPath(config.filePath);
  const url = `${config.apiBase}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(config.branch)}`;

  const headers = buildHeaders(config);
  if (currentEtag) {
    headers.set("If-None-Match", currentEtag);
  }

  const response = await fetch(url, { method: "GET", headers });

  if (response.status === 304) {
    return { status: "not_modified" };
  }

  if (response.status === 404) {
    return { status: "not_found" };
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(
      `GitHub GET ${config.filePath} failed (${response.status}): ${body.slice(0, 300)}`,
    );
  }

  const data = (await response.json()) as {
    content?: string;
    encoding?: string;
    sha?: string;
    html_url?: string;
    type?: string;
  };

  if (data.type && data.type !== "file") {
    throw new Error(
      `GitHub path ${config.filePath} is type "${data.type}", expected "file"`,
    );
  }

  if (typeof data.sha !== "string") {
    throw new Error(`GitHub response missing sha for ${config.filePath}`);
  }

  const rawContent = typeof data.content === "string" ? data.content : "";
  const content =
    data.encoding === "base64" || data.encoding === undefined
      ? base64ToUtf8(rawContent)
      : rawContent;

  return {
    status: "updated",
    content,
    sha: data.sha,
    etag: response.headers.get("ETag"),
    htmlUrl: typeof data.html_url === "string" ? data.html_url : null,
  };
}

export async function commitHandoffToGitHub(
  config: GitHubConfig,
  params: {
    content: string;
    sha?: string | null;
    message: string;
  },
): Promise<CommitHandoffResult> {
  if (!config.token) {
    throw new Error(
      "GITHUB_TOKEN is required to commit updates to GitHub. Set it with `wrangler secret put GITHUB_TOKEN` or in `.dev.vars`.",
    );
  }

  const encodedPath = encodeRepoPath(config.filePath);
  const url = `${config.apiBase}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}`;

  const headers = buildHeaders(config);
  headers.set("Content-Type", "application/json");

  const payload: Record<string, string> = {
    message: params.message,
    content: utf8ToBase64(params.content),
    branch: config.branch,
  };
  if (params.sha) {
    payload.sha = params.sha;
  }

  const response = await fetch(url, {
    method: "PUT",
    headers,
    body: JSON.stringify(payload),
  });

  if (response.status === 409) {
    const body = await response.text().catch(() => "");
    throw new GitHubConflictError(
      `GitHub PUT ${config.filePath} conflict (409): ${body.slice(0, 300)}`,
    );
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(
      `GitHub PUT ${config.filePath} failed (${response.status}): ${body.slice(0, 300)}`,
    );
  }

  const data = (await response.json()) as {
    content?: {
      sha?: string;
      html_url?: string;
    };
  };

  if (typeof data.content?.sha !== "string") {
    throw new Error(`GitHub PUT response missing content.sha for ${config.filePath}`);
  }

  return {
    sha: data.content.sha,
    etag: response.headers.get("ETag"),
    htmlUrl:
      typeof data.content.html_url === "string" ? data.content.html_url : null,
  };
}

interface GitHubCommitPayload {
  added?: unknown;
  modified?: unknown;
  removed?: unknown;
}

function normalizePath(p: string): string {
  return p.replace(/^\/+/, "");
}

export function doesPushTouchFile(
  payload: unknown,
  branch: string,
  filePath: string,
): boolean {
  if (!payload || typeof payload !== "object") {
    return false;
  }

  const record = payload as Record<string, unknown>;
  const expectedRef = `refs/heads/${branch}`;
  if (record.ref !== expectedRef) {
    return false;
  }

  if (!Array.isArray(record.commits)) {
    return true;
  }

  const target = normalizePath(filePath);
  for (const commit of record.commits) {
    if (!commit || typeof commit !== "object") continue;
    const c = commit as GitHubCommitPayload;
    for (const field of ["added", "modified", "removed"] as const) {
      const list = c[field];
      if (Array.isArray(list)) {
        for (const item of list) {
          if (typeof item === "string" && normalizePath(item) === target) {
            return true;
          }
        }
      }
    }
  }

  return false;
}
