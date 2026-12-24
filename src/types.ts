export const HANDOFF_URI = "handoff://handoff.md";

export interface Env {
  HANDOFF_HUB: DurableObjectNamespace;
  GITHUB_OWNER?: string;
  GITHUB_REPO?: string;
  GITHUB_BRANCH?: string;
  GITHUB_FILE_PATH?: string;
  GITHUB_TOKEN?: string;
  GITHUB_WEBHOOK_SECRET?: string;
  GITHUB_API_BASE?: string;
  MCP_AUTH_TOKEN?: string;
  POLL_INTERVAL_SECONDS?: string;
}

export interface GitHubConfig {
  owner: string;
  repo: string;
  branch: string;
  filePath: string;
  token?: string;
  apiBase: string;
}

export interface HandoffState {
  content: string;
  sha: string | null;
  etag: string | null;
  revision: number;
  updatedAt: string;
  source: string;
  htmlUrl: string | null;
  mode: "github" | "memory";
}
