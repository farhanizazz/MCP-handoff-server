import type { Env } from "./types.js";

const textEncoder = new TextEncoder();

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const byteA = i < a.length ? a[i] : 0;
    const byteB = i < b.length ? b[i] : 0;
    diff |= byteA ^ byteB;
  }
  return diff === 0;
}

export function isAllowedGitHubUser(
  login: string,
  env: Pick<Env, "ALLOWED_GITHUB_USERS" | "GITHUB_OWNER">,
): boolean {
  const normalizedLogin = login.trim().toLowerCase();
  if (!normalizedLogin) {
    return false;
  }

  const rawAllowlist = env.ALLOWED_GITHUB_USERS?.trim() ?? "";
  if (rawAllowlist === "*") {
    return true;
  }

  const entries = (
    rawAllowlist.length > 0
      ? rawAllowlist.split(",")
      : [env.GITHUB_OWNER ?? ""]
  )
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);

  if (entries.length === 0) {
    return false;
  }

  if (entries.includes("*")) {
    return true;
  }

  return entries.includes(normalizedLogin);
}

export function parseCookies(cookieHeader: string | null): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) {
    return cookies;
  }

  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(rawValue);
    } catch {
      cookies[name] = rawValue;
    }
  }

  return cookies;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export async function verifyGitHubSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret?: string,
): Promise<boolean> {
  if (!secret || secret.trim() === "") {
    return true;
  }

  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signatureBuffer = await crypto.subtle.sign(
    "HMAC",
    key,
    textEncoder.encode(rawBody),
  );

  const expectedHeader = `sha256=${bytesToHex(new Uint8Array(signatureBuffer))}`;
  return timingSafeEqual(
    textEncoder.encode(signatureHeader.trim()),
    textEncoder.encode(expectedHeader),
  );
}
