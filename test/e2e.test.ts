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

const WEBHOOK_SECRET = "test-webhook-secret-e2e";
const GITHUB_TOKEN = "ghp_mock_token";
const GITHUB_CLIENT_ID = "mock-github-client-id";
const GITHUB_CLIENT_SECRET = "mock-github-client-secret";
const CLIENT_REDIRECT_URI = "http://127.0.0.1:43210/oauth/callback";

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

function base64UrlEncode(bytes: Uint8Array): string {
  return Buffer.from(bytes)
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const random = crypto.getRandomValues(new Uint8Array(32));
  const verifier = base64UrlEncode(random);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  return { verifier, challenge: base64UrlEncode(new Uint8Array(digest)) };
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

async function waitForHealth(baseUrl: string, timeoutMs = 25_000): Promise<void> {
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

function extractHiddenInput(html: string, name: string): string {
  const re = new RegExp(`name="${name}"\\s+value="([^"]+)"`);
  const match = re.exec(html);
  if (!match) {
    throw new Error(`Hidden input "${name}" not found in HTML:\n${html}`);
  }
  return match[1];
}

function extractCookieHeader(setCookieHeader: string | null): string {
  if (!setCookieHeader) {
    throw new Error("Expected Set-Cookie header");
  }
  return setCookieHeader.split(";")[0];
}

async function runOAuthConsentToGitHub(
  workerUrl: string,
  clientId: string,
  redirectUri: string,
  codeChallenge: string,
  clientState: string,
): Promise<{ githubAuthorizeUrl: URL }> {
  const authUrl = new URL(`${workerUrl}/authorize`);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("code_challenge", codeChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("state", clientState);

  const consentPageRes = await fetch(authUrl, { redirect: "manual" });
  expect(consentPageRes.status).toBe(200);
  const consentHtml = await consentPageRes.text();
  const cookieHeader = extractCookieHeader(consentPageRes.headers.get("Set-Cookie"));
  const stateKey = extractHiddenInput(consentHtml, "state_key");
  const csrf = extractHiddenInput(consentHtml, "csrf");

  const approveRes = await fetch(`${workerUrl}/authorize`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: cookieHeader,
    },
    body: new URLSearchParams({
      state_key: stateKey,
      csrf,
      decision: "approve",
    }).toString(),
  });
  expect(approveRes.status).toBe(302);
  const location = approveRes.headers.get("Location");
  expect(location).toBeTruthy();
  return { githubAuthorizeUrl: new URL(location!) };
}

describe("E2E: Cloudflare Worker HandoffHub + GitHub OAuth (KV) + live MCP notifications", () => {
  let mockGitHub: Server;
  let mockGitHubUrl = "";
  let workerProc: ChildProcess | null = null;
  let workerUrl = "";
  let persistDir = "";
  let workerLogs = "";
  let registeredClientId = "";
  let mintedAccessToken = "";

  const mockFiles = new Map<
    string,
    { content: string; sha: string; version: number }
  >([
    [
      "handoff.md",
      {
        content: "# Initial Handoff\n\nTask A is complete.\n",
        sha: "sha-initial-1",
        version: 1,
      },
    ],
  ]);
  const receivedCommits: Array<{
    filePath: string;
    message: string;
    content: string;
    sha?: string;
  }> = [];

  beforeAll(async () => {
    mockGitHub = createServer((req, res) => {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");

      // Mock GitHub OAuth token exchange
      if (reqUrl.pathname === "/login/oauth/access_token" && req.method === "POST") {
        const chunks: Buffer[] = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", () => {
          const body = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
          const code = body.get("code");
          if (body.get("client_id") !== GITHUB_CLIENT_ID || body.get("client_secret") !== GITHUB_CLIENT_SECRET) {
            res.writeHead(401, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "bad_verification_code" }));
            return;
          }
          const accessToken =
            code === "gh-code-denied" ? "gh-tok-denied" : "gh-tok-allowed";
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ access_token: accessToken, token_type: "bearer" }));
        });
        return;
      }

      // Mock GitHub User API
      if (reqUrl.pathname === "/user" && req.method === "GET") {
        const auth = req.headers.authorization;
        if (auth === "Bearer gh-tok-allowed") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ id: 101, login: "test-owner", name: "Test Owner" }));
          return;
        }
        if (auth === "Bearer gh-tok-denied") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ id: 999, login: "intruder", name: "Intruder" }));
          return;
        }
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: "Bad credentials" }));
        return;
      }

      // Mock GitHub Contents API (directory listing + any file under repo)
      const contentsPrefix = "/repos/test-owner/test-repo/contents/";
      if (reqUrl.pathname.startsWith(contentsPrefix)) {
        const repoPath = decodeURIComponent(reqUrl.pathname.slice(contentsPrefix.length));

        // Directory listing for handoffs/
        if (req.method === "GET" && repoPath === "handoffs") {
          const entries = Array.from(mockFiles.keys())
            .filter((p) => p.startsWith("handoffs/"))
            .map((p) => ({
              type: "file",
              name: p.slice("handoffs/".length),
              path: p,
            }));
          if (entries.length === 0) {
            res.writeHead(404, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ message: "Not Found" }));
            return;
          }
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(entries));
          return;
        }

        if (req.method === "GET") {
          const file = mockFiles.get(repoPath);
          if (!file) {
            res.writeHead(404, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ message: "Not Found" }));
            return;
          }
          const etag = `"etag-${repoPath}-v${file.version}"`;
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
              sha: file.sha,
              html_url: `https://github.com/test-owner/test-repo/blob/main/${repoPath}`,
              content: utf8ToBase64(file.content),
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
            const existing = mockFiles.get(repoPath);
            if (payload.sha && existing && payload.sha !== existing.sha) {
              res.writeHead(409, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ message: "SHA mismatch" }));
              return;
            }
            const decoded = base64ToUtf8(payload.content);
            const nextVersion = (existing?.version ?? 0) + 1;
            const nextSha = `sha-${repoPath}-v${nextVersion}`;
            mockFiles.set(repoPath, {
              content: decoded,
              sha: nextSha,
              version: nextVersion,
            });
            receivedCommits.push({
              filePath: repoPath,
              message: payload.message,
              content: decoded,
              sha: payload.sha,
            });
            const nextEtag = `"etag-${repoPath}-v${nextVersion}"`;
            res.writeHead(200, {
              "Content-Type": "application/json",
              ETag: nextEtag,
            });
            res.end(
              JSON.stringify({
                content: {
                  sha: nextSha,
                  html_url: `https://github.com/test-owner/test-repo/blob/main/${repoPath}`,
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
        "ALLOWED_GITHUB_USERS:",
        "--var",
        `GITHUB_API_BASE:${mockGitHubUrl}`,
        "--var",
        `GITHUB_OAUTH_BASE:${mockGitHubUrl}`,
        "--var",
        `GITHUB_TOKEN:${GITHUB_TOKEN}`,
        "--var",
        `GITHUB_CLIENT_ID:${GITHUB_CLIENT_ID}`,
        "--var",
        `GITHUB_CLIENT_SECRET:${GITHUB_CLIENT_SECRET}`,
        "--var",
        `GITHUB_WEBHOOK_SECRET:${WEBHOOK_SECRET}`,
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

  it("rejects unauthorized /mcp requests, serves OAuth metadata, and rejects bad webhooks", async () => {
    const unauth = await fetch(`${workerUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
    });
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("WWW-Authenticate")).toContain("Bearer");

    const metadataRes = await fetch(
      `${workerUrl}/.well-known/oauth-authorization-server`,
    );
    expect(metadataRes.status).toBe(200);
    const metadata = (await metadataRes.json()) as {
      authorization_endpoint: string;
      token_endpoint: string;
      registration_endpoint: string;
    };
    expect(metadata.authorization_endpoint).toContain("/authorize");
    expect(metadata.token_endpoint).toContain("/token");
    expect(metadata.registration_endpoint).toContain("/register");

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
    const health = (await healthRes.json()) as {
      mode: string;
      auth: string;
      resourceUri: string;
    };
    expect(health.mode).toBe("github");
    expect(health.auth).toBe("github-oauth");
    expect(health.resourceUri).toBe(HANDOFF_URI);
  });

  it("completes OAuth 2.1 + PKCE + KV flow for allowed user and denies disallowed user", async () => {
    // 1. Dynamic client registration (/register)
    const regRes = await fetch(`${workerUrl}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: "Test MCP Agent",
        redirect_uris: [CLIENT_REDIRECT_URI],
        token_endpoint_auth_method: "none",
      }),
    });
    expect(regRes.status).toBe(201);
    const regData = (await regRes.json()) as { client_id: string };
    registeredClientId = regData.client_id;
    expect(registeredClientId).toBeTruthy();

    // 2. Disallowed GitHub user gets 403 at /callback
    const deniedPkce = await createPkcePair();
    const deniedStep = await runOAuthConsentToGitHub(
      workerUrl,
      registeredClientId,
      CLIENT_REDIRECT_URI,
      deniedPkce.challenge,
      "state-denied",
    );
    const deniedState = deniedStep.githubAuthorizeUrl.searchParams.get("state")!;
    const deniedCallback = await fetch(
      `${workerUrl}/callback?code=gh-code-denied&state=${encodeURIComponent(deniedState)}`,
      { redirect: "manual" },
    );
    expect(deniedCallback.status).toBe(403);
    expect(await deniedCallback.text()).toContain("intruder");

    // 3. Allowed GitHub user completes full code exchange -> KV-backed access token
    const pkce = await createPkcePair();
    const allowedStep = await runOAuthConsentToGitHub(
      workerUrl,
      registeredClientId,
      CLIENT_REDIRECT_URI,
      pkce.challenge,
      "state-allowed",
    );
    expect(allowedStep.githubAuthorizeUrl.pathname).toBe("/login/oauth/authorize");
    expect(allowedStep.githubAuthorizeUrl.searchParams.get("client_id")).toBe(
      GITHUB_CLIENT_ID,
    );
    const ghState = allowedStep.githubAuthorizeUrl.searchParams.get("state")!;

    const callbackRes = await fetch(
      `${workerUrl}/callback?code=gh-code-allowed&state=${encodeURIComponent(ghState)}`,
      { redirect: "manual" },
    );
    expect(callbackRes.status).toBe(302);
    const clientRedirect = new URL(callbackRes.headers.get("Location")!);
    expect(clientRedirect.origin + clientRedirect.pathname).toBe(CLIENT_REDIRECT_URI);
    expect(clientRedirect.searchParams.get("state")).toBe("state-allowed");
    const authCode = clientRedirect.searchParams.get("code")!;
    expect(authCode).toBeTruthy();

    const tokenRes = await fetch(`${workerUrl}/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: authCode,
        redirect_uri: CLIENT_REDIRECT_URI,
        client_id: registeredClientId,
        code_verifier: pkce.verifier,
      }).toString(),
    });
    expect(tokenRes.status).toBe(200);
    const tokenData = (await tokenRes.json()) as {
      access_token: string;
      token_type: string;
    };
    expect(tokenData.token_type.toLowerCase()).toBe("bearer");
    expect(tokenData.access_token).toBeTruthy();
    mintedAccessToken = tokenData.access_token;
  });

  it("streams live resource updates between two OAuth-authenticated MCP agents and via GitHub webhook", async () => {
    const authHeaders = {
      Authorization: `Bearer ${mintedAccessToken}`,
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

      const resources = await clientA.listResources();
      expect(resources.resources.some((r) => r.uri === HANDOFF_URI)).toBe(true);

      const initial = await clientA.readResource({ uri: HANDOFF_URI });
      const initialText =
        "text" in initial.contents[0] ? initial.contents[0].text : "";
      expect(initialText).toContain("# Initial Handoff");

      await clientA.subscribeResource({ uri: HANDOFF_URI });

      const readRes = await clientA.callTool({
        name: "read_handoff",
        arguments: {},
      });
      const readMeta = JSON.parse(
        (readRes.content as Array<{ type: string; text: string }>)[1].text,
      ) as { revision: number; mode: string; subscribers: number };
      expect(readMeta.mode).toBe("github");
      expect(readMeta.subscribers).toBe(1);

      // 1) Agent B appends WITHOUT author -> defaults to OAuth GitHub login (test-owner)
      const firstPushPromise = nextUpdate();
      await clientB.callTool({
        name: "append_handoff",
        arguments: {
          section: "Completed OAuth integration tests.",
        },
      });

      const notifiedUri1 = await firstPushPromise;
      expect(notifiedUri1).toBe(HANDOFF_URI);
      expect(receivedCommits.length).toBe(1);
      expect(receivedCommits[0].content).toContain("Completed OAuth integration tests.");
      expect(receivedCommits[0].content).toContain("handoff: test-owner @");
      expect(receivedCommits[0].message).toContain("test-owner");

      const afterAppend = await clientA.readResource({ uri: HANDOFF_URI });
      const appendedText =
        "text" in afterAppend.contents[0] ? afterAppend.contents[0].text : "";
      expect(appendedText).toContain("Completed OAuth integration tests.");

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

      await new Promise((r) => setTimeout(r, 150));

      const defaultFile = mockFiles.get("handoff.md")!;
      defaultFile.version += 1;
      defaultFile.sha = `sha-handoff.md-v${defaultFile.version}`;
      defaultFile.content = `${defaultFile.content}\n## External Update\n\nPushed directly to GitHub.\n`;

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

  it("isolates multi-project handoffs (handoffs/<project>.md), subscriptions, and webhooks", async () => {
    const authHeaders = {
      Authorization: `Bearer ${mintedAccessToken}`,
    };

    const transportA = new StreamableHTTPClientTransport(
      new URL(`${workerUrl}/mcp`),
      { requestInit: { headers: authHeaders } },
    );
    const clientA = new Client({ name: "multi-a", version: "1.0.0" });

    const transportB = new StreamableHTTPClientTransport(
      new URL(`${workerUrl}/mcp?project=project-alpha`),
      { requestInit: { headers: authHeaders } },
    );
    const clientB = new Client({ name: "multi-b", version: "1.0.0" });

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

      // Agent A subscribes to BOTH default and project-alpha
      await clientA.subscribeResource({ uri: HANDOFF_URI });
      await clientA.subscribeResource({ uri: "handoff://project-alpha" });

      // Agent B (connected with ?project=project-alpha) writes without passing project arg
      const alphaPush1 = nextUpdate();
      await clientB.callTool({
        name: "write_handoff",
        arguments: {
          content: "# Project Alpha\n\nInitial alpha note.\n",
        },
      });

      const notified1 = await alphaPush1;
      expect(notified1).toBe("handoff://project-alpha");
      expect(updatesA).toEqual(["handoff://project-alpha"]);

      const lastCommit = receivedCommits[receivedCommits.length - 1];
      expect(lastCommit.filePath).toBe("handoffs/project-alpha.md");

      // list_handoffs lists both default and project-alpha
      const listRes = await clientA.callTool({
        name: "list_handoffs",
        arguments: { refresh: true },
      });
      const listData = JSON.parse(
        (listRes.content as Array<{ type: string; text: string }>)[0].text,
      ) as { projects: Array<{ project: string; uri: string; filePath: string }> };
      expect(listData.projects.map((p) => p.project)).toContain("default");
      expect(listData.projects.map((p) => p.project)).toContain("project-alpha");

      // Dynamic resource read via handoff://project-alpha
      const alphaResource = await clientA.readResource({
        uri: "handoff://project-alpha",
      });
      const alphaText =
        "text" in alphaResource.contents[0]
          ? alphaResource.contents[0].text
          : "";
      expect(alphaText).toContain("# Project Alpha");

      // Raw HTTP download with ?project=project-alpha
      const rawRes = await fetch(`${workerUrl}/handoff.md?project=project-alpha`, {
        headers: authHeaders,
      });
      expect(rawRes.status).toBe(200);
      expect(rawRes.headers.get("X-Handoff-Project")).toBe("project-alpha");
      expect(await rawRes.text()).toContain("# Project Alpha");

      // Webhook push touching handoffs/project-alpha.md wakes project-alpha waiter & subscriber ONLY
      const alphaReadRes = await clientB.callTool({
        name: "read_handoff",
        arguments: {},
      });
      const alphaMeta = JSON.parse(
        (alphaReadRes.content as Array<{ type: string; text: string }>)[1].text,
      ) as { revision: number; project: string };
      expect(alphaMeta.project).toBe("project-alpha");

      const waitPromise = clientB.callTool({
        name: "wait_for_handoff_update",
        arguments: {
          sinceRevision: alphaMeta.revision,
          timeoutSeconds: 10,
        },
      });
      const alphaPush2 = nextUpdate();
      await new Promise((r) => setTimeout(r, 150));

      const alphaFile = mockFiles.get("handoffs/project-alpha.md")!;
      alphaFile.version += 1;
      alphaFile.sha = `sha-handoffs/project-alpha.md-v${alphaFile.version}`;
      alphaFile.content = `${alphaFile.content}\n## External Alpha Update\n`;

      const webhookBody = JSON.stringify({
        ref: "refs/heads/main",
        commits: [{ modified: ["handoffs/project-alpha.md"] }],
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

      expect(await alphaPush2).toBe("handoff://project-alpha");
      expect(updatesA).toEqual([
        "handoff://project-alpha",
        "handoff://project-alpha",
      ]);

      const waitResult = await waitPromise;
      const waitContent = waitResult.content as Array<{
        type: string;
        text: string;
      }>;
      expect(waitContent[1].text).toContain("External Alpha Update");
    } finally {
      await Promise.allSettled([clientA.close(), clientB.close()]);
    }
  }, 30_000);
});
