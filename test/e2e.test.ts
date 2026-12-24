import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ResourceUpdatedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { base64ToUtf8, utf8ToBase64 } from "../src/github.js";
import { HANDOFF_URI } from "../src/types.js";

const MCP_AUTH_TOKEN = "test-bearer-token-e2e";
const WEBHOOK_SECRET = "test-webhook-secret-e2e";
const GITHUB_TOKEN = "ghp_mock_token";

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close();
        reject(new Error("Could not allocate free port"));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

async function signWebhook(body: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(body));
  const hex = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `sha256=${hex}`;
}

async function waitForHealth(baseUrl: string, timeoutMs = 20_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Worker did not become healthy at ${baseUrl} within ${timeoutMs}ms`);
}

function waitForEvent<T>(
  getPromise: () => Promise<T>,
  timeoutMs = 10_000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for event after ${timeoutMs}ms`)),
      timeoutMs,
    );
    getPromise().then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

describe("E2E: Cloudflare Worker HandoffHub + GitHub sync + live MCP notifications", () => {
  let mockGitHub: Server;
  let mockGitHubUrl = "";
  let workerProc: ChildProcess | null = null;
  let workerUrl = "";
  let persistDir = "";
  let workerLogs = "";

  const mockFile = {
    content: "# Initial Handoff\n\nTask A is complete.\n",
    sha: "sha-initial-1",
    version: 1,
  };
  const receivedCommits: Array<{ message: string; content: string; sha?: string }> = [];

  beforeAll(async () => {
    mockGitHub = createServer((req, res) => {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      if (reqUrl.pathname === "/repos/test-owner/test-repo/contents/handoff.md") {
        const etag = `"etag-v${mockFile.version}"`;
        if (req.method === "GET") {
          if (req.headers["if-none-match"] === etag) {
            res.writeHead(304, { ETag: etag });
            res.end();
            return;
          }
          res.writeHead(200, {
            "Content-Type": "application/json",
            ETag: etag,
          });
          res.end(
            JSON.stringify({
              type: "file",
              encoding: "base64",
              sha: mockFile.sha,
              html_url: "https://github.com/test-owner/test-repo/blob/main/handoff.md",
              content: utf8ToBase64(mockFile.content),
            }),
          );
          return;
        }

        if (req.method === "PUT") {
          const chunks: Buffer[] = [];
          req.on("data", (chunk: Buffer) => chunks.push(chunk));
          req.on("end", () => {
            const payload = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
              message: string;
              content: string;
              sha?: string;
            };
            if (payload.sha && payload.sha !== mockFile.sha) {
              res.writeHead(409, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ message: "SHA mismatch" }));
              return;
            }
            const decoded = base64ToUtf8(payload.content);
            mockFile.content = decoded;
            mockFile.version += 1;
            mockFile.sha = `sha-v${mockFile.version}`;
            receivedCommits.push({
              message: payload.message,
              content: decoded,
              sha: payload.sha,
            });
            const nextEtag = `"etag-v${mockFile.version}"`;
            res.writeHead(200, {
              "Content-Type": "application/json",
              ETag: nextEtag,
            });
            res.end(
              JSON.stringify({
                content: {
                  sha: mockFile.sha,
                  html_url: "https://github.com/test-owner/test-repo/blob/main/handoff.md",
                },
              }),
            );
          });
          return;
        }
      }

      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ message: "Not Found" }));
    });

    await new Promise<void>((resolve) => {
      mockGitHub.listen(0, "127.0.0.1", () => resolve());
    });
    const ghAddr = mockGitHub.address();
    if (!ghAddr || typeof ghAddr === "string") {
      throw new Error("Mock GitHub failed to bind");
    }
    mockGitHubUrl = `http://127.0.0.1:${ghAddr.port}`;

    const workerPort = await getFreePort();
    const inspectorPort = await getFreePort();
    workerUrl = `http://127.0.0.1:${workerPort}`;
    persistDir = await mkdtemp(path.join(tmpdir(), "mcp-handoff-e2e-"));

    const wranglerBin = path.resolve(
      process.cwd(),
      "node_modules/.bin/wrangler",
    );

    workerProc = spawn(
      wranglerBin,
      [
        "dev",
        "--ip",
        "127.0.0.1",
        "--port",
        String(workerPort),
        "--inspector-port",
        String(inspectorPort),
        "--persist-to",
        persistDir,
        "--var",
        "GITHUB_OWNER:test-owner",
        "--var",
        "GITHUB_REPO:test-repo",
        "--var",
        "GITHUB_BRANCH:main",
        "--var",
        "GITHUB_FILE_PATH:handoff.md",
        "--var",
        `GITHUB_API_BASE:${mockGitHubUrl}`,
        "--var",
        `GITHUB_TOKEN:${GITHUB_TOKEN}`,
        "--var",
        `GITHUB_WEBHOOK_SECRET:${WEBHOOK_SECRET}`,
        "--var",
        `MCP_AUTH_TOKEN:${MCP_AUTH_TOKEN}`,
        "--var",
        "POLL_INTERVAL_SECONDS:60",
      ],
      {
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...process.env,
          HOME: persistDir,
          XDG_CONFIG_HOME: persistDir,
          WRANGLER_LOG_PATH: path.join(persistDir, "wrangler.log"),
          WRANGLER_SEND_METRICS: "false",
          WRANGLER_HIDE_BANNER: "true",
          NO_PROXY: "127.0.0.1,localhost",
          no_proxy: "127.0.0.1,localhost",
        },
      },
    );

    workerProc.stdout?.on("data", (d: Buffer) => {
      workerLogs += d.toString();
    });
    workerProc.stderr?.on("data", (d: Buffer) => {
      workerLogs += d.toString();
    });

    try {
      await waitForHealth(workerUrl, 25_000);
    } catch (err) {
      throw new Error(`${String(err)}\n--- wrangler logs ---\n${workerLogs}`);
    }
  }, 40_000);

  afterAll(async () => {
    if (workerProc && workerProc.exitCode === null) {
      workerProc.kill("SIGTERM");
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          workerProc?.kill("SIGKILL");
          resolve();
        }, 5_000);
        workerProc?.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    if (mockGitHub) {
      await new Promise<void>((resolve) => mockGitHub.close(() => resolve()));
    }
    if (persistDir) {
      await rm(persistDir, { recursive: true, force: true });
    }
  }, 15_000);

  it("rejects unauthorized /mcp requests and invalid webhook signatures", async () => {
    const unauth = await fetch(`${workerUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
    });
    expect(unauth.status).toBe(401);

    const badWebhook = await fetch(`${workerUrl}/webhook/github`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-GitHub-Event": "push",
        "X-Hub-Signature-256": "sha256=invalid",
      },
      body: JSON.stringify({ ref: "refs/heads/main" }),
    });
    expect(badWebhook.status).toBe(401);

    const healthRes = await fetch(`${workerUrl}/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { mode: string; resourceUri: string };
    expect(health.mode).toBe("github");
    expect(health.resourceUri).toBe(HANDOFF_URI);
  });

  it("streams live resource updates between two MCP agents and via GitHub webhook", async () => {
    const authHeaders = {
      Authorization: `Bearer ${MCP_AUTH_TOKEN}`,
    };

    const transportA = new StreamableHTTPClientTransport(
      new URL(`${workerUrl}/mcp`),
      { requestInit: { headers: authHeaders } },
    );
    const clientA = new Client({ name: "agent-a", version: "1.0.0" });

    const transportB = new StreamableHTTPClientTransport(
      new URL(`${workerUrl}/mcp`),
      { requestInit: { headers: authHeaders } },
    );
    const clientB = new Client({ name: "agent-b", version: "1.0.0" });

    const updatesA: string[] = [];
    let notifyWaiter: ((uri: string) => void) | null = null;
    clientA.setNotificationHandler(
      ResourceUpdatedNotificationSchema,
      async (notification) => {
        updatesA.push(notification.params.uri);
        if (notifyWaiter) {
          const resolve = notifyWaiter;
          notifyWaiter = null;
          resolve(notification.params.uri);
        }
      },
    );

    const nextUpdate = () =>
      waitForEvent(
        () =>
          new Promise<string>((resolve) => {
            notifyWaiter = resolve;
          }),
        10_000,
      );

    try {
      await clientA.connect(transportA);
      await clientB.connect(transportB);

      // List & read initial resource from mock GitHub
      const resources = await clientA.listResources();
      expect(resources.resources.some((r) => r.uri === HANDOFF_URI)).toBe(true);

      const initial = await clientA.readResource({ uri: HANDOFF_URI });
      const initialText =
        "text" in initial.contents[0] ? initial.contents[0].text : "";
      expect(initialText).toContain("# Initial Handoff");

      // Agent A subscribes to handoff://handoff.md
      await clientA.subscribeResource({ uri: HANDOFF_URI });

      // Read current revision via tool
      const readRes = await clientA.callTool({
        name: "read_handoff",
        arguments: {},
      });
      const readMeta = JSON.parse(
        (readRes.content as Array<{ type: string; text: string }>)[1].text,
      ) as { revision: number; mode: string; subscribers: number };
      expect(readMeta.mode).toBe("github");
      expect(readMeta.subscribers).toBe(1);

      // 1) Agent B appends -> Agent A receives push notification + GitHub commit recorded
      const firstPushPromise = nextUpdate();
      await clientB.callTool({
        name: "append_handoff",
        arguments: {
          author: "agent-b",
          section: "Completed API integration tests.",
        },
      });

      const notifiedUri1 = await firstPushPromise;
      expect(notifiedUri1).toBe(HANDOFF_URI);
      expect(receivedCommits.length).toBe(1);
      expect(receivedCommits[0].content).toContain("Completed API integration tests.");

      const afterAppend = await clientA.readResource({ uri: HANDOFF_URI });
      const appendedText =
        "text" in afterAppend.contents[0] ? afterAppend.contents[0].text : "";
      expect(appendedText).toContain("Completed API integration tests.");
      expect(appendedText).toContain("handoff: agent-b @");

      // 2) External GitHub push + signed webhook wakes both subscriber A and wait_for_handoff_update on B
      const revisionBeforeWebhook = readMeta.revision + 1;
      const waitPromise = clientB.callTool({
        name: "wait_for_handoff_update",
        arguments: {
          sinceRevision: revisionBeforeWebhook,
          timeoutSeconds: 10,
        },
      });
      const secondPushPromise = nextUpdate();

      // Give the long-poll a brief moment to register inside the DO
      await new Promise((r) => setTimeout(r, 150));

      mockFile.version += 1;
      mockFile.sha = `sha-v${mockFile.version}`;
      mockFile.content = `${mockFile.content}\n## External Update\n\nPushed directly to GitHub.\n`;

      const webhookBody = JSON.stringify({
        ref: "refs/heads/main",
        commits: [{ modified: ["handoff.md"] }],
      });
      const signature = await signWebhook(webhookBody, WEBHOOK_SECRET);
      const webhookRes = await fetch(`${workerUrl}/webhook/github`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-GitHub-Event": "push",
          "X-Hub-Signature-256": signature,
        },
        body: webhookBody,
      });
      expect(webhookRes.status).toBe(200);
      const webhookJson = (await webhookRes.json()) as {
        ok: boolean;
        updated: boolean;
        revision: number;
      };
      expect(webhookJson.ok).toBe(true);
      expect(webhookJson.updated).toBe(true);

      const notifiedUri2 = await secondPushPromise;
      expect(notifiedUri2).toBe(HANDOFF_URI);

      const waitResult = await waitPromise;
      const waitContent = waitResult.content as Array<{ type: string; text: string }>;
      const waitMeta = JSON.parse(waitContent[0].text) as {
        updated: boolean;
        revision: number;
      };
      expect(waitMeta.updated).toBe(true);
      expect(waitMeta.revision).toBe(webhookJson.revision);
      expect(waitContent[1].text).toContain("Pushed directly to GitHub.");
    } finally {
      await Promise.allSettled([clientA.close(), clientB.close()]);
    }
  }, 30_000);
});
