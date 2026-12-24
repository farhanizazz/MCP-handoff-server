import { DEFAULT_PROJECT, HANDOFF_URI } from "./types.js";

const PROJECT_SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export function normalizeRepoPath(path: string): string {
  return path.trim().replace(/^\/+/, "").replace(/\/+$/, "");
}

export function normalizeProjectName(raw?: string | null): string {
  if (raw === undefined || raw === null) {
    return DEFAULT_PROJECT;
  }

  let value = raw.trim().toLowerCase();
  if (!value || value === DEFAULT_PROJECT || value === "handoff.md" || value === "handoff") {
    return DEFAULT_PROJECT;
  }

  if (value.endsWith(".md")) {
    value = value.slice(0, -3);
  }

  if (
    !value ||
    value === DEFAULT_PROJECT ||
    value === "handoff"
  ) {
    return DEFAULT_PROJECT;
  }

  if (
    value.includes("..") ||
    value.includes("/") ||
    value.includes("\\") ||
    !PROJECT_SLUG_RE.test(value)
  ) {
    throw new Error(
      `Invalid project name "${raw}". Use 1-64 lowercase characters matching [a-z0-9._-], starting with a letter or digit, with no ".." or slashes.`,
    );
  }

  return value;
}

export function getProjectUri(project: string): string {
  const normalized = normalizeProjectName(project);
  if (normalized === DEFAULT_PROJECT) {
    return HANDOFF_URI;
  }
  return `handoff://${normalized}`;
}

export function parseProjectFromUri(uri: string): string | null {
  const trimmed = uri.trim();
  if (trimmed === HANDOFF_URI || trimmed === "handoff://default") {
    return DEFAULT_PROJECT;
  }

  if (!trimmed.startsWith("handoff://")) {
    return null;
  }

  const rest = trimmed.slice("handoff://".length);
  if (!rest || rest.includes("/") || rest.includes("?") || rest.includes("#")) {
    return null;
  }

  try {
    return normalizeProjectName(decodeURIComponent(rest));
  } catch {
    return null;
  }
}

export function getProjectFilePath(
  project: string,
  defaultFilePath: string,
  handoffsDir: string,
): string {
  const normalized = normalizeProjectName(project);
  if (normalized === DEFAULT_PROJECT) {
    return normalizeRepoPath(defaultFilePath) || "handoff.md";
  }
  const dir = normalizeRepoPath(handoffsDir);
  return dir ? `${dir}/${normalized}.md` : `${normalized}.md`;
}

export function projectFromRepoFilePath(
  repoPath: string,
  defaultFilePath: string,
  handoffsDir: string,
): string | null {
  const cleanPath = normalizeRepoPath(repoPath);
  const cleanDefault = normalizeRepoPath(defaultFilePath) || "handoff.md";
  if (cleanPath === cleanDefault) {
    return DEFAULT_PROJECT;
  }

  const cleanDir = normalizeRepoPath(handoffsDir);
  const prefix = cleanDir ? `${cleanDir}/` : "";
  if (prefix && !cleanPath.startsWith(prefix)) {
    return null;
  }

  const remainder = prefix ? cleanPath.slice(prefix.length) : cleanPath;
  if (!remainder || remainder.includes("/") || !remainder.toLowerCase().endsWith(".md")) {
    return null;
  }

  try {
    return normalizeProjectName(remainder);
  } catch {
    return null;
  }
}
