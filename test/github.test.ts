import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GitHubConflictError,
  base64ToUtf8,
  commitHandoffToGitHub,
  doesPushTouchFile,
  extractTouchedProjects,
  fetchHandoffFromGitHub,
  listGitHubProjectFiles,
  utf8ToBase64,
} from "../src/github.js";
import type { GitHubConfig } from "../src/types.js";

const config: GitHubConfig = {
  owner: "acme",
  repo: "handoff-repo",
  branch: "main",
  filePath: "handoff.md",
  handoffsDir: "handoffs",
  token: "ghp_test",
  apiBase: "https://api.github.test",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("UTF-8 Base64 helpers", () => {
  it("roundtrips ASCII, emoji, and CJK characters", () => {
    const sample = "# Handoff 🚀\n\n日本語テスト — café naïve";
    const encoded = utf8ToBase64(sample);
    // Simulate GitHub inserting newlines every 60 chars
    const wrapped = encoded.replace(/(.{12})/g, "$1\n");
    expect(base64ToUtf8(wrapped)).toBe(sample);
  });
});

describe("fetchHandoffFromGitHub", () => {
  it("handles 200 updated response and sends If-None-Match", async () => {
    const mockFetch = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("If-None-Match")).toBe('"etag-v1"');
      expect(headers.get("Authorization")).toBe("Bearer ghp_test");
      return new Response(
        JSON.stringify({
          type: "file",
          encoding: "base64",
          sha: "sha-v2",
          html_url: "https://github.com/acme/handoff-repo/blob/main/handoff.md",
          content: utf8ToBase64("# Hello 🚀"),
        }),
        { status: 200, headers: { ETag: '"etag-v2"' } },
      );
    });
    vi.stubGlobal("fetch", mockFetch);

    const res = await fetchHandoffFromGitHub(config, '"etag-v1"');
    expect(res).toEqual({
      status: "updated",
      content: "# Hello 🚀",
      sha: "sha-v2",
      etag: '"etag-v2"',
      htmlUrl: "https://github.com/acme/handoff-repo/blob/main/handoff.md",
    });
  });

  it("handles 304 not_modified", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 304 })),
    );
    expect(await fetchHandoffFromGitHub(config, '"etag-v1"')).toEqual({
      status: "not_modified",
    });
  });

  it("handles 404 not_found", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Not Found", { status: 404 })),
    );
    expect(await fetchHandoffFromGitHub(config)).toEqual({
      status: "not_found",
    });
  });
});

describe("commitHandoffToGitHub", () => {
  it("commits updated content with sha and returns new sha", async () => {
    const mockFetch = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        message: string;
        content: string;
        sha: string;
        branch: string;
      };
      expect(body.message).toBe("update handoff");
      expect(body.sha).toBe("sha-v1");
      expect(body.branch).toBe("main");
      expect(base64ToUtf8(body.content)).toBe("new content ✨");
      return new Response(
        JSON.stringify({
          content: {
            sha: "sha-v2",
            html_url: "https://github.com/acme/handoff-repo/blob/main/handoff.md",
          },
        }),
        { status: 200, headers: { ETag: '"etag-v2"' } },
      );
    });
    vi.stubGlobal("fetch", mockFetch);

    const res = await commitHandoffToGitHub(config, {
      content: "new content ✨",
      sha: "sha-v1",
      message: "update handoff",
    });
    expect(res).toEqual({
      sha: "sha-v2",
      etag: '"etag-v2"',
      htmlUrl: "https://github.com/acme/handoff-repo/blob/main/handoff.md",
    });
  });

  it("throws GitHubConflictError on 409", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Conflict", { status: 409 })),
    );
    await expect(
      commitHandoffToGitHub(config, {
        content: "x",
        sha: "stale",
        message: "m",
      }),
    ).rejects.toBeInstanceOf(GitHubConflictError);
  });

  it("requires token when committing", async () => {
    await expect(
      commitHandoffToGitHub(
        { ...config, token: undefined },
        { content: "x", message: "m" },
      ),
    ).rejects.toThrow(/GITHUB_TOKEN/);
  });
});

describe("doesPushTouchFile", () => {
  it("matches exact branch and file path across added/modified/removed", () => {
    expect(
      doesPushTouchFile(
        {
          ref: "refs/heads/main",
          commits: [{ modified: ["handoff.md"] }],
        },
        "main",
        "handoff.md",
      ),
    ).toBe(true);

    expect(
      doesPushTouchFile(
        {
          ref: "refs/heads/main",
          commits: [{ added: ["docs/handoff.md"] }],
        },
        "main",
        "docs/handoff.md",
      ),
    ).toBe(true);

    expect(
      doesPushTouchFile(
        {
          ref: "refs/heads/other",
          commits: [{ modified: ["handoff.md"] }],
        },
        "main",
        "handoff.md",
      ),
    ).toBe(false);

    expect(
      doesPushTouchFile(
        {
          ref: "refs/heads/main",
          commits: [{ modified: ["README.md"] }],
        },
        "main",
        "handoff.md",
      ),
    ).toBe(false);

    expect(
      doesPushTouchFile({ ref: "refs/heads/main" }, "main", "handoff.md"),
    ).toBe(true);
  });
});

describe("listGitHubProjectFiles", () => {
  it("lists valid markdown project files and returns [] on 404", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify([
            { type: "file", name: "app-b.md" },
            { type: "file", name: "App-A.md" },
            { type: "file", name: "README.txt" },
            { type: "dir", name: "archive" },
            { type: "file", name: "bad name.md" },
          ]),
          { status: 200 },
        ),
      ),
    );
    expect(await listGitHubProjectFiles(config)).toEqual(["app-a", "app-b"]);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Not Found", { status: 404 })),
    );
    expect(await listGitHubProjectFiles(config)).toEqual([]);
  });
});

describe("extractTouchedProjects", () => {
  it("extracts default and named project updates from push payloads", () => {
    expect(
      extractTouchedProjects(
        {
          ref: "refs/heads/main",
          commits: [
            { modified: ["handoff.md"], added: ["handoffs/app-a.md"] },
            { removed: ["handoffs/app-b.md"], modified: ["README.md"] },
          ],
        },
        "main",
        "handoff.md",
        "handoffs",
      ),
    ).toEqual(["app-a", "default", "app-b"]);

    expect(
      extractTouchedProjects(
        {
          ref: "refs/heads/other",
          commits: [{ modified: ["handoffs/app-a.md"] }],
        },
        "main",
        "handoff.md",
        "handoffs",
      ),
    ).toEqual([]);

    expect(
      extractTouchedProjects(
        { ref: "refs/heads/main" },
        "main",
        "handoff.md",
        "handoffs",
      ),
    ).toBe("all");
  });
});
