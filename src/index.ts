import { verifyBearerToken, verifyGitHubSignature } from "./auth.js";
import { doesPushTouchFile, getGitHubConfig } from "./github.js";
import { HandoffHub } from "./handoff-hub.js";
import { HANDOFF_URI, type Env } from "./types.js";

export { HandoffHub };

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Mcp-Session-Id, Last-Event-ID, Accept",
  "Access-Control-Expose-Headers":
    "Mcp-Session-Id, ETag, X-Handoff-Revision",
};

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function jsonResponse(data: unknown, status = 200): Response {
  return withCors(
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    }),
  );
}

function getHubStub(env: Env): DurableObjectStub {
  const id = env.HANDOFF_HUB.idFromName("default");
  return env.HANDOFF_HUB.get(id);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return withCors(new Response(null, { status: 204 }));
    }

    const url = new URL(request.url);
    const ghConfig = getGitHubConfig(env);

    if (url.pathname === "/health" && request.method === "GET") {
      return jsonResponse({
        status: "ok",
        mode: ghConfig ? "github" : "memory",
        resourceUri: HANDOFF_URI,
        github: ghConfig
          ? {
              owner: ghConfig.owner,
              repo: ghConfig.repo,
              branch: ghConfig.branch,
              filePath: ghConfig.filePath,
            }
          : null,
      });
    }

    if (url.pathname === "/webhook/github" && request.method === "POST") {
      const rawBody = await request.text();
      const signature = request.headers.get("X-Hub-Signature-256");
      const valid = await verifyGitHubSignature(
        rawBody,
        signature,
        env.GITHUB_WEBHOOK_SECRET,
      );
      if (!valid) {
        return jsonResponse({ error: "Invalid webhook signature" }, 401);
      }

      const event = request.headers.get("X-GitHub-Event") ?? "";
      if (event === "ping") {
        return jsonResponse({ ok: true, event: "ping" });
      }

      if (event !== "push") {
        return jsonResponse({ ok: true, ignored: true, reason: `event:${event}` });
      }

      if (!ghConfig) {
        return jsonResponse({
          ok: true,
          ignored: true,
          reason: "github_not_configured",
        });
      }

      let payload: unknown;
      try {
        payload = JSON.parse(rawBody);
      } catch {
        return jsonResponse({ error: "Invalid JSON payload" }, 400);
      }

      if (!doesPushTouchFile(payload, ghConfig.branch, ghConfig.filePath)) {
        return jsonResponse({
          ok: true,
          ignored: true,
          reason: "file_not_modified",
        });
      }

      const stub = getHubStub(env);
      const syncResponse = await stub.fetch(
        new Request("https://handoff-hub/internal/sync", { method: "POST" }),
      );
      return withCors(syncResponse);
    }

    if (url.pathname === "/mcp" || url.pathname === "/handoff.md") {
      if (!verifyBearerToken(request, env.MCP_AUTH_TOKEN)) {
        return jsonResponse(
          { error: "Unauthorized: valid Bearer token required" },
          401,
        );
      }

      const stub = getHubStub(env);
      const response = await stub.fetch(request);
      return withCors(response);
    }

    return jsonResponse({ error: "Not found" }, 404);
  },
} satisfies ExportedHandler<Env>;
