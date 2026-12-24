import OAuthProvider from "@cloudflare/workers-oauth-provider";
import { verifyGitHubSignature } from "./auth.js";
import { extractTouchedProjects, getGitHubConfig } from "./github.js";
import { HandoffHub } from "./handoff-hub.js";
import {
  handleAuthorizeGet,
  handleAuthorizePost,
  handleCallback,
} from "./oauth.js";
import {
  HANDOFF_URI,
  type AuthenticatedUserProps,
  type Env,
} from "./types.js";

export { HandoffHub };

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Mcp-Session-Id, Last-Event-ID, Accept",
  "Access-Control-Expose-Headers":
    "Mcp-Session-Id, ETag, X-Handoff-Project, X-Handoff-Revision",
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

const apiHandler: ExportedHandler<Env> & {
  fetch: NonNullable<ExportedHandler<Env>["fetch"]>;
} = {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return withCors(new Response(null, { status: 204 }));
    }

    const headers = new Headers(request.headers);
    const props = ctx.props as AuthenticatedUserProps | undefined;
    const login = props?.login?.trim();
    if (login) {
      headers.set("X-Authenticated-User", login);
    } else {
      headers.delete("X-Authenticated-User");
    }

    const forwarded = new Request(request, { headers });
    const stub = getHubStub(env);
    const response = await stub.fetch(forwarded);
    return withCors(response);
  },
};

const defaultHandler: ExportedHandler<Env> = {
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
        auth: "github-oauth",
        resourceUri: HANDOFF_URI,
        github: ghConfig
          ? {
              owner: ghConfig.owner,
              repo: ghConfig.repo,
              branch: ghConfig.branch,
              filePath: ghConfig.filePath,
              handoffsDir: ghConfig.handoffsDir,
            }
          : null,
      });
    }

    if (url.pathname === "/authorize") {
      if (request.method === "GET") {
        return handleAuthorizeGet(request, env);
      }
      if (request.method === "POST") {
        return handleAuthorizePost(request, env);
      }
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    if (url.pathname === "/callback" && request.method === "GET") {
      return handleCallback(request, env);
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

      const touched = extractTouchedProjects(
        payload,
        ghConfig.branch,
        ghConfig.filePath,
        ghConfig.handoffsDir,
      );
      if (Array.isArray(touched) && touched.length === 0) {
        return jsonResponse({
          ok: true,
          ignored: true,
          reason: "file_not_modified",
        });
      }

      const stub = getHubStub(env);
      const syncResponse = await stub.fetch(
        new Request("https://handoff-hub/internal/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projects: touched }),
        }),
      );
      return withCors(syncResponse);
    }

    return jsonResponse({ error: "Not found" }, 404);
  },
};

const providersByOrigin = new Map<string, OAuthProvider<Env>>();

function getOAuthProvider(origin: string): OAuthProvider<Env> {
  let provider = providersByOrigin.get(origin);
  if (!provider) {
    provider = new OAuthProvider<Env>({
      apiRoute: ["/mcp", "/handoff.md"],
      apiHandler,
      defaultHandler,
      authorizeEndpoint: "/authorize",
      tokenEndpoint: "/token",
      clientRegistrationEndpoint: "/register",
      resourceMetadata: {
        resource: origin,
        authorization_servers: [origin],
        resource_name: "mcp-server-handoff",
      },
    });
    providersByOrigin.set(origin, provider);
  }
  return provider;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const origin = new URL(request.url).origin;
    return getOAuthProvider(origin).fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
