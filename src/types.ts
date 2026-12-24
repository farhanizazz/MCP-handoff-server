import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";

export const HANDOFF_URI = "handoff://handoff.md";
export const DEFAULT_PROJECT = "default";
export const DEFAULT_HANDOFFS_DIR = "handoffs";

export interface AuthenticatedUserProps {
  login: string;
  name: string;
  githubId: string;
}

export interface Env {
  HANDOFF_HUB: DurableObjectNamespace;
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
  GITHUB_OWNER?: string;
  GITHUB_REPO?: string;
  GITHUB_BRANCH?: string;
  GITHUB_FILE_PATH?: string;
  GITHUB_HANDOFFS_DIR?: string;
  GITHUB_TOKEN?: string;
  GITHUB_WEBHOOK_SECRET?: string;
  GITHUB_API_BASE?: string;
  GITHUB_OAUTH_BASE?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  ALLOWED_GITHUB_USERS?: string;
  POLL_INTERVAL_SECONDS?: string;
}

export interface GitHubConfig {
  owner: string;
  repo: string;
  branch: string;
  filePath: string;
  handoffsDir: string;
  token?: string;
  apiBase: string;
}

export interface HandoffState {
  project: string;
  content: string;
  sha: string | null;
  etag: string | null;
  revision: number;
  updatedAt: string;
  source: string;
  htmlUrl: string | null;
  mode: "github" | "memory";
}
