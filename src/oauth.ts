import {
  AuthorizationError,
  type AuthRequest,
} from "@cloudflare/workers-oauth-provider";
import {
  isAllowedGitHubUser,
  parseCookies,
  timingSafeEqual,
} from "./auth.js";
import type { AuthenticatedUserProps, Env } from "./types.js";

const DEFAULT_GITHUB_OAUTH_BASE = "https://github.com";
const DEFAULT_GITHUB_API_BASE = "https://api.github.com";
const CSRF_COOKIE_NAME = "__handoff_csrf";
const PENDING_PREFIX = "oauth_pending:";
const STATE_PREFIX = "oauth_state:";
const OAUTH_TTL_SECONDS = 600;
const USER_AGENT = "mcp-server-handoff/0.1.0";

const textEncoder = new TextEncoder();

interface PendingAuthRecord {
  oauthReqInfo: AuthRequest;
}

interface GitHubTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GitHubUserResponse {
  id?: number;
  login?: string;
  name?: string | null;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function htmlPage(title: string, body: string, status = 200, headers?: Headers): Response {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Content-Type", "text/html; charset=utf-8");
  responseHeaders.set("X-Frame-Options", "DENY");
  responseHeaders.set("Content-Security-Policy", "frame-ancestors 'none'");
  responseHeaders.set("Cache-Control", "no-store");

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: light dark; font-family: system-ui, -apple-system, sans-serif; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; background: #0f172a0d; }
    main { width: 100%; max-width: 440px; border: 1px solid #8884; border-radius: 12px; padding: 28px; background: Canvas; color: CanvasText; box-shadow: 0 8px 30px #0001; }
    h1 { font-size: 1.25rem; margin: 0 0 10px; }
    p { line-height: 1.5; margin: 0 0 16px; opacity: 0.9; }
    .meta { font-size: 0.875rem; padding: 10px 12px; border-radius: 8px; border: 1px solid #8883; margin-bottom: 18px; word-break: break-word; }
    .actions { display: flex; gap: 10px; }
    button { flex: 1; padding: 10px 14px; border-radius: 8px; font-weight: 600; font-size: 0.95rem; cursor: pointer; border: 1px solid #8885; }
    button.primary { background: #1f2328; color: #fff; border-color: #1f2328; }
    button.secondary { background: transparent; color: CanvasText; }
    code { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 0.85em; }
  </style>
</head>
<body>
  <main>${body}</main>
</body>
</html>`;

  return new Response(html, { status, headers: responseHeaders });
}

function getGitHubOAuthConfig(env: Env) {
  const clientId = env.GITHUB_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.GITHUB_CLIENT_SECRET?.trim() ?? "";
  const oauthBase = (env.GITHUB_OAUTH_BASE?.trim() || DEFAULT_GITHUB_OAUTH_BASE).replace(
    /\/+$/,
    "",
  );
  const apiBase = (env.GITHUB_API_BASE?.trim() || DEFAULT_GITHUB_API_BASE).replace(
    /\/+$/,
    "",
  );
  return { clientId, clientSecret, oauthBase, apiBase };
}

function buildCsrfCookie(value: string, isHttps: boolean, maxAge = OAUTH_TTL_SECONDS): string {
  const parts = [
    `${CSRF_COOKIE_NAME}=${encodeURIComponent(value)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/authorize",
    `Max-Age=${maxAge}`,
  ];
  if (isHttps) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

function buildErrorRedirect(oauthReqInfo: AuthRequest, error: string, description: string): Response {
  const redirect = new URL(oauthReqInfo.redirectUri);
  redirect.searchParams.set("error", error);
  redirect.searchParams.set("error_description", description);
  if (oauthReqInfo.state) {
    redirect.searchParams.set("state", oauthReqInfo.state);
  }
  if (oauthReqInfo.issuer) {
    redirect.searchParams.set("iss", oauthReqInfo.issuer);
  }
  return Response.redirect(redirect.toString(), 302);
}

export async function handleAuthorizeGet(
  request: Request,
  env: Env,
): Promise<Response> {
  const gh = getGitHubOAuthConfig(env);
  if (!gh.clientId || !gh.clientSecret) {
    return htmlPage(
      "OAuth Not Configured",
      `<h1>GitHub OAuth is not configured</h1>
       <p>Set <code>GITHUB_CLIENT_ID</code> and <code>GITHUB_CLIENT_SECRET</code> secrets on this Worker before authorizing MCP clients.</p>`,
      500,
    );
  }

  let oauthReqInfo: AuthRequest;
  try {
    oauthReqInfo = await env.OAUTH_PROVIDER.parseAuthRequest(request);
  } catch (err) {
    if (err instanceof AuthorizationError && err.redirectTo) {
      return Response.redirect(err.redirectTo, 302);
    }
    return htmlPage(
      "Invalid Authorization Request",
      `<h1>Invalid authorization request</h1>
       <p>${escapeHtml(err instanceof Error ? err.message : String(err))}</p>`,
      400,
    );
  }

  const clientInfo = await env.OAUTH_PROVIDER.lookupClient(oauthReqInfo.clientId);
  const clientName = clientInfo?.clientName || oauthReqInfo.clientId;
  let redirectHost = oauthReqInfo.redirectUri;
  try {
    redirectHost = new URL(oauthReqInfo.redirectUri).host || oauthReqInfo.redirectUri;
  } catch {
    // keep raw string
  }

  const stateKey = crypto.randomUUID();
  const csrfToken = crypto.randomUUID();

  const record: PendingAuthRecord = { oauthReqInfo };
  await env.OAUTH_KV.put(`${PENDING_PREFIX}${stateKey}`, JSON.stringify(record), {
    expirationTtl: OAUTH_TTL_SECONDS,
  });

  const url = new URL(request.url);
  const headers = new Headers();
  headers.append("Set-Cookie", buildCsrfCookie(csrfToken, url.protocol === "https:"));

  const scopesText =
    oauthReqInfo.scope.length > 0 ? oauthReqInfo.scope.join(" ") : "default";

  return htmlPage(
    "Authorize MCP Handoff",
    `<h1>Authorize MCP Handoff</h1>
     <p><strong>${escapeHtml(clientName)}</strong> wants access to your shared <code>handoff.md</code> MCP server.</p>
     <div class="meta">
       <div><strong>Redirect host:</strong> ${escapeHtml(redirectHost)}</div>
       <div><strong>Scopes:</strong> ${escapeHtml(scopesText)}</div>
     </div>
     <form method="POST" action="/authorize">
       <input type="hidden" name="state_key" value="${escapeHtml(stateKey)}" />
       <input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}" />
       <div class="actions">
         <button class="secondary" type="submit" name="decision" value="deny">Deny</button>
         <button class="primary" type="submit" name="decision" value="approve">Continue with GitHub</button>
       </div>
     </form>`,
    200,
    headers,
  );
}

export async function handleAuthorizePost(
  request: Request,
  env: Env,
): Promise<Response> {
  const gh = getGitHubOAuthConfig(env);
  if (!gh.clientId || !gh.clientSecret) {
    return htmlPage(
      "OAuth Not Configured",
      `<h1>GitHub OAuth is not configured</h1>
       <p>Set <code>GITHUB_CLIENT_ID</code> and <code>GITHUB_CLIENT_SECRET</code> secrets on this Worker.</p>`,
      500,
    );
  }

  const form = await request.formData();
  const stateKey = String(form.get("state_key") ?? "");
  const formCsrf = String(form.get("csrf") ?? "");
  const decision = String(form.get("decision") ?? "deny");

  const cookies = parseCookies(request.headers.get("Cookie"));
  const cookieCsrf = cookies[CSRF_COOKIE_NAME] ?? "";

  if (
    !stateKey ||
    !formCsrf ||
    !cookieCsrf ||
    !timingSafeEqual(textEncoder.encode(formCsrf), textEncoder.encode(cookieCsrf))
  ) {
    return htmlPage(
      "Invalid Session",
      `<h1>Invalid CSRF token</h1><p>Please restart the authorization flow from your MCP client.</p>`,
      403,
    );
  }

  const kvKey = `${PENDING_PREFIX}${stateKey}`;
  const raw = await env.OAUTH_KV.get(kvKey);
  await env.OAUTH_KV.delete(kvKey);

  if (!raw) {
    return htmlPage(
      "Authorization Expired",
      `<h1>Authorization request expired</h1><p>Please restart the authorization flow from your MCP client.</p>`,
      400,
    );
  }

  const { oauthReqInfo } = JSON.parse(raw) as PendingAuthRecord;

  const url = new URL(request.url);
  const clearCookie = buildCsrfCookie("", url.protocol === "https:", 0);

  if (decision !== "approve") {
    const redirect = buildErrorRedirect(
      oauthReqInfo,
      "access_denied",
      "The user denied the authorization request.",
    );
    const headers = new Headers(redirect.headers);
    headers.append("Set-Cookie", clearCookie);
    return new Response(null, { status: 302, headers });
  }

  const githubState = crypto.randomUUID();
  await env.OAUTH_KV.put(
    `${STATE_PREFIX}${githubState}`,
    JSON.stringify({ oauthReqInfo } satisfies PendingAuthRecord),
    { expirationTtl: OAUTH_TTL_SECONDS },
  );

  const callbackUrl = `${url.origin}/callback`;
  const authorizeUrl = new URL(`${gh.oauthBase}/login/oauth/authorize`);
  authorizeUrl.searchParams.set("client_id", gh.clientId);
  authorizeUrl.searchParams.set("redirect_uri", callbackUrl);
  authorizeUrl.searchParams.set("scope", "read:user");
  authorizeUrl.searchParams.set("state", githubState);

  const headers = new Headers({ Location: authorizeUrl.toString() });
  headers.append("Set-Cookie", clearCookie);
  return new Response(null, { status: 302, headers });
}

export async function handleCallback(
  request: Request,
  env: Env,
): Promise<Response> {
  const gh = getGitHubOAuthConfig(env);
  if (!gh.clientId || !gh.clientSecret) {
    return htmlPage(
      "OAuth Not Configured",
      `<h1>GitHub OAuth is not configured</h1>
       <p>Set <code>GITHUB_CLIENT_ID</code> and <code>GITHUB_CLIENT_SECRET</code> secrets on this Worker.</p>`,
      500,
    );
  }

  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const ghError = url.searchParams.get("error");

  if (!state) {
    return htmlPage(
      "Missing State",
      `<h1>Missing OAuth state</h1><p>Please restart the authorization flow from your MCP client.</p>`,
      400,
    );
  }

  const stateKey = `${STATE_PREFIX}${state}`;
  const raw = await env.OAUTH_KV.get(stateKey);
  await env.OAUTH_KV.delete(stateKey);

  if (!raw) {
    return htmlPage(
      "Invalid State",
      `<h1>Invalid or expired OAuth state</h1><p>Please restart the authorization flow from your MCP client.</p>`,
      400,
    );
  }

  const { oauthReqInfo } = JSON.parse(raw) as PendingAuthRecord;

  if (ghError) {
    return buildErrorRedirect(
      oauthReqInfo,
      "access_denied",
      url.searchParams.get("error_description") ?? ghError,
    );
  }

  if (!code) {
    return htmlPage(
      "Missing Code",
      `<h1>Missing GitHub authorization code</h1><p>Please restart the authorization flow.</p>`,
      400,
    );
  }

  const tokenRes = await fetch(`${gh.oauthBase}/login/oauth/access_token`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": USER_AGENT,
    },
    body: new URLSearchParams({
      client_id: gh.clientId,
      client_secret: gh.clientSecret,
      code,
      redirect_uri: `${url.origin}/callback`,
    }).toString(),
  });

  if (!tokenRes.ok) {
    return htmlPage(
      "GitHub Token Error",
      `<h1>Failed to exchange GitHub code</h1><p>GitHub returned HTTP ${tokenRes.status}.</p>`,
      502,
    );
  }

  const tokenData = (await tokenRes.json()) as GitHubTokenResponse;
  if (!tokenData.access_token) {
    return htmlPage(
      "GitHub Token Error",
      `<h1>Failed to obtain GitHub access token</h1><p>${escapeHtml(tokenData.error_description ?? tokenData.error ?? "No access_token returned.")}</p>`,
      400,
    );
  }

  const userRes = await fetch(`${gh.apiBase}/user`, {
    method: "GET",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${tokenData.access_token}`,
      "User-Agent": USER_AGENT,
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });

  if (!userRes.ok) {
    return htmlPage(
      "GitHub Profile Error",
      `<h1>Failed to fetch GitHub profile</h1><p>GitHub returned HTTP ${userRes.status}.</p>`,
      502,
    );
  }

  const user = (await userRes.json()) as GitHubUserResponse;
  if (!user.login || user.id === undefined) {
    return htmlPage(
      "GitHub Profile Error",
      `<h1>Incomplete GitHub profile</h1><p>Expected <code>id</code> and <code>login</code> from GitHub.</p>`,
      502,
    );
  }

  if (!isAllowedGitHubUser(user.login, env)) {
    return htmlPage(
      "Access Denied",
      `<h1>Access denied</h1>
       <p>GitHub user <strong>@${escapeHtml(user.login)}</strong> is not authorized to access this MCP server.</p>`,
      403,
    );
  }

  const props: AuthenticatedUserProps = {
    login: user.login,
    name: user.name?.trim() || user.login,
    githubId: String(user.id),
  };

  const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
    request: oauthReqInfo,
    userId: String(user.id),
    metadata: {
      label: user.login,
    },
    scope: oauthReqInfo.scope,
    props,
  });

  return Response.redirect(redirectTo, 302);
}
